import { derive as deriveIds } from "@t3tools/provider-core/server/IdAllocator";
import { botWorkers } from "./workerTree.ts";
import * as ScheduledTasks from "../scheduledTasks/ScheduledTaskService.ts";
import {
  CommandId,
  isOrchestrationV2WorkActive,
  ThreadId,
  meCodeCopy,
  meCodeExtraCopy,
  ProjectBotError,
  type ModelSelection,
  type ProjectBot,
  type ProjectBotCommand,
  type ProjectBotCommandResult,
  ProjectBotDetail,
  type ProjectBotSummary,
  type ProjectBotsQuery,
  ProjectBotsSnapshot,
} from "@t3tools/contracts";
import { assignedPikminSpecies } from "@t3tools/shared/pikminions";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import { threadHasUnfinishedWork } from "../orchestration-v2/Orchestrator.ts";
import * as Projects from "../project/ProjectService.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as BotStore from "./BotStore.ts";
import * as ApplicationEvents from "../persistence/OrchestrationEventStore.ts";

export class ProjectBots extends Context.Service<
  ProjectBots,
  {
    readonly list: (input: ProjectBotsQuery) => Effect.Effect<ProjectBotsSnapshot, ProjectBotError>;
    readonly resolve: (target: string) => Effect.Effect<ProjectBotSummary, ProjectBotError>;
    readonly withCurrent: <A, E, R>(
      target: string,
      use: (bot: ProjectBotSummary) => Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E | ProjectBotError, R>;
    readonly forThread: (
      threadId: ThreadId,
    ) => Effect.Effect<ProjectBotSummary | null, ProjectBotError>;
    readonly addHandoff: BotStore.BotStore["Service"]["addHandoff"];
    readonly detail: (
      target: string,
      includeHandoffs?: boolean,
    ) => Effect.Effect<ProjectBotDetail, ProjectBotError>;
    readonly command: (
      input: ProjectBotCommand,
    ) => Effect.Effect<ProjectBotCommandResult, ProjectBotError>;
    readonly detailStream: (
      target: string,
      includeHandoffs?: boolean,
    ) => Stream.Stream<ProjectBotDetail, ProjectBotError>;
    readonly stream: (
      input: ProjectBotsQuery,
    ) => Stream.Stream<ProjectBotsSnapshot, ProjectBotError>;
  }
>()("t3/bots/ProjectBots") {}

const isProjectBotError = Schema.is(ProjectBotError);
const failure = (cause: unknown) =>
  isProjectBotError(cause)
    ? cause
    : new ProjectBotError({ code: "storage", message: meCodeExtraCopy.storageFailed, cause });
const busy = () =>
  new ProjectBotError({
    code: "busy",
    message: meCodeExtraCopy.activeWork,
  });
const phase = (thread: {
  pendingRuntimeRequest?: unknown;
  activityRunStatus?: string | null | undefined;
  pendingBackgroundTasks?: ReadonlyArray<unknown> | undefined;
  status: string;
}): ProjectBotSummary["phase"] =>
  thread.pendingRuntimeRequest
    ? "waiting"
    : (thread.pendingBackgroundTasks?.length ?? 0) > 0 ||
        (thread.activityRunStatus &&
          !["completed", "failed", "cancelled", "interrupted", "rolled_back"].includes(
            thread.activityRunStatus,
          ))
      ? "working"
      : thread.status === "failed"
        ? "failed"
        : "ready";

const make = Effect.gen(function* () {
  const store = yield* BotStore.BotStore;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const launch = yield* ThreadLaunch.ThreadLaunchService;
  const projects = yield* Projects.ProjectService;
  const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const settings = yield* ServerSettings.ServerSettingsService;
  const commands = yield* Semaphore.make(1);
  const events = yield* ApplicationEvents.OrchestrationEventStore;
  const scheduledTasks = yield* ScheduledTasks.ScheduledTaskService;
  const list = Effect.fn("ProjectBots.list")(function* (input: ProjectBotsQuery) {
    const bots = yield* store.list(input);
    return { bots: bots.slice(0, 200), truncated: bots.length > 200 };
  });

  const resolve = Effect.fn("ProjectBots.resolve")(function* (target: string) {
    const bots = yield* store.list({ target, includeRetired: true });
    const exact = bots.find((bot) => bot.id === target);
    if (exact !== undefined) return exact;
    if (bots.length === 0)
      return yield* new ProjectBotError({ code: "not_found", message: meCodeCopy.errors.notFound });
    if (bots.length !== 1)
      return yield* new ProjectBotError({
        code: "ambiguous",
        message: meCodeCopy.errors.ambiguousTarget,
      });
    return bots[0]!;
  });
  const requireThread = Effect.fn("ProjectBots.requireThread")(function* (threadId: ThreadId) {
    const thread = yield* threads.getThreadShell(threadId).pipe(Effect.mapError(failure));
    if (thread === null || thread.deletedAt !== null)
      return yield* new ProjectBotError({ code: "not_found", message: meCodeCopy.errors.notFound });
    return thread;
  });
  const assertIdle = Effect.fn("ProjectBots.assertIdle")(function* (threadId: ThreadId) {
    const records = yield* threads
      .getThreadRecords(threadId, ["runs", "runtimeRequests", "subagents", "providerThreads"], {
        turnItemTypes: [],
      })
      .pipe(Effect.mapError(failure));
    if (
      threadHasUnfinishedWork(records) ||
      records.subagents.some((task) => isOrchestrationV2WorkActive(task.status)) ||
      records.providerThreads.some((provider) => (provider.pendingBackgroundTasks?.length ?? 0) > 0)
    )
      return yield* busy();
    return records.thread;
  });
  const startSession = Effect.fn("ProjectBots.startSession")(function* (
    bot: ProjectBot,
    commandId: CommandId,
    targetThreadId?: ThreadId,
  ) {
    if (bot.retired)
      return yield* new ProjectBotError({ code: "retired", message: meCodeCopy.errors.retiredBot });
    const nextThreadId = targetThreadId ?? ThreadId.make(`me-code-session:${commandId}`);
    if (bot.currentThreadId === nextThreadId) return bot;
    if ((yield* store.sessions(bot.id)).some((session) => session.threadId === nextThreadId))
      return yield* new ProjectBotError({
        code: "conflict",
        message: meCodeExtraCopy.sessionChanged,
      });
    const previous = yield* assertIdle(bot.currentThreadId);
    const result = yield* launch
      .launch({
        commandId,
        threadId: nextThreadId,
        projectId: bot.projectId,
        title: bot.name,
        modelSelection: previous.modelSelection,
        runtimeMode: previous.runtimeMode,
        interactionMode: previous.interactionMode,
        workspaceStrategy:
          previous.worktreePath === null
            ? { type: "root" }
            : {
                type: "existing_worktree",
                worktreePath: previous.worktreePath,
                ...(previous.branch ? { branch: previous.branch } : {}),
              },
        createdBy: "user",
        creationSource: "web",
      })
      .pipe(Effect.mapError(failure));
    return yield* store.bindSession(bot.id, bot.currentThreadId, result.threadId);
  });

  const command = Effect.fn("ProjectBots.command")(function* (
    input: ProjectBotCommand,
  ): Effect.fn.Return<ProjectBotCommandResult, ProjectBotError> {
    switch (input.type) {
      case "agent.start": {
        const bot = yield* resolve(input.botId);
        if (bot.retired)
          return yield* new ProjectBotError({
            code: "retired",
            message: meCodeCopy.errors.retiredBot,
          });
        if (bot.currentThreadId !== input.expectedThreadId)
          return yield* new ProjectBotError({
            code: "conflict",
            message: meCodeExtraCopy.sessionChanged,
          });
        const parent = yield* requireThread(bot.currentThreadId);
        if (parent.archivedAt !== null)
          return yield* new ProjectBotError({
            code: "not_found",
            message: meCodeCopy.errors.notFound,
          });
        yield* threads
          .dispatch({
            type: "delegated_task.user.request",
            commandId: input.commandId,
            parentThreadId: bot.currentThreadId,
            task: input.task,
            title: input.task.split("\n")[0]!.slice(0, 100),
            modelSelection: parent.modelSelection,
          })
          .pipe(Effect.mapError(failure));
        return { bot, threadId: deriveIds.delegatedTaskThread({ commandId: input.commandId }) };
      }
      case "create": {
        const existing = (yield* store.list({
          projectId: input.projectId,
          includeRetired: true,
        }))[0];
        if (existing !== undefined) {
          if (
            input.threadId === existing.currentThreadId ||
            existing.id === `bot:${input.commandId}` ||
            existing.currentThreadId === `me-code-session:${input.commandId}`
          )
            return { bot: existing, threadId: existing.currentThreadId };
          return yield* new ProjectBotError({
            code: "duplicate",
            message: meCodeCopy.errors.duplicateProjectBot,
          });
        }
        const project = yield* projects.getById(input.projectId).pipe(Effect.mapError(failure));
        if (Option.isNone(project))
          return yield* new ProjectBotError({
            code: "not_found",
            message: meCodeCopy.errors.notFound,
          });
        const name = input.name ?? project.value.title.slice(0, 120).trim();
        let threadId = input.threadId;
        if (threadId === undefined) {
          const serverSettings = yield* settings.getSettings.pipe(Effect.mapError(failure));
          const defaults = resolveProjectSettings(
            serverSettings,
            project.value.id,
            project.value,
          ).settings;
          const modelSelection: ModelSelection | null =
            input.modelSelection ?? defaults.defaultModelSelection;
          if (modelSelection === null)
            return yield* new ProjectBotError({
              code: "invalid",
              message: meCodeExtraCopy.chooseModel,
            });
          const result = yield* launch
            .launch({
              commandId: input.commandId,
              threadId: ThreadId.make(`me-code-session:${input.commandId}`),
              projectId: project.value.id,
              title: name,
              modelSelection,
              runtimeMode: defaults.defaultRuntimeMode,
              interactionMode: "default",
              workspaceStrategy: { type: "root" },
              createdBy: "user",
              creationSource: "web",
            })
            .pipe(Effect.mapError(failure));
          threadId = result.threadId;
        } else {
          const thread = yield* requireThread(threadId);
          if (
            thread.projectId !== input.projectId ||
            thread.lineage.relationshipToParent === "subagent"
          )
            return yield* new ProjectBotError({
              code: "invalid",
              message: meCodeCopy.errors.invalidFolder,
            });
        }
        const adopted = (yield* store.list({
          projectId: input.projectId,
          includeRetired: true,
        }))[0];
        if (adopted?.currentThreadId === threadId) {
          const updated =
            adopted.name !== name ||
            (input.species !== undefined && adopted.species !== input.species)
              ? yield* store.update(adopted.id, adopted.revision, {
                  name,
                  ...(input.species === undefined ? {} : { species: input.species }),
                })
              : adopted;
          return { bot: updated, threadId };
        }
        const id =
          input.threadId === undefined ? `bot:${input.commandId}` : `bot:${input.threadId}`;
        const timestamp = DateTime.formatIso(yield* DateTime.now);
        const bot = yield* store.create({
          id,
          projectId: input.projectId,
          name,
          currentThreadId: threadId,
          species: input.species ?? assignedPikminSpecies(id),
          growth: "reference",
          retired: false,
          revision: 1,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        return { bot, threadId };
      }
      case "activity.set": {
        yield* store.setActivity(input.bots, input.active);
        return { bot: null, threadId: null };
      }
      case "update": {
        const bot = yield* store.get(input.botId);
        if (bot.revision !== input.expectedRevision)
          return yield* new ProjectBotError({
            code: "conflict",
            message: meCodeExtraCopy.staleBot.replace("{bot}", bot.name),
          });
        if (input.retired === true && !bot.retired) yield* assertIdle(bot.currentThreadId);
        const updated = yield* store.update(bot.id, input.expectedRevision, {
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.species === undefined ? {} : { species: input.species }),
          ...(input.growth === undefined ? {} : { growth: input.growth }),
          ...(input.retired === undefined ? {} : { retired: input.retired }),
          ...(input.pinned === undefined ? {} : { pinned: input.pinned }),
        });
        return { bot: updated, threadId: updated.currentThreadId };
      }
      case "new-session": {
        const bot = yield* startSession(
          yield* store.get(input.botId),
          input.commandId,
          input.targetThreadId,
        );
        return { bot, threadId: bot.currentThreadId };
      }
      case "send": {
        const bot = yield* store.get(input.botId);
        if (bot.retired)
          return yield* new ProjectBotError({
            code: "retired",
            message: meCodeCopy.errors.retiredBot,
          });
        yield* threads
          .sendToThread({
            projectId: bot.projectId,
            threadId: bot.currentThreadId,
            commandId: input.commandId,
            messageId: input.messageId,
            text: input.text,
            attachments: [],
            mode: input.mode,
            createdBy: "user",
            creationSource: "web",
          })
          .pipe(Effect.mapError(failure));
        return { bot, threadId: bot.currentThreadId };
      }
      case "stop": {
        const bot = yield* store.get(input.botId);
        if (bot.currentThreadId !== input.expectedThreadId)
          return yield* new ProjectBotError({
            code: "conflict",
            message: meCodeExtraCopy.sessionChanged,
          });
        yield* threads
          .dispatch({
            type: "thread.stop",
            commandId: input.commandId,
            threadId: bot.currentThreadId,
          })
          .pipe(Effect.mapError(failure));
        return { bot, threadId: bot.currentThreadId };
      }
      case "memory.put":
        yield* store.putMemory(input.botId, input);
        return { bot: yield* store.get(input.botId), threadId: null };
      case "memory.remove":
        yield* store.removeMemory(input.botId, input.id, input.expectedRevision);
        return { bot: yield* store.get(input.botId), threadId: null };
      case "move": {
        const thread = yield* assertIdle(input.threadId);
        const associated = (yield* store.list({ threadId: thread.id, includeRetired: true }))[0];
        const bot = associated?.currentThreadId === thread.id ? associated : undefined;
        const detach = input.projectId === null;
        if (detach && (bot !== undefined || thread.lineage.relationshipToParent === "subagent"))
          return yield* new ProjectBotError({
            code: "invalid",
            message: meCodeExtraCopy.nativeAgentMove.replace("{bot}", thread.title),
          });
        const projectId =
          input.projectId ??
          (yield* managedFolders.ensureScratchProject.pipe(Effect.mapError(failure))).projectId;
        if (
          input.expectedProjectId !== undefined &&
          thread.projectId !== input.expectedProjectId &&
          thread.projectId !== projectId
        )
          return yield* new ProjectBotError({
            code: "conflict",
            message: meCodeExtraCopy.sourceChanged,
          });
        const destination = yield* projects.getById(projectId).pipe(Effect.mapError(failure));
        if (Option.isNone(destination))
          return yield* new ProjectBotError({
            code: "not_found",
            message: meCodeCopy.errors.notFound,
          });
        if (
          !detach &&
          thread.worktreePath !== null &&
          thread.worktreePath !== destination.value.workspaceRoot
        )
          return yield* new ProjectBotError({
            code: "invalid",
            message: meCodeCopy.errors.incompatibleWorktree,
          });
        const targetBot = (yield* store.list({
          projectId,
          includeRetired: true,
        }))[0];
        if (bot !== undefined && targetBot !== undefined && bot.id !== targetBot.id)
          return yield* new ProjectBotError({
            code: "duplicate",
            message: meCodeCopy.errors.duplicateProjectBot,
          });
        if (thread.projectId !== projectId) {
          const source = detach
            ? yield* projects.getById(thread.projectId).pipe(Effect.mapError(failure))
            : Option.none();
          const worktreePath = detach
            ? (thread.worktreePath ?? Option.getOrUndefined(source)?.workspaceRoot)
            : null;
          if (worktreePath === undefined)
            return yield* new ProjectBotError({
              code: "invalid",
              message: meCodeExtraCopy.sourceChanged,
            });
          yield* threads
            .dispatch({
              type: "thread.metadata.update",
              commandId: input.commandId,
              threadId: thread.id,
              projectId,
              expectedProjectId: thread.projectId,
              worktreePath,
              branch: detach ? thread.branch : null,
              expectedWorktreePath: thread.worktreePath,
              expectedBranch: thread.branch,
            })
            .pipe(Effect.mapError(failure));
        }
        // Retry finishes this dependent update if the client lost the first receipt.
        yield* scheduledTasks
          .moveThreadTasks({ threadIds: [thread.id], projectId })
          .pipe(Effect.mapError(failure));
        const updated = bot === undefined ? null : yield* store.get(bot.id);
        return { bot: updated, threadId: thread.id };
      }
    }
  }, commands.withPermits(1));

  const withCurrent = Effect.fn("ProjectBots.withCurrent")(function* <A, E, R>(
    target: string,
    use: (bot: ProjectBotSummary) => Effect.Effect<A, E, R>,
  ): Effect.fn.Return<A, E | ProjectBotError, R> {
    const bot = yield* resolve(target);
    if (bot.retired)
      return yield* new ProjectBotError({ code: "retired", message: meCodeCopy.errors.retiredBot });
    return yield* use(bot);
  }, commands.withPermits(1));

  const detail = Effect.fn("ProjectBots.detail")(function* (
    target: string,
    includeHandoffs = false,
  ) {
    const bot = yield* resolve(target);
    const family =
      bot.phase === "unavailable"
        ? { threads: [], archivedThreads: [] }
        : yield* Effect.flatten(threads.readShellSnapshot({ familyOf: bot.currentThreadId })).pipe(
            Effect.mapError(failure),
          );
    return {
      bot,
      ...(includeHandoffs ? { handoffs: yield* store.handoffs(bot.id) } : {}),
      memory: yield* store.memory(bot.id),
      sessions: yield* store.sessions(bot.id),
      workers: botWorkers([...family.threads, ...family.archivedThreads], bot.currentThreadId).map(
        (thread) => ({ threadId: thread.id, title: thread.title, phase: phase(thread) }),
      ),
    };
  });

  const watch = <A>(read: Effect.Effect<A, ProjectBotError>): Stream.Stream<A, ProjectBotError> =>
    Stream.unwrap(
      Effect.gen(function* () {
        const afterSequence = yield* events.latestApplicationSequence.pipe(
          Effect.mapError(failure),
        );
        const botChanges = yield* store.subscribeChanges;
        const initial = yield* read;
        const milestones = events
          .streamProjectedApplicationEvents({
            afterSequence,
            filter: (event) =>
              "aggregateKind" in event ||
              (event.event.type === "message.updated" &&
                event.event.payload.role === "user" &&
                event.event.payload.createdBy === "user") ||
              [
                "thread.created",
                "thread.metadata-updated",
                "thread.archived",
                "thread.unarchived",
                "thread.deleted",
                "run.created",
                "run.updated",
                "subagent.updated",
                "provider-thread.updated",
                "runtime-request.updated",
              ].includes(event.event.type),
            project: (event) => ({ sequence: event.sequence }),
          })
          .pipe(
            Stream.map(() => undefined),
            Stream.mapError(failure),
          );
        return Stream.concat(
          Stream.make(initial),
          Stream.merge(botChanges, milestones).pipe(Stream.mapEffect(() => read)),
        );
      }),
    );

  return ProjectBots.of({
    resolve,
    withCurrent,
    command,
    forThread: Effect.fn("ProjectBots.forThread")(function* (threadId) {
      return (yield* store.list({ threadId, includeRetired: true }))[0] ?? null;
    }),
    list,
    detail,
    addHandoff: store.addHandoff,
    stream: (input) =>
      watch(list(input)).pipe(Stream.changesWith(Schema.toEquivalence(ProjectBotsSnapshot))),
    detailStream: (target, includeHandoffs) =>
      watch(detail(target, includeHandoffs)).pipe(
        Stream.changesWith(Schema.toEquivalence(ProjectBotDetail)),
      ),
  });
});

export const layer = Layer.effect(ProjectBots, make);
