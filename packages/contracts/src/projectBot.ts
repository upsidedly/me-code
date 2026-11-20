import * as Schema from "effect/Schema";

import {
  CommandId,
  MessageId,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { OrchestrationV2RunStatus } from "./orchestrationV2.ts";
import { ModelSelection } from "./modelSelection.ts";

export const PikminSpecies = Schema.Literals([
  "red",
  "yellow",
  "blue",
  "purple",
  "white",
  "rock",
  "winged",
  "ice",
  "glow",
]);
export type PikminSpecies = typeof PikminSpecies.Type;
export const PikminGrowth = Schema.Literals(["reference", "leaf", "bud", "flower"]);
export type PikminGrowth = typeof PikminGrowth.Type;
export const ProjectBotId = TrimmedNonEmptyString.check(Schema.isMaxLength(512));
export type ProjectBotId = typeof ProjectBotId.Type;
export const ProjectBot = Schema.Struct({
  id: ProjectBotId,
  projectId: ProjectId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  currentThreadId: ThreadId,
  species: PikminSpecies,
  growth: PikminGrowth,
  retired: Schema.Boolean,
  pinned: Schema.optionalKey(Schema.Boolean),
  active: Schema.optionalKey(Schema.Boolean),
  lastActivityAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  revision: PositiveInt,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type ProjectBot = typeof ProjectBot.Type;

export const ProjectBotMemory = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  title: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  content: TrimmedNonEmptyString.check(Schema.isMaxLength(6000)),
  revision: PositiveInt,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type ProjectBotMemory = typeof ProjectBotMemory.Type;
export const ProjectBotSession = Schema.Struct({ threadId: ThreadId, createdAt: Schema.String });
export const ProjectBotPhase = Schema.Literals([
  "ready",
  "working",
  "waiting",
  "failed",
  "retired",
  "unavailable",
]);
export const ProjectBotSummary = Schema.Struct({
  ...ProjectBot.fields,
  projectTitle: Schema.String,
  workspaceRoot: Schema.String,
  phase: ProjectBotPhase,
});
export type ProjectBotSummary = typeof ProjectBotSummary.Type;
export const ProjectBotWorker = Schema.Struct({
  threadId: ThreadId,
  title: Schema.String,
  phase: ProjectBotPhase,
});
export const ProjectBotHandoff = Schema.Struct({
  targetBotId: ProjectBotId,
  targetName: Schema.String,
  sourceThreadId: ThreadId,
  sourceLink: Schema.String,
  targetThreadId: ThreadId,
  targetMessageId: MessageId,
  runId: RunId,
  task: Schema.String,
  status: Schema.NullOr(OrchestrationV2RunStatus),
  result: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
});
export type ProjectBotHandoff = typeof ProjectBotHandoff.Type;

export const ProjectBotDetail = Schema.Struct({
  bot: ProjectBotSummary,
  memory: Schema.Array(ProjectBotMemory),
  sessions: Schema.Array(ProjectBotSession),
  workers: Schema.Array(ProjectBotWorker),
  handoffs: Schema.optional(Schema.Array(ProjectBotHandoff)),
});
export type ProjectBotDetail = typeof ProjectBotDetail.Type;
export const ProjectBotsQuery = Schema.Struct({
  projectId: Schema.optional(ProjectId),
  includeRetired: Schema.optional(Schema.Boolean),
});
export type ProjectBotsQuery = typeof ProjectBotsQuery.Type;
export const ProjectBotsSnapshot = Schema.Struct({
  bots: Schema.Array(ProjectBotSummary),
  truncated: Schema.Boolean,
});
export type ProjectBotsSnapshot = typeof ProjectBotsSnapshot.Type;
export const ProjectBotTarget = Schema.Struct({
  includeHandoffs: Schema.optional(Schema.Boolean),
  target: TrimmedNonEmptyString.check(Schema.isMaxLength(512)),
});
export const ProjectBotCommand = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("activity.set"),
    commandId: CommandId,
    bots: Schema.Array(Schema.Struct({ botId: ProjectBotId, expectedRevision: PositiveInt })).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(200),
    ),
    active: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("agent.start"),
    commandId: CommandId,
    botId: ProjectBotId,
    expectedThreadId: ThreadId,
    task: TrimmedNonEmptyString.check(Schema.isMaxLength(120000)),
  }),
  Schema.Struct({
    type: Schema.Literal("create"),
    commandId: CommandId,
    projectId: ProjectId,
    threadId: Schema.optional(ThreadId),
    name: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(120))),
    modelSelection: Schema.optional(ModelSelection),
    species: Schema.optional(PikminSpecies),
  }),
  Schema.Struct({
    type: Schema.Literal("update"),
    commandId: CommandId,
    botId: ProjectBotId,
    expectedRevision: PositiveInt,
    name: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(120))),
    species: Schema.optional(PikminSpecies),
    growth: Schema.optional(PikminGrowth),
    retired: Schema.optional(Schema.Boolean),
    pinned: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({
    type: Schema.Literal("new-session"),
    commandId: CommandId,
    botId: ProjectBotId,
    targetThreadId: Schema.optional(ThreadId),
  }),
  Schema.Struct({
    type: Schema.Literal("send"),
    commandId: CommandId,
    botId: ProjectBotId,
    messageId: MessageId,
    text: TrimmedNonEmptyString.check(Schema.isMaxLength(120000)),
    mode: Schema.Literals(["auto", "queue", "steer"]),
  }),
  Schema.Struct({
    type: Schema.Literal("stop"),
    commandId: CommandId,
    botId: ProjectBotId,
    expectedThreadId: ThreadId,
  }),
  Schema.Struct({
    type: Schema.Literal("memory.put"),
    commandId: CommandId,
    botId: ProjectBotId,
    id: ProjectBotMemory.fields.id,
    title: ProjectBotMemory.fields.title,
    content: ProjectBotMemory.fields.content,
    expectedRevision: NonNegativeInt,
  }),
  Schema.Struct({
    type: Schema.Literal("memory.remove"),
    commandId: CommandId,
    botId: ProjectBotId,
    id: ProjectBotMemory.fields.id,
    expectedRevision: PositiveInt,
  }),
  Schema.Struct({
    type: Schema.Literal("move"),
    commandId: CommandId,
    threadId: ThreadId,
    projectId: Schema.NullOr(ProjectId),
    expectedProjectId: Schema.optional(ProjectId),
  }),
]);
export type ProjectBotCommand = typeof ProjectBotCommand.Type;
export const ProjectBotCommandResult = Schema.Struct({
  bot: Schema.NullOr(ProjectBot),
  threadId: Schema.NullOr(ThreadId),
});
export type ProjectBotCommandResult = typeof ProjectBotCommandResult.Type;

export class ProjectBotError extends Schema.TaggedError<ProjectBotError>()("ProjectBotError", {
  code: Schema.Literals([
    "not_found",
    "ambiguous",
    "conflict",
    "duplicate",
    "retired",
    "busy",
    "invalid",
    "storage",
  ]),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
