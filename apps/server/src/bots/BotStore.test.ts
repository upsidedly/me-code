import * as BotContext from "./BotContext.ts";
import { assert, it } from "@effect/vitest";
import { MessageId, ProjectId, RunId, ThreadId, type ProjectBot } from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import * as BotStore from "./BotStore.ts";

// Only the indexed projection columns this store reads; no providers, accounts,
// user database, migrations or background clients are involved.
const fixtures = Layer.effectDiscard(
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`CREATE TABLE projection_projects(project_id TEXT PRIMARY KEY, title TEXT, workspace_root TEXT, deleted_at TEXT, pinned_at TEXT)`;
    yield* sql`CREATE TABLE orchestration_v2_projection_threads(thread_id TEXT PRIMARY KEY, project_id TEXT, updated_at TEXT, archived_at TEXT, deleted_at TEXT)`;
    yield* sql`CREATE TABLE orchestration_v2_projection_runs(run_id TEXT PRIMARY KEY, thread_id TEXT, ordinal INTEGER, status TEXT, payload_json TEXT)`;
    yield* sql`CREATE TABLE orchestration_v2_projection_messages(message_id TEXT PRIMARY KEY, thread_id TEXT, run_id TEXT, role TEXT, created_at TEXT, payload_json TEXT)`;
    yield* sql`CREATE TABLE orchestration_v2_projection_runtime_requests(thread_id TEXT, status TEXT)`;
    yield* sql`CREATE TABLE orchestration_v2_projection_subagents(thread_id TEXT, status TEXT)`;
    yield* sql`CREATE TABLE orchestration_v2_projection_provider_threads(thread_id TEXT, payload_json TEXT)`;
    yield* sql`INSERT INTO projection_projects VALUES ('p1','One','/one',NULL,NULL), ('p2','Two','/two',NULL,NULL), ('p3','Three','/three',NULL,NULL)`;
    yield* sql`INSERT INTO orchestration_v2_projection_threads VALUES ('s1','p1','2026-11-16T00:00:00Z',NULL,NULL), ('s2','p1','2026-11-16T00:00:00Z',NULL,NULL), ('s3','p3','2026-11-16T00:00:00Z',NULL,NULL)`;
  }),
).pipe(Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })));
const testLayer = BotStore.layer.pipe(Layer.provideMerge(fixtures));
const bot = (id = "bot:one", projectId = "p1", threadId = "s1"): ProjectBot => ({
  id,
  projectId: ProjectId.make(projectId),
  currentThreadId: ThreadId.make(threadId),
  name: "Main",
  species: "blue",
  growth: "leaf",
  retired: false,
  revision: 1,
  createdAt: "2026-11-16T00:00:00Z",
  updatedAt: "2026-11-16T00:00:00Z",
});

it.effect(
  "keeps identity, appearance and revisioned memory across sessions, retirement and service restart",
  () =>
    Effect.gen(function* () {
      const store = yield* BotStore.BotStore;
      yield* store.create(bot());
      assert.equal((yield* store.get("bot:one")).active, false);
      const created = yield* store.get("bot:one");
      assert.isFalse(created.pinned);
      const pinned = yield* store.update(created.id, created.revision, { pinned: true });
      assert.isTrue(pinned.pinned);
      assert.isFalse(pinned.active);
      yield* store.recordActivity(ThreadId.make("s1"), "2026-11-16T01:00:00Z");
      const active = yield* store.get("bot:one");
      assert.equal(active.active, true);
      yield* store.setActivity([{ botId: active.id, expectedRevision: active.revision }], false);
      yield* store.recordActivity(ThreadId.make("s1"), "2026-11-16T01:00:00Z");
      assert.equal((yield* store.get("bot:one")).active, false);
      yield* store.recordActivity(ThreadId.make("s2"), "2026-11-16T02:00:00Z");
      assert.equal((yield* store.get("bot:one")).active, true);
      yield* store.putMemory("bot:one", {
        id: "architecture",
        title: "Architecture",
        content: "Use the existing provider boundary.",
        expectedRevision: 0,
      });
      const session = yield* store.bindSession("bot:one", ThreadId.make("s1"), ThreadId.make("s2"));
      assert.equal(session.id, "bot:one");
      assert.equal(session.species, "blue");
      assert.equal((yield* store.sessions(session.id)).length, 2);
      const retired = yield* store.update(session.id, session.revision, { retired: true });
      assert.equal((yield* store.list({})).length, 0);
      assert.equal((yield* store.list({ includeRetired: true }))[0]?.phase, "retired");
      const reactivated = yield* store.update(retired.id, retired.revision, { retired: false });
      assert.equal(reactivated.currentThreadId, "s2");
      const stale = yield* Effect.exit(
        store.putMemory(reactivated.id, {
          id: "architecture",
          title: "Stale",
          content: "Must not overwrite",
          expectedRevision: 0,
        }),
      );
      assert.isTrue(Exit.isFailure(stale));
      // Rebuild the service over the same durable database, with fresh in-memory state.
      yield* Effect.scoped(
        Effect.gen(function* () {
          const reopened = yield* BotStore.BotStore;
          assert.equal((yield* reopened.get(reactivated.id)).currentThreadId, "s2");
          const persisted = yield* reopened.get(reactivated.id);
          assert.isTrue(persisted.pinned);
          assert.isTrue(persisted.active);
          const unpinned = yield* reopened.update(persisted.id, persisted.revision, {
            pinned: false,
          });
          assert.isFalse(unpinned.pinned);
          assert.isTrue(unpinned.active);
          assert.equal(
            (yield* reopened.memory(reactivated.id))[0]?.content,
            "Use the existing provider boundary.",
          );
        }).pipe(Effect.provide(Layer.fresh(BotStore.layer))),
      );
    }).pipe(Effect.provide(testLayer)),
);

