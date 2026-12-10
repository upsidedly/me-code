import * as BotStore from "../bots/BotStore.ts";
import * as ProjectStore from "./ProjectStore.ts";
import * as Exit from "effect/Exit";
import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EventId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  ThreadId,
  type OrchestrationV2AppThread,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";

import * as Sqlite from "../persistence/Sqlite.ts";
import * as EventSink from "./EventSink.ts";
import * as EventStore from "./EventStore.ts";
import { planProjectCommand } from "./ProjectCommands.ts";
import * as ProjectionStore from "./ProjectionStore.ts";

const layer = EventSink.layer.pipe(
  Layer.provideMerge(
    Layer.merge(
      EventStore.layer,
      ProjectionStore.layer.pipe(Layer.provide(NodeCrypto.layerDigest)),
    ),
  ),
  Layer.provide(Sqlite.layerMemory),
);

const threadFixture = (
  id: ThreadId,
  projectId: ProjectId,
  now: DateTime.Utc,
  providerInstanceId = ProviderInstanceId.make("codex"),
): OrchestrationV2AppThread => ({
  id,
  projectId,
  title: "Source",
  createdBy: "user",
  creationSource: "web",
  providerInstanceId,
  modelSelection: { instanceId: providerInstanceId, model: "gpt-5" },
  runtimeMode: "full-access",
  interactionMode: "default",
  branch: null,
  worktreePath: null,
  activeProviderThreadId: null,
  lineage: { rootThreadId: id, parentThreadId: null, relationshipToParent: null },
  forkedFrom: null,
  createdAt: now,
  updatedAt: now,
  archivedAt: null,
  deletedAt: null,
  settledOverride: null,
  settledAt: null,
  snoozedUntil: null,
  snoozedAt: null,
  lastVisitedAt: null,
});

it.effect("rejects a planned fork whose source was deleted before it committed", () =>
  Effect.gen(function* () {
    const sink = yield* EventSink.EventSinkV2;
    const projections = yield* ProjectionStore.ProjectionStoreV2;
    const now = yield* DateTime.now;
    const sourceId = ThreadId.make("fork-source");
    const targetId = ThreadId.make("fork-target");
    const providerInstanceId = ProviderInstanceId.make("codex");
    const source = threadFixture(sourceId, ProjectId.make("project"), now, providerInstanceId);
    yield* sink.write({
      events: [
        {
          id: EventId.make("source-created"),
          type: "thread.created",
          threadId: sourceId,
          occurredAt: now,
          payload: source,
        },
      ],
    });
    const plannedFork = {
      commandId: CommandId.make("fork"),
      commandType: "thread.fork",
      threadId: targetId,
      acceptedAt: now,
      effects: [],
      events: [
        {
          id: EventId.make("fork-created"),
          type: "thread.created" as const,
          threadId: targetId,
          occurredAt: now,
          payload: {
            ...source,
            id: targetId,
            forkedFrom: { type: "run" as const, threadId: sourceId, runId: RunId.make("run") },
          },
        },
      ],
    };
    yield* sink.write({
      events: [
        {
          id: EventId.make("source-deleted"),
          type: "thread.deleted",
          threadId: sourceId,
          occurredAt: now,
          payload: { ...source, deletedAt: now },
        },
      ],
    });
    const rejected = yield* sink.commitCommand(plannedFork);
    assert.equal(rejected.receipt.status, "rejected");
    assert.isFalse(rejected.committed);
    const replayed = yield* sink.commitCommand(plannedFork);
    assert.deepEqual(replayed.receipt, rejected.receipt);
    assert.isFalse(replayed.committed);
    const missing = yield* projections.getThread(targetId).pipe(Effect.flip);
    assert.instanceOf(missing, ProjectionStore.ProjectionStoreThreadNotFoundError);
  }).pipe(Effect.provide(layer)),
);

