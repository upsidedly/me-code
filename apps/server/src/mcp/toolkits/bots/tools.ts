import {
  OrchestratorMcpFailure,
  OrchestratorMcpThreadSendResult,
  ProjectBotDetail,
  ProjectBot,
  ProjectBotMemory,
  ProjectBotsQuery,
  ProjectBotsSnapshot,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
  NonNegativeInt,
  PositiveInt,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";
import * as ProjectBots from "../../../bots/ProjectBots.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ScratchThreadPromotion from "../../../project/ScratchThreadPromotion.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagement.ThreadManagementService,
    ProjectBots.ProjectBots,
    OrchestratorMcpService.OrchestratorMcpService,
  ],
};
const target = TrimmedNonEmptyString.check(Schema.isMaxLength(512));
const list = Tool.make("bot_list", {
  ...shared,
  parameters: ProjectBotsQuery,
  success: ProjectBotsSnapshot,
  description:
    "Find persistent project bots by name, project, state and stable ID. Compact live roster; no model turn or transcript download. Targeted fixes still use delegate_task.",
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);
const read = Tool.make("bot_read", {
  ...shared,
  parameters: Schema.Struct({ target }),
  success: ProjectBotDetail,
  description:
    "Read a bot's saved memory, session history and current workers. target is its stable ID, exact bot name, project name or project folder. Ambiguous names fail; choose an ID from bot_list.",
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);
const send = Tool.make("bot_send", {
  ...shared,
  parameters: Schema.Struct({
    target,
    message: TrimmedNonEmptyString.check(Schema.isMaxLength(100000)),
    mode: Schema.optional(Schema.Literals(["auto", "queue", "steer", "restart"])),
    handoff: Schema.optional(Schema.Boolean),
    clientRequestId: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
  }),
  success: OrchestratorMcpThreadSendResult,
  description:
    "Message a project bot by exact bot/project name, folder or stable ID. Resolves its current session on the server; no copied thread ID. Use a stable clientRequestId. This starts or steers work subject to your existing permissions. The receipt identifies the run; bot_read shows state. For work you are handing to another project bot, pass handoff=true and clientRequestId. It queues a distinct run and records the task, source context and result in your chat. For ordinary replies, omit handoff.",
})
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, true);
const memory = Tool.make("bot_memory", {
  ...shared,
  parameters: Schema.Union([
    Schema.Struct({
      action: Schema.Literal("put"),
      id: ProjectBotMemory.fields.id,
      title: ProjectBotMemory.fields.title,
      content: ProjectBotMemory.fields.content,
      expectedRevision: NonNegativeInt,
    }),
    Schema.Struct({
      action: Schema.Literal("remove"),
      id: ProjectBotMemory.fields.id,
      expectedRevision: PositiveInt,
    }),
  ]),
  success: ProjectBotDetail,
  description:
    "Update this bot's durable memory, separate from context. Save concise verified project facts, decisions and handoffs, never credentials or raw transcripts. Put uses expectedRevision 0 for a new entry; read current revisions with bot_read. Concurrent changes fail instead of overwriting. Up to 64 entries, 6000 characters each; bounded relevant entries are recalled on each ordinary turn. Only the current bot session can write its memory.",
})
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const promote = Tool.make("bot_promote", {
  ...shared,
  dependencies: [...shared.dependencies, ScratchThreadPromotion.ScratchThreadPromotion],
  parameters: Schema.Struct({ name: ProjectBot.fields.name }),
  success: Schema.Struct({ projectId: ProjectId, threadId: ThreadId, link: Schema.String }),
  description:
    "When the user asks to turn this No project chat into a named project and bot, call this with the requested name. Promotes your own chat and its existing folder in place, keeping its history. The same chat becomes the bot's main conversation. Requires a live full-access/default turn. Use the returned link in your reply.",
})
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const BotToolkit = Toolkit.make(list, read, send, memory, promote);
