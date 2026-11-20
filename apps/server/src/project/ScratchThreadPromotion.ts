import {
  CommandId,
  meCodeCopy,
  type OrchestrationV2ThreadShell,
  ProjectId,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts";
import { assignedPikminSpecies } from "@t3tools/shared/pikminions";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as BotStore from "../bots/BotStore.ts";
import { threadHasUnfinishedWork } from "../orchestration-v2/Orchestrator.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ScheduledTaskService from "../scheduledTasks/ScheduledTaskService.ts";
import * as ManagedProjectFolders from "./ManagedProjectFolders.ts";
import * as ProjectService from "./ProjectService.ts";

export class ScratchThreadPromotionError extends Schema.TaggedError<ScratchThreadPromotionError>()(
  "ScratchThreadPromotionError",
  {
    reason: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.reason;
  }
}

export class ScratchThreadPromotion extends Context.Service<
  ScratchThreadPromotion,
  {
    /**
     * Turns a No project thread's folder into a project, in place, and moves every
     * thread working in that folder into it. Running it again finishes a partial move.
     */
    readonly promote: (input: {
      readonly threadId: ThreadId;
      readonly bot?: { readonly name: string; readonly runId: RunId };
    }) => Effect.Effect<{ readonly projectId: ProjectId }, ScratchThreadPromotionError>;
  }
>()("t3/project/ScratchThreadPromotion") {}

const make = Effect.gen(function* () {
  const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const projects = yield* ProjectService.ProjectService;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const scheduledTasks = yield* ScheduledTaskService.ScheduledTaskService;
  const bots = yield* BotStore.BotStore;
  const promotions = yield* Semaphore.make(1);
  const random = yield* SecureRandom.SecureRandom;
  const path = yield* Path.Path;
  const fileSystem = yield* FileSystem.FileSystem;
  const realPath = (folder: string) =>
    fileSystem.realPath(folder).pipe(Effect.orElseSucceed(() => folder));

  const fail = (reason: string) => (cause: unknown) =>
    new ScratchThreadPromotionError({ reason, cause });

  const promote: ScratchThreadPromotion["Service"]["promote"] = Effect.fn(
    "ScratchThreadPromotion.promote",
  )(function* (input) {
    const thread = yield* threads
      .getThreadShell(input.threadId)
      .pipe(Effect.mapError(fail("Could not read the thread.")));
    if (thread === null || thread.deletedAt !== null) {
      return yield* new ScratchThreadPromotionError({ reason: "Thread not found." });
    }
    const project = yield* projects
      .getById(thread.projectId)
      .pipe(Effect.mapError(fail("Could not read the thread's project.")));
    const folder = thread.worktreePath ?? Option.getOrUndefined(project)?.workspaceRoot;
    const scratchRoot = Option.getOrUndefined(yield* managedFolders.scratchRoot);
    const isScratch = yield* managedFolders.isScratchProject(thread.projectId);
    // A thread already rooted at its folder is a partial earlier promotion; finish it.
    const alreadyPromoted =
      Option.isSome(project) && project.value.workspaceRoot === folder && !isScratch;
    if (
      folder === undefined ||
      scratchRoot === undefined ||
      (yield* realPath(path.dirname(folder))) !== (yield* realPath(scratchRoot)) ||
      !(isScratch || alreadyPromoted) ||
      (input.bot !== undefined &&
        (thread.archivedAt !== null || thread.lineage.relationshipToParent === "subagent"))
    ) {
      return yield* new ScratchThreadPromotionError({
        reason: "Only a No project thread with its own folder can become a project.",
      });
    }

    const bot = input.bot;
    const duplicate = () =>
      new ScratchThreadPromotionError({ reason: meCodeCopy.errors.duplicateProjectBot });
    if (bot !== undefined) {
      if (
        thread.activeRunId !== bot.runId ||
        thread.runtimeMode !== "full-access" ||
        thread.interactionMode !== "default"
      ) {
        return yield* new ScratchThreadPromotionError({
          reason: "The calling turn changed. Try again from a live full-access/default turn.",
        });
      }
      const [owner] = yield* bots
        .list({ threadId: thread.id, includeRetired: true })
        .pipe(Effect.mapError(fail("Could not read the thread's bot.")));
      if (owner !== undefined && (owner.retired || owner.currentThreadId !== thread.id)) {
        return yield* duplicate();
      }
    }

    const snapshot = yield* Effect.flatten(
      threads.readShellSnapshot({ worktreePath: folder }),
    ).pipe(Effect.mapError(fail("Could not read the threads in this folder.")));
    const moveSet = new Map<ThreadId, OrchestrationV2ThreadShell>();
    if (isScratch) moveSet.set(thread.id, thread);
    for (const candidate of [...snapshot.threads, ...snapshot.archivedThreads]) {
      if (yield* managedFolders.isScratchProject(candidate.projectId)) {
        moveSet.set(candidate.id, candidate);
      }
    }

    for (const candidate of moveSet.values()) {
      const records = yield* threads
        .getThreadRecords(candidate.id, ["runs", "runtimeRequests"], { turnItemTypes: [] })
        .pipe(Effect.mapError(fail(`Could not read "${candidate.title}".`)));
      if (threadHasUnfinishedWork(records, candidate.id === thread.id ? bot?.runId : undefined)) {
        return yield* new ScratchThreadPromotionError({
          reason: `"${candidate.title}" is still working. Finish or stop it first.`,
        });
      }
    }

    return yield* Effect.uninterruptible(
      Effect.gen(function* () {
        const project = yield* createProject(bot?.name ?? thread.title, folder);
        const projectId = project.id;
        if (bot !== undefined && project.title !== bot.name) {
          return yield* new ScratchThreadPromotionError({
            reason: "This folder already belongs to a project with a different name.",
          });
        }
        const [existing] =
          bot === undefined
            ? []
            : yield* bots
                .list({ projectId, includeRetired: true })
                .pipe(Effect.mapError(fail("Could not read the project's bot.")));
        if (
          existing !== undefined &&
          (existing.retired || existing.currentThreadId !== thread.id)
        ) {
          return yield* duplicate();
        }
        yield* scheduledTasks
          .moveThreadTasks({ threadIds: [...moveSet.keys()], projectId })
          .pipe(Effect.mapError(fail("Could not move the thread's scheduled tasks.")));
        for (const candidate of moveSet.values()) {
          const commandId = CommandId.make(`scratch-promotion:${yield* randomId}`);
          yield* threads
            .dispatch({
              type: "thread.project.adopt-folder",
              commandId,
              threadId: candidate.id,
              projectId,
              ...(candidate.id === thread.id && bot !== undefined
                ? { callingRunId: bot.runId }
                : {}),
            })
            .pipe(Effect.mapError(fail(`Could not move "${candidate.title}". Try again.`)));
        }
        if (bot !== undefined && existing === undefined) {
          const title = `${bot.name} (Bot)`;
          if (thread.title !== title) {
            yield* threads
              .dispatch({
                type: "thread.metadata.update",
                commandId: CommandId.make(`scratch-promotion-title:${yield* randomId}`),
                threadId: thread.id,
                title,
              })
              .pipe(Effect.mapError(fail("Could not name the bot conversation. Try again.")));
          }
          const now = DateTime.formatIso(yield* DateTime.now);
          const id = `bot:project:${projectId}`;
          const registered = yield* bots
            .create({
              id,
              projectId,
              name: bot.name,
              currentThreadId: thread.id,
              species: assignedPikminSpecies(id),
              growth: "reference",
              retired: false,
              active: true,
              lastActivityAt: now,
              revision: 1,
              createdAt: now,
              updatedAt: now,
            })
            .pipe(Effect.mapError(fail("Could not register the project bot. Try again.")));
          if (registered.retired || registered.currentThreadId !== thread.id) {
            return yield* duplicate();
          }
        }
        return { projectId };
      }),
    );
  }, promotions.withPermits(1));

  const randomId = random.uuidV4();

  // bootstrap returns the project that already owns the folder, so retries reuse it.
  const createProject = Effect.fn("ScratchThreadPromotion.createProject")(function* (
    title: string,
    workspaceRoot: string,
  ) {
    const id = yield* randomId;
    return yield* projects
      .bootstrap({
        commandId: CommandId.make(`scratch-promotion-project:${id}`),
        projectId: ProjectId.make(id),
        title,
        workspaceRoot,
      })
      .pipe(
        Effect.map(({ project }) => project),
        // bootstrap reads before locking; racing creates return the winner in a conflict.
        Effect.catchTags({
          ProjectConflictError: (conflict) =>
            projects.getById(conflict.conflictingProjectId).pipe(
              Effect.flatMap(
                Option.match({
                  onSome: Effect.succeed,
                  onNone: () => Effect.fail(conflict),
                }),
              ),
            ),
        }),
        Effect.mapError(fail("Could not create the project.")),
      );
  });

  return ScratchThreadPromotion.of({ promote });
});

export const layer = Layer.effect(ScratchThreadPromotion, make);