it.effect("carries existing project pins forward to bot pins once", () =>
  Effect.gen(function* () {
    const store = yield* BotStore.BotStore;
    const sql = yield* SqlClient.SqlClient;
    const existing = yield* store.create(bot());
    yield* sql`ALTER TABLE me_code_bots DROP COLUMN pinned`;
    yield* sql`UPDATE projection_projects SET pinned_at = '2026-11-16T00:00:00Z' WHERE project_id = 'p1'`;

    yield* Effect.scoped(
      Effect.gen(function* () {
        const reopened = yield* BotStore.BotStore;
        const migrated = yield* reopened.get(existing.id);
        assert.isTrue(migrated.pinned);
        yield* reopened.update(migrated.id, migrated.revision, { pinned: false });
      }).pipe(Effect.provide(Layer.fresh(BotStore.layer))),
    );

    yield* Effect.scoped(
      Effect.gen(function* () {
        const reopened = yield* BotStore.BotStore;
        assert.isFalse((yield* reopened.get(existing.id)).pinned);
      }).pipe(Effect.provide(Layer.fresh(BotStore.layer))),
    );
  }).pipe(Effect.provide(testLayer)),
);

it.effect(
  "moves current bot ownership atomically with its projection and rolls back a conflicting move",
  () =>
    Effect.gen(function* () {
      const store = yield* BotStore.BotStore;
      const sql = yield* SqlClient.SqlClient;
      yield* store.create(bot());
      yield* store.create(bot("bot:three", "p3", "s3"));
      yield* sql.withTransaction(
        Effect.gen(function* () {
          yield* sql`UPDATE orchestration_v2_projection_threads SET project_id = 'p2', updated_at = '2026-11-16T01:00:00Z' WHERE thread_id = 's1'`;
          yield* store.moveProjectForThread(
            ThreadId.make("s1"),
            ProjectId.make("p2"),
            "2026-11-16T01:00:00Z",
          );
        }),
      );
      const moved = yield* store.get("bot:one");
      assert.equal(moved.projectId, "p2");
      assert.equal(moved.revision, 2);
      assert.equal(
        (yield* store.list({ projectId: ProjectId.make("p2") }))[0]?.workspaceRoot,
        "/two",
      );
      const conflict = yield* Effect.exit(
        sql.withTransaction(
          Effect.gen(function* () {
            yield* sql`UPDATE orchestration_v2_projection_threads SET project_id = 'p3' WHERE thread_id = 's1'`;
            yield* store.moveProjectForThread(
              ThreadId.make("s1"),
              ProjectId.make("p3"),
              "2026-11-16T02:00:00Z",
            );
          }),
        ),
      );
      assert.isTrue(Exit.isFailure(conflict));
      assert.equal((yield* store.get("bot:one")).projectId, "p2");
      const rows = yield* sql<{
        project_id: string;
      }>`SELECT project_id FROM orchestration_v2_projection_threads WHERE thread_id = 's1'`;
      assert.equal(rows[0]?.project_id, "p2");
      // Moving a historical session must not relocate the current bot.
      yield* sql`UPDATE orchestration_v2_projection_threads SET project_id = 'p2' WHERE thread_id = 's2'`;
      yield* store.bindSession("bot:one", ThreadId.make("s1"), ThreadId.make("s2"));
      yield* sql`UPDATE orchestration_v2_projection_threads SET project_id = 'p1' WHERE thread_id = 's1'`;
      assert.equal((yield* store.get("bot:one")).projectId, "p2");
    }).pipe(Effect.provide(testLayer)),
);