const layerBotSink = EventSink.layer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(EventStore.layer, ProjectionStore.layer, ProjectStore.layer, BotStore.layer),
  ),
  Layer.provide(Sqlite.layerMemory),
);

it.effect(
  "commits bot project moves with events and receipts while projection replay stays read-only to bots",
  () =>
    Effect.gen(function* () {
      const sink = yield* EventSink.EventSinkV2;
      const bots = yield* BotStore.BotStore;
      const projects = yield* ProjectStore.ProjectStoreV2;
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const events = yield* EventStore.EventStoreV2;
      const now = yield* DateTime.now;
      const timestamp = DateTime.formatIso(now);
      for (const [index, key] of ["one", "two", "three"].entries()) {
        const projectId = ProjectId.make(key);
        yield* projects.apply({
          sequence: index + 1,
          eventId: EventId.make(`project:${key}`),
          aggregateKind: "project",
          aggregateId: projectId,
          occurredAt: timestamp,
          commandId: null,
          causationEventId: null,
          correlationId: null,
          metadata: {},
          type: "project.created",
          payload: {
            projectId,
            title: key,
            workspaceRoot: `/fixture/${key}`,
            defaultModelSelection: null,
            scripts: [],
            createdAt: timestamp,
            updatedAt: timestamp,
          },
        });
      }
      const source = threadFixture(ThreadId.make("bot-session"), ProjectId.make("one"), now);
      yield* sink.write({
        events: [
          {
            id: EventId.make("bot-session-created"),
            type: "thread.created",
            threadId: source.id,
            occurredAt: now,
            payload: source,
          },
        ],
      });
      yield* bots.create({
        id: "bot:one",
        projectId: source.projectId,
        currentThreadId: source.id,
        name: "One",
        species: "blue",
        growth: "leaf",
        retired: false,
        revision: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      const move = {
        commandId: CommandId.make("move-bot"),
        commandType: "thread.metadata.update",
        threadId: source.id,
        acceptedAt: now,
        effects: [],
        events: [
          {
            id: EventId.make("bot-moved"),
            type: "thread.metadata-updated" as const,
            threadId: source.id,
            occurredAt: now,
            payload: { ...source, projectId: ProjectId.make("two") },
          },
        ],
      };
      yield* sink.commitCommand(move);
      assert.equal((yield* bots.get("bot:one")).projectId, "two");
      assert.equal((yield* projections.getThread(source.id)).projectId, "two");
      const revision = (yield* bots.get("bot:one")).revision;
      const replayedReceipt = yield* sink.commitCommand(move);
      assert.isFalse(replayedReceipt.committed);
      assert.equal((yield* bots.get("bot:one")).revision, revision);
      const occupied = threadFixture(ThreadId.make("other-session"), ProjectId.make("three"), now);
      yield* sink.write({
        events: [
          {
            id: EventId.make("other-created"),
            type: "thread.created",
            threadId: occupied.id,
            occurredAt: now,
            payload: occupied,
          },
        ],
      });
      yield* bots.create({
        id: "bot:other",
        projectId: occupied.projectId,
        currentThreadId: occupied.id,
        name: "Other",
        species: "red",
        growth: "leaf",
        retired: false,
        revision: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      const before = yield* events.latestSequence({ threadId: source.id });
      const failed = yield* Effect.exit(
        sink.commitCommand({
          ...move,
          commandId: CommandId.make("conflict-move"),
          events: [
            {
              ...move.events[0]!,
              id: EventId.make("conflict-event"),
              payload: { ...source, projectId: ProjectId.make("three") },
            },
          ],
        }),
      );
      assert.isTrue(Exit.isFailure(failed));
      assert.equal((yield* bots.get("bot:one")).projectId, "two");
      assert.equal((yield* projections.getThread(source.id)).projectId, "two");
      assert.equal(yield* events.latestSequence({ threadId: source.id }), before);
      yield* projections.apply({
        id: EventId.make("replay-old-metadata"),
        type: "thread.metadata-updated",
        threadId: source.id,
        occurredAt: now,
        payload: source,
      });
      assert.equal((yield* bots.get("bot:one")).projectId, "two");
      assert.equal((yield* bots.get("bot:one")).revision, revision);
    }).pipe(Effect.provide(layerBotSink)),
);

it.effect(
  "adopts the first live user session as its project bot exactly once, without replay side effects",
  () =>
    Effect.gen(function* () {
      const sink = yield* EventSink.EventSinkV2;
      const projects = yield* ProjectStore.ProjectStoreV2;
      const bots = yield* BotStore.BotStore;
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const now = yield* DateTime.now;
      const projectId = ProjectId.make("automatic-bot");
      const timestamp = DateTime.formatIso(now);
      yield* projects.apply({
        sequence: 1,
        eventId: EventId.make("automatic-project"),
        aggregateKind: "project",
        aggregateId: projectId,
        occurredAt: timestamp,
        commandId: null,
        causationEventId: null,
        correlationId: null,
        metadata: {},
        type: "project.created",
        payload: {
          projectId,
          title: "Automatic",
          workspaceRoot: "/fixture/automatic",
          defaultModelSelection: null,
          scripts: [],
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      });
      const first = threadFixture(ThreadId.make("automatic-first"), projectId, now);
      const create = (thread: typeof first, key: string) =>
        sink.commitCommand({
          commandId: CommandId.make(key),
          commandType: "thread.create",
          threadId: thread.id,
          acceptedAt: now,
          effects: [],
          events: [
            {
              id: EventId.make(key),
              type: "thread.created",
              threadId: thread.id,
              occurredAt: now,
              payload: thread,
            },
          ],
        });
      yield* create(first, "automatic-first-command");
      const [bot] = yield* bots.list({ projectId });
      assert.equal(bot!.name, "Automatic");
      assert.equal(bot!.currentThreadId, first.id);
      assert.equal(bot!.active, false);
      yield* create(
        threadFixture(ThreadId.make("automatic-later"), projectId, now),
        "automatic-later-command",
      );
      assert.equal((yield* bots.list({ projectId })).length, 1);
      assert.equal((yield* bots.get(bot!.id)).currentThreadId, first.id);
      const messageAt = DateTime.add(now, { seconds: 1 });
      const message = {
        id: EventId.make("bot-user-message"),
        type: "message.updated" as const,
        threadId: ThreadId.make("automatic-later"),
        occurredAt: messageAt,
        payload: {
          id: MessageId.make("bot-user-message"),
          threadId: ThreadId.make("automatic-later"),
          runId: null,
          nodeId: null,
          role: "user" as const,
          text: "Continue",
          attachments: [],
          streaming: false,
          createdBy: "user" as const,
          creationSource: "web" as const,
          createdAt: messageAt,
          updatedAt: messageAt,
        },
      };
      yield* sink.commitCommand({
        commandId: CommandId.make("bot-message"),
        commandType: "message.dispatch",
        threadId: message.threadId,
        acceptedAt: messageAt,
        effects: [],
        events: [message],
      });
      const active = yield* bots.get(bot!.id);
      assert.equal(active.active, true);
      assert.equal(active.lastActivityAt, DateTime.formatIso(messageAt));
      yield* bots.setActivity([{ botId: active.id, expectedRevision: active.revision }], false);
      yield* projections.apply({ ...message, id: EventId.make("bot-message-replay") });
      assert.equal((yield* bots.get(bot!.id)).active, false);
      const replayOnly = {
        ...first,
        id: ThreadId.make("replay-only"),
        projectId: ProjectId.make("no-project"),
      };
      yield* projections.apply({
        id: EventId.make("replay-only"),
        type: "thread.created",
        threadId: replayOnly.id,
        occurredAt: now,
        payload: replayOnly,
      });
      assert.equal((yield* bots.list({ includeRetired: true })).length, 1);
    }).pipe(Effect.provide(layerBotSink)),
);
