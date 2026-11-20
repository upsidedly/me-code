import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
import { readCaller } from "../../threadAccess.ts";
import { CommandId, OrchestratorMcpFailure, meCodeCopy } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as ProjectBots from "../../../bots/ProjectBots.ts";
import * as ScratchThreadPromotion from "../../../project/ScratchThreadPromotion.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";
import { BotToolkit } from "./tools.ts";

const isOrchestratorMcpFailure = Schema.is(OrchestratorMcpFailure);
const failure = (cause: { message: string }) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message: cause.message });
const encodeContext = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const handlers = {
  bot_promote: McpToolAccess.writesEnvironment(({ name }, check) =>
    Effect.gen(function* () {
      const promotion = yield* ScratchThreadPromotion.ScratchThreadPromotion;
      const { caller, scope } = yield* check;
      if (caller?.activeRunId == null || scope.thread?.subagent === true) {
        return yield* new OrchestratorMcpFailure({
          code: "parent_not_active",
          message: "This tool needs a live turn in the thread being promoted.",
        });
      }
      const { projectId } = yield* promotion
        .promote({
          threadId: caller.id,
          bot: { name, runId: caller.activeRunId },
        })
        .pipe(Effect.mapError(failure));
      return {
        projectId,
        threadId: caller.id,
        link: McpInvocationContext.threadLinkFor(scope, caller.id, `${name} (Bot)`),
      };
    }),
  ),
  bot_list: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      yield* readCaller();
      const bots = yield* ProjectBots.ProjectBots;
      return yield* bots.list(input).pipe(Effect.mapError(failure));
    }),
  ),
  bot_read: McpToolAccess.reads(({ target }) =>
    Effect.gen(function* () {
      yield* readCaller();
      const bots = yield* ProjectBots.ProjectBots;
      return yield* bots.detail(target).pipe(Effect.mapError(failure));
    }),
  ),
  bot_send: McpToolAccess.writesResolvedThreads(
    (input) =>
      Effect.gen(function* () {
        const bots = yield* ProjectBots.ProjectBots;
        return [(yield* bots.resolve(input.target).pipe(Effect.mapError(failure))).currentThreadId];
      }),
    (input) =>
      Effect.gen(function* () {
        const bots = yield* ProjectBots.ProjectBots;
        const scope = yield* McpInvocationContext.McpInvocationContext;
        const orchestrator = yield* OrchestratorMcpService.OrchestratorMcpService;
        const sender =
          scope.thread === undefined
            ? null
            : yield* bots.forThread(scope.thread.threadId).pipe(Effect.mapError(failure));
        const sourceThread = scope.thread?.threadId;
        if (
          input.handoff &&
          (sender === null || sourceThread === undefined || !input.clientRequestId)
        ) {
          return yield* failure({
            message: "A handoff needs a project bot and a clientRequestId.",
          });
        }
        if (input.handoff && input.mode !== undefined && input.mode !== "queue") {
          return yield* failure({ message: "A handoff uses queue mode." });
        }
        const sourceLink =
          sender !== null && sourceThread !== undefined
            ? McpInvocationContext.threadLinkFor(scope, sourceThread, sender.name)
            : undefined;
        const prefix =
          sender === null
            ? ""
            : yield* encodeContext({
                meCode: {
                  fromBot: { id: sender.id, name: sender.name, project: sender.projectTitle },
                  replyTool: "bot_send",
                  ...(input.handoff ? { sourceContext: sourceLink } : {}),
                },
              }).pipe(Effect.mapError(failure));
        const message = prefix === "" ? input.message : `${prefix}\n\n${input.message}`;
        return yield* bots
          .withCurrent(input.target, (target) =>
            Effect.gen(function* () {
              if (input.handoff && target.id === sender?.id) {
                return yield* failure({ message: "Choose another bot for this handoff." });
              }
              const mode = input.handoff ? "queue" : input.mode;
              const result = yield* orchestrator.sendToThread(scope, {
                threadId: target.currentThreadId,
                message,
                ...(mode === undefined ? {} : { mode }),
                ...(input.clientRequestId === undefined
                  ? {}
                  : { clientRequestId: input.clientRequestId }),
              });
              if (
                input.handoff &&
                sender !== null &&
                sourceThread !== undefined &&
                sourceLink !== undefined
              ) {
                yield* bots
                  .addHandoff(sender.id, {
                    targetBotId: target.id,
                    targetName: target.name,
                    sourceThreadId: sourceThread,
                    sourceLink,
                    targetThreadId: result.threadId,
                    targetMessageId: result.messageId,
                    runId: result.runId,
                    task: input.message,
                  })
                  .pipe(
                    Effect.mapError(
                      () =>
                        new OrchestratorMcpFailure({
                          code: "orchestration_error",
                          message:
                            "The task was sent, but the handoff could not be recorded. Retry with the same clientRequestId.",
                        }),
                    ),
                  );
              }
              return result;
            }),
          )
          .pipe(
            Effect.mapError((cause) => (isOrchestratorMcpFailure(cause) ? cause : failure(cause))),
          );
      }),
  ),
  bot_memory: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const bots = yield* ProjectBots.ProjectBots;
      const scope = yield* McpInvocationContext.McpInvocationContext;
      if (scope.thread === undefined)
        return yield* failure({ message: meCodeCopy.errors.notFound });
      const bot = yield* bots.forThread(scope.thread.threadId).pipe(Effect.mapError(failure));
      if (bot === null || bot.currentThreadId !== scope.thread.threadId)
        return yield* failure({ message: meCodeCopy.errors.notFound });
      const commandId = CommandId.make(`bot-memory:${yield* randomUuidV4}`);
      yield* bots
        .command({
          ...(input.action === "put"
            ? { type: "memory.put" as const, title: input.title, content: input.content }
            : { type: "memory.remove" as const }),
          commandId,
          botId: bot.id,
          id: input.id,
          expectedRevision: input.expectedRevision,
        })
        .pipe(Effect.mapError(failure));
      return yield* bots.detail(bot.id).pipe(Effect.mapError(failure));
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof BotToolkit.tools>;

export const layer = McpToolAccess.toLayer(BotToolkit, handlers);