it.effect("rejects duplicate project bots and stale metadata without changing saved state", () =>
  Effect.gen(function* () {
    const store = yield* BotStore.BotStore;
    yield* store.create(bot());
    yield* store.create(bot("bot:three", "p3", "s3"));
    const before = yield* store.get("bot:one");
    assert.isTrue(
      Exit.isFailure(
        yield* Effect.exit(
          store.setActivity(
            [
              { botId: before.id, expectedRevision: before.revision },
              { botId: "bot:three", expectedRevision: 999 },
            ],
            true,
          ),
        ),
      ),
    );
    assert.equal((yield* store.get("bot:one")).active, false);
    assert.isTrue(Exit.isFailure(yield* Effect.exit(store.create(bot("bot:duplicate")))));
    yield* store.update("bot:one", 1, { name: "Renamed" });
    assert.isTrue(
      Exit.isFailure(yield* Effect.exit(store.update("bot:one", 1, { name: "Stale" }))),
    );
    assert.equal((yield* store.get("bot:one")).name, "Renamed");
    const writes = yield* Effect.all(
      [
        Effect.exit(
          store.putMemory("bot:one", {
            id: "shared",
            title: "First",
            content: "A",
            expectedRevision: 0,
          }),
        ),
        Effect.exit(
          store.putMemory("bot:one", {
            id: "shared",
            title: "Second",
            content: "B",
            expectedRevision: 0,
          }),
        ),
      ],
      { concurrency: 2 },
    );
    assert.equal(writes.filter(Exit.isSuccess).length, 1);
    assert.equal((yield* store.memory("bot:one")).length, 1);
  }).pipe(Effect.provide(testLayer)),
);

it.effect("keeps permanent memory inspectable when its project becomes unavailable", () =>
  Effect.gen(function* () {
    const store = yield* BotStore.BotStore;
    const sql = yield* SqlClient.SqlClient;
    yield* store.create(bot());
    yield* store.putMemory("bot:one", {
      id: "decision",
      title: "Decision",
      content: "Retain this project decision.",
      expectedRevision: 0,
    });
    yield* sql`UPDATE projection_projects SET deleted_at = '2026-11-16T02:00:00Z' WHERE project_id = 'p1'`;
    assert.equal((yield* store.list({ includeRetired: true }))[0]?.phase, "unavailable");
    assert.equal((yield* store.memory("bot:one"))[0]?.content, "Retain this project decision.");
  }).pipe(Effect.provide(testLayer)),
);

it.effect(
  "recalls only the current bot's durable memory and keeps other-bot awareness compact",
  () =>
    Effect.gen(function* () {
      const store = yield* BotStore.BotStore;
      const context = yield* BotContext.BotContext;
      yield* store.create(bot());
      yield* store.create(bot("bot:three", "p3", "s3"));
      yield* store.putMemory("bot:one", {
        id: "decision",
        title: "Workspace policy",
        content: "Use transactional project moves.",
        expectedRevision: 0,
      });
      yield* store.putMemory("bot:three", {
        id: "private",
        title: "Other project",
        content: "Other project's private fixture memory.",
        expectedRevision: 0,
      });
      const recalled = yield* context.forTurn(ThreadId.make("s1"), "workspace policy");
      assert.isTrue(recalled.includes("Use transactional project moves."));
      assert.isTrue(recalled.includes("bot:three"));
      assert.isFalse(recalled.includes("Other project's private fixture memory."));
      const workerContext = yield* context.forTurn(
        ThreadId.make("worker"),
        "policy",
        ThreadId.make("s1"),
      );
      assert.isTrue(workerContext.includes("ownerBot"));
      assert.isTrue(workerContext.includes("Use transactional project moves."));
      assert.isFalse(workerContext.includes("Other project's private fixture memory."));
      const next = yield* store.bindSession("bot:one", ThreadId.make("s1"), ThreadId.make("s2"));
      assert.equal(yield* context.forTurn(ThreadId.make("s1"), "policy"), "");
      assert.isTrue(
        (yield* context.forTurn(ThreadId.make("s2"), "policy")).includes(
          "Use transactional project moves.",
        ),
      );
      yield* store.update(next.id, next.revision, { retired: true });
      assert.isTrue(
        Exit.isFailure(yield* Effect.exit(context.forTurn(ThreadId.make("s2"), "policy"))),
      );
    }).pipe(Effect.provide(BotContext.layer.pipe(Layer.provideMerge(testLayer)))),
);

it.effect("projection replay does not rewrite durable bot ownership", () =>
  Effect.gen(function* () {
    const store = yield* BotStore.BotStore;
    const sql = yield* SqlClient.SqlClient;
    yield* store.create(bot());
    yield* sql`UPDATE orchestration_v2_projection_threads SET project_id = 'p2' WHERE thread_id = 's1'`;
    yield* store.moveProjectForThread(
      ThreadId.make("s1"),
      ProjectId.make("p2"),
      "2026-11-16T01:00:00Z",
    );
    // Projection maintenance can replay old project metadata before catching up.
    yield* sql`UPDATE orchestration_v2_projection_threads SET project_id = 'p1' WHERE thread_id = 's1'`;
    assert.equal((yield* store.get("bot:one")).projectId, "p2");
  }).pipe(Effect.provide(testLayer)),
);

it.effect(
  "keeps a bot working while delegated or background work remains and prevents retirement",
  () =>
    Effect.gen(function* () {
      const store = yield* BotStore.BotStore;
      const sql = yield* SqlClient.SqlClient;
      yield* store.create(bot());
      yield* sql`INSERT INTO orchestration_v2_projection_runs (run_id, thread_id, ordinal, status) VALUES ('run1', 's1', 1, 'completed')`;
      yield* sql`INSERT INTO orchestration_v2_projection_subagents VALUES ('s1', 'running')`;
      assert.equal((yield* store.list({}))[0]?.phase, "working");
      assert.isTrue(
        Exit.isFailure(yield* Effect.exit(store.update("bot:one", 1, { retired: true }))),
      );
      assert.isTrue(
        Exit.isFailure(
          yield* Effect.exit(
            store.bindSession("bot:one", ThreadId.make("s1"), ThreadId.make("s2")),
          ),
        ),
      );
      yield* sql`UPDATE orchestration_v2_projection_subagents SET status = 'idle'`;
      assert.equal((yield* store.list({}))[0]?.phase, "ready");
      yield* sql`INSERT INTO orchestration_v2_projection_provider_threads VALUES ('s1', '{"pendingBackgroundTasks":[{"kind":"subagent"}]}')`;
      assert.equal((yield* store.list({}))[0]?.phase, "working");
      yield* sql`UPDATE orchestration_v2_projection_provider_threads SET payload_json = '{}'`;
      assert.equal((yield* store.list({}))[0]?.phase, "ready");
      yield* sql`INSERT INTO orchestration_v2_projection_runtime_requests VALUES ('s1', 'pending')`;
      assert.equal((yield* store.list({}))[0]?.phase, "waiting");
    }).pipe(Effect.provide(testLayer)),
);

it.effect("keeps one handoff receipt and reads the result from its assigned run", () =>
  Effect.gen(function* () {
    const store = yield* BotStore.BotStore;
    const sql = yield* SqlClient.SqlClient;
    yield* store.create(bot());
    yield* store.create(bot("bot:three", "p3", "s3"));
    const receipt = {
      targetBotId: "bot:three",
      targetName: "Main",
      sourceThreadId: ThreadId.make("s1"),
      sourceLink: "[Main](t3://thread/s1)",
      targetThreadId: ThreadId.make("s3"),
      targetMessageId: MessageId.make("question"),
      runId: RunId.make("assigned"),
      task: "Summarize the open PRs.",
    };
    yield* store.addHandoff("bot:one", receipt);
    yield* store.addHandoff("bot:one", { ...receipt, task: "Duplicate attempt" });
    assert.deepEqual(
      (yield* store.handoffs("bot:one")).map(({ task, status, result }) => ({
        task,
        status,
        result,
      })),
      [{ task: receipt.task, status: null, result: null }],
    );
    yield* sql`INSERT INTO orchestration_v2_projection_runs VALUES ('assigned', 's3', 1, 'queued', '{"rootNodeId":"root"}')`;
    assert.equal((yield* store.handoffs("bot:one"))[0]?.status, "queued");
    yield* sql`INSERT INTO orchestration_v2_projection_messages VALUES
      ('answer', 's3', 'assigned', 'assistant', '2026-11-18', '{"text":"Assigned result","streaming":false,"nodeId":"root"}'),
      ('child', 's3', 'assigned', 'assistant', '2026-11-19', '{"text":"Child work","streaming":false,"nodeId":"child"}'),
      ('other', 's3', 'unrelated', 'assistant', '2026-11-20', '{"text":"Unrelated result","streaming":false,"nodeId":"root"}')`;
    yield* sql`UPDATE orchestration_v2_projection_runs SET status = 'completed' WHERE run_id = 'assigned'`;
    assert.equal((yield* store.handoffs("bot:one"))[0]?.result, "Assigned result");
    yield* sql`UPDATE orchestration_v2_projection_threads SET deleted_at = '2026-11-20' WHERE thread_id = 's3'`;
    assert.equal((yield* store.handoffs("bot:one"))[0]?.result, null);
    assert.lengthOf(yield* store.handoffs("bot:three"), 0);
  }).pipe(Effect.provide(testLayer)),
);
