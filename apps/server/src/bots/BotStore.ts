import { assignedPikminSpecies } from "@t3tools/shared/pikminions";
import {
  meCodeCopy,
  meCodeExtraCopy,
  ProjectBot,
  ProjectBotError,
  ProjectBotMemory,
  ProjectBotHandoff,
  ProjectBotSession,
  ProjectBotSummary,
  type ProjectBotId,
  type ProjectId,
  type ThreadId,
  type OrchestrationV2AppThread,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

type BotPatch = Partial<
  Pick<ProjectBot, "name" | "species" | "growth" | "retired" | "pinned" | "projectId">
>;

export class BotStore extends Context.Service<
  BotStore,
  {
    readonly list: (query: {
      projectId?: ProjectId | undefined;
      threadId?: ThreadId | undefined;
      target?: string | undefined;
      includeRetired?: boolean | undefined;
    }) => Effect.Effect<ReadonlyArray<ProjectBotSummary>, ProjectBotError>;
    readonly adoptFirstProjectSession: (
      thread: OrchestrationV2AppThread,
    ) => Effect.Effect<void, ProjectBotError>;
    readonly get: (id: ProjectBotId) => Effect.Effect<ProjectBot, ProjectBotError>;
    readonly create: (bot: ProjectBot) => Effect.Effect<ProjectBot, ProjectBotError>;
    readonly update: (
      id: ProjectBotId,
      expectedRevision: number,
      patch: BotPatch,
    ) => Effect.Effect<ProjectBot, ProjectBotError>;
    /** Called by the live event sink inside its existing write transaction. */
    readonly moveProjectForThread: (
      threadId: ThreadId,
      projectId: ProjectId,
      updatedAt: string,
    ) => Effect.Effect<void, ProjectBotError>;
    readonly bindSession: (
      id: ProjectBotId,
      previousThreadId: ThreadId,
      threadId: ThreadId,
    ) => Effect.Effect<ProjectBot, ProjectBotError>;
    readonly sessions: (
      id: ProjectBotId,
    ) => Effect.Effect<ReadonlyArray<typeof ProjectBotSession.Type>, ProjectBotError>;
    readonly memory: (
      id: ProjectBotId,
    ) => Effect.Effect<ReadonlyArray<ProjectBotMemory>, ProjectBotError>;
    readonly putMemory: (
      id: ProjectBotId,
      input: { id: string; title: string; content: string; expectedRevision: number },
    ) => Effect.Effect<void, ProjectBotError>;
    readonly removeMemory: (
      id: ProjectBotId,
      entryId: string,
      expectedRevision: number,
    ) => Effect.Effect<void, ProjectBotError>;
    readonly addHandoff: (
      sourceBotId: ProjectBotId,
      handoff: Omit<ProjectBotHandoff, "status" | "result" | "createdAt">,
    ) => Effect.Effect<void, ProjectBotError>;
    readonly handoffs: (
      sourceBotId: ProjectBotId,
    ) => Effect.Effect<ReadonlyArray<ProjectBotHandoff>, ProjectBotError>;
    readonly changes: Stream.Stream<void>;
    readonly setActivity: (
      bots: ReadonlyArray<{ botId: ProjectBotId; expectedRevision: number }>,
      active: boolean,
    ) => Effect.Effect<void, ProjectBotError>;
    readonly recordActivity: (
      threadId: ThreadId,
      timestamp: string,
    ) => Effect.Effect<void, ProjectBotError>;
    readonly subscribeChanges: Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;
  }
>()("t3/bots/BotStore") {}

const BotDb = Schema.Struct({
  ...ProjectBotSummary.fields,
  retired: Schema.BooleanFromBit,
  pinned: Schema.BooleanFromBit,
  active: Schema.BooleanFromBit,
});
const isProjectBotError = Schema.is(ProjectBotError);
const storageFailure = (cause: unknown) =>
  isProjectBotError(cause)
    ? cause
    : new ProjectBotError({ code: "storage", message: meCodeExtraCopy.storageFailed, cause });
const conflict = () =>
  new ProjectBotError({ code: "conflict", message: meCodeCopy.errors.staleMemoryVersion });
const botConflict = (name: string) =>
  new ProjectBotError({
    code: "conflict",
    message: meCodeExtraCopy.staleBot.replace("{bot}", name),
  });

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const changes = yield* PubSub.sliding<void>(1);

  // Fork-owned tables avoid renumbering upstream's migration history on nightly updates.
  yield* sql`CREATE TABLE IF NOT EXISTS me_code_bots (
    bot_id TEXT PRIMARY KEY, project_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    current_thread_id TEXT NOT NULL, species TEXT NOT NULL, growth TEXT NOT NULL,
    retired INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS me_code_bot_sessions (
    thread_id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES me_code_bots(bot_id), created_at TEXT NOT NULL
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS me_code_bot_sessions_bot_idx ON me_code_bot_sessions(bot_id, created_at)`;
  yield* sql`CREATE TABLE IF NOT EXISTS me_code_bot_memory (
    bot_id TEXT NOT NULL REFERENCES me_code_bots(bot_id), entry_id TEXT NOT NULL,
    title TEXT NOT NULL, content TEXT NOT NULL, revision INTEGER NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(bot_id, entry_id)
  )`;

  yield* sql`CREATE TABLE IF NOT EXISTS me_code_bot_handoffs (
    source_bot_id TEXT NOT NULL REFERENCES me_code_bots(bot_id),
    source_thread_id TEXT NOT NULL,
    source_link TEXT NOT NULL,
    target_bot_id TEXT NOT NULL REFERENCES me_code_bots(bot_id),
    target_thread_id TEXT NOT NULL,
    target_message_id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    task TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS me_code_bot_handoffs_source_idx
    ON me_code_bot_handoffs(source_bot_id, created_at DESC, target_message_id DESC)`;

  // Remove the prototype trigger: replaying projections must never mutate the
  // durable bot record. Live moves join EventSink's command transaction instead.
  yield* sql`DROP TRIGGER IF EXISTS me_code_bot_project_move`;
  yield* sql`CREATE INDEX IF NOT EXISTS me_code_bots_current_thread_idx ON me_code_bots(current_thread_id)`;
  const columns = yield* sql<{ name: string }>`PRAGMA table_info(me_code_bots)`;
  if (!columns.some((column) => column.name === "active")) {
    yield* sql`ALTER TABLE me_code_bots ADD COLUMN active INTEGER NOT NULL DEFAULT 0`;
  }
  if (!columns.some((column) => column.name === "last_activity_at")) {
    yield* sql`ALTER TABLE me_code_bots ADD COLUMN last_activity_at TEXT`;
    yield* sql`UPDATE me_code_bots SET last_activity_at = COALESCE(
      (SELECT MAX(t.updated_at) FROM orchestration_v2_projection_threads t WHERE t.project_id = me_code_bots.project_id), created_at)`;
  }
  if (!columns.some((column) => column.name === "pinned")) {
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`ALTER TABLE me_code_bots ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0`;
        yield* sql`UPDATE me_code_bots SET pinned = 1 WHERE EXISTS (
          SELECT 1 FROM projection_projects p WHERE p.project_id = me_code_bots.project_id
          AND p.pinned_at IS NOT NULL AND p.deleted_at IS NULL)`;
      }),
    );
  }

  const select = SqlSchema.findAll({
    Request: Schema.Struct({
      id: Schema.optional(Schema.String),
      projectId: Schema.optional(Schema.String),
      threadId: Schema.optional(Schema.String),
      target: Schema.optional(Schema.String),
      includeRetired: Schema.Boolean,
    }),
    Result: BotDb,
    execute: (input) => sql`
      SELECT b.bot_id AS "id", b.project_id AS "projectId", b.name,
        b.current_thread_id AS "currentThreadId", b.species, b.growth, b.retired, b.pinned, b.revision,
        b.created_at AS "createdAt", b.updated_at AS "updatedAt", b.active, b.last_activity_at AS "lastActivityAt",
        p.title AS "projectTitle", p.workspace_root AS "workspaceRoot",
        CASE
          WHEN b.retired = 1 THEN 'retired'
          WHEN p.deleted_at IS NOT NULL OR t.thread_id IS NULL OR t.deleted_at IS NOT NULL OR t.archived_at IS NOT NULL THEN 'unavailable'
          WHEN EXISTS (SELECT 1 FROM orchestration_v2_projection_runtime_requests q
            WHERE q.thread_id = b.current_thread_id AND q.status = 'pending') OR r.status = 'waiting'
            OR EXISTS (SELECT 1 FROM orchestration_v2_projection_subagents a
              WHERE a.thread_id = b.current_thread_id AND a.status = 'waiting') THEN 'waiting'
          WHEN r.status IN ('preparing', 'queued', 'starting', 'running')
            OR EXISTS (SELECT 1 FROM orchestration_v2_projection_subagents a
              WHERE a.thread_id = b.current_thread_id AND a.status IN ('pending', 'running', 'waiting'))
            OR EXISTS (SELECT 1 FROM orchestration_v2_projection_provider_threads pt
              WHERE pt.thread_id = b.current_thread_id AND json_array_length(pt.payload_json, '$.pendingBackgroundTasks') > 0)
            THEN 'working'
          WHEN r.status = 'failed' THEN 'failed'
          ELSE 'ready'
        END AS "phase"
      FROM me_code_bots b
      JOIN projection_projects p ON p.project_id = b.project_id
      LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id = b.current_thread_id
      LEFT JOIN orchestration_v2_projection_runs r ON r.run_id = (
        SELECT run_id FROM orchestration_v2_projection_runs latest
        WHERE latest.thread_id = b.current_thread_id ORDER BY latest.ordinal DESC LIMIT 1)
      WHERE ${input.id === undefined ? sql`1` : sql`b.bot_id = ${input.id}`}
        AND ${input.projectId === undefined ? sql`1` : sql`b.project_id = ${input.projectId}`}
        AND ${input.threadId === undefined ? sql`1` : sql`EXISTS (SELECT 1 FROM me_code_bot_sessions s WHERE s.bot_id = b.bot_id AND s.thread_id = ${input.threadId})`}
        AND ${input.includeRetired ? sql`1` : sql`b.retired = 0`}
        AND ${
          input.target === undefined
            ? sql`1`
            : sql`(
          b.bot_id = ${input.target} OR b.project_id = ${input.target}
          OR b.name = ${input.target} COLLATE NOCASE OR p.title = ${input.target} COLLATE NOCASE
          OR p.workspace_root = ${input.target})`
        }
      ORDER BY b.retired, b.name COLLATE NOCASE, b.bot_id LIMIT 201
    `,
  });
  const get = Effect.fn("BotStore.get")(function* (id: ProjectBotId) {
    const rows = yield* select({ id, includeRetired: true }).pipe(Effect.mapError(storageFailure));
    if (rows[0] === undefined)
      return yield* new ProjectBotError({ code: "not_found", message: meCodeCopy.errors.notFound });
    return rows[0];
  });
  const announce = PubSub.publish(changes, undefined).pipe(Effect.asVoid);
  const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));

  const memory = SqlSchema.findAll({
    Request: Schema.String,
    Result: ProjectBotMemory,
    execute: (id) => sql`SELECT entry_id AS "id", title, content, revision,
      created_at AS "createdAt", updated_at AS "updatedAt"
      FROM me_code_bot_memory WHERE bot_id = ${id} ORDER BY updated_at DESC, entry_id LIMIT 65`,
  });
  const sessions = SqlSchema.findAll({
    Request: Schema.String,
    Result: ProjectBotSession,
    execute: (id) => sql`SELECT thread_id AS "threadId", created_at AS "createdAt"
      FROM me_code_bot_sessions WHERE bot_id = ${id} ORDER BY created_at DESC, thread_id DESC LIMIT 100`,
  });
  // These checks share the write transaction with lifecycle changes so newly
  // committed work cannot race retirement or replacement of the current session.
  const assertIdle = Effect.fn("BotStore.assertIdle")(function* (threadId: ThreadId) {
    const rows = yield* sql<{ busy: number }>`SELECT (
      EXISTS (SELECT 1 FROM orchestration_v2_projection_runs
        WHERE thread_id = ${threadId} AND status NOT IN ('completed', 'failed', 'cancelled', 'interrupted', 'rolled_back'))
      OR EXISTS (SELECT 1 FROM orchestration_v2_projection_runtime_requests
        WHERE thread_id = ${threadId} AND status = 'pending')
      OR EXISTS (SELECT 1 FROM orchestration_v2_projection_subagents
        WHERE thread_id = ${threadId} AND status IN ('pending', 'running', 'waiting'))
      OR EXISTS (SELECT 1 FROM orchestration_v2_projection_provider_threads
        WHERE thread_id = ${threadId} AND json_array_length(payload_json, '$.pendingBackgroundTasks') > 0)
    ) AS busy`;
    if (rows[0]?.busy)
      return yield* new ProjectBotError({ code: "busy", message: meCodeExtraCopy.activeWork });
  });
  const update = Effect.fn("BotStore.update")(function* (
    id: ProjectBotId,
    expectedRevision: number,
    patch: BotPatch,
  ) {
    const timestamp = yield* now;
    const result = yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const bot = yield* get(id);
          if (bot.revision !== expectedRevision) return yield* botConflict(bot.name);
          if (patch.retired === true && !bot.retired) yield* assertIdle(bot.currentThreadId);
          const next = { ...bot, ...patch, revision: bot.revision + 1, updatedAt: timestamp };
          const rows = yield* sql<{ revision: number }>`UPDATE me_code_bots SET
        project_id = ${next.projectId}, name = ${next.name}, species = ${next.species}, growth = ${next.growth},
        retired = ${next.retired ? 1 : 0}, pinned = ${next.pinned ? 1 : 0}, revision = ${next.revision},
        updated_at = ${timestamp}
        WHERE bot_id = ${id} AND revision = ${expectedRevision} RETURNING revision`;
          if (rows.length !== 1) return yield* botConflict(bot.name);
          return next;
        }),
      )
      .pipe(Effect.mapError(storageFailure));
    yield* announce;
    return result;
  });

  const handoffs = SqlSchema.findAll({
    Request: ProjectBot.fields.id,
    Result: ProjectBotHandoff,
    execute: (id) => sql`
      WITH recent AS (
        SELECT source_thread_id, source_link, target_bot_id, target_thread_id, target_message_id,
          run_id, task, created_at
        FROM me_code_bot_handoffs
        WHERE source_bot_id = ${id}
        ORDER BY created_at DESC, target_message_id DESC LIMIT 12
      )
      SELECT h.source_thread_id AS "sourceThreadId", h.source_link AS "sourceLink",
        h.target_bot_id AS "targetBotId", b.name AS "targetName", h.target_thread_id AS "targetThreadId",
        h.target_message_id AS "targetMessageId", h.run_id AS "runId", h.task AS "task",
        h.created_at AS "createdAt", r.status,
        CASE WHEN r.status = 'completed' THEN (
          SELECT substr(json_extract(m.payload_json, '$.text'), 1, 2400)
          FROM orchestration_v2_projection_messages m
          WHERE m.thread_id = h.target_thread_id AND m.run_id = h.run_id AND m.role = 'assistant'
            AND json_extract(m.payload_json, '$.streaming') = 0
            AND trim(json_extract(m.payload_json, '$.text')) != ''
            AND (json_extract(m.payload_json, '$.nodeId') IS NULL
              OR json_extract(m.payload_json, '$.nodeId') = json_extract(r.payload_json, '$.rootNodeId'))
          ORDER BY m.created_at DESC, m.message_id DESC LIMIT 1
        ) END AS result
      FROM recent h
      JOIN me_code_bots b ON b.bot_id = h.target_bot_id
      LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id = h.target_thread_id AND t.deleted_at IS NULL
      LEFT JOIN orchestration_v2_projection_runs r ON r.run_id = h.run_id AND r.thread_id = t.thread_id
      ORDER BY h.created_at DESC, h.target_message_id DESC
    `,
  });

  return BotStore.of({
    handoffs: Effect.fn("BotStore.handoffs")(function* (id) {
      return yield* handoffs(id).pipe(Effect.mapError(storageFailure));
    }),
    addHandoff: Effect.fn("BotStore.addHandoff")(function* (sourceBotId, handoff) {
      const now = DateTime.formatIso(yield* DateTime.now);
      yield* sql`INSERT INTO me_code_bot_handoffs (
        source_bot_id, source_thread_id, source_link, target_bot_id, target_thread_id,
        target_message_id, run_id, task, created_at
      ) VALUES (
        ${sourceBotId}, ${handoff.sourceThreadId}, ${handoff.sourceLink}, ${handoff.targetBotId},
        ${handoff.targetThreadId}, ${handoff.targetMessageId}, ${handoff.runId},
        ${handoff.task.slice(0, 2400)}, ${now}
      ) ON CONFLICT(target_message_id) DO NOTHING`.pipe(Effect.mapError(storageFailure));
      yield* announce;
    }),
    setActivity: Effect.fn("BotStore.setActivity")(function* (bots, active) {
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            for (const input of bots) {
              const bot = yield* get(input.botId);
              if (bot.revision !== input.expectedRevision) return yield* botConflict(bot.name);
              yield* sql`UPDATE me_code_bots SET active = ${active ? 1 : 0}, revision = revision + 1 WHERE bot_id = ${bot.id}`;
            }
          }),
        )
        .pipe(Effect.mapError(storageFailure));
      yield* announce;
    }),
    recordActivity: Effect.fn("BotStore.recordActivity")(function* (threadId, timestamp) {
      yield* sql`UPDATE me_code_bots SET active = 1, last_activity_at = ${timestamp}, revision = revision + 1
        WHERE project_id = (SELECT project_id FROM orchestration_v2_projection_threads WHERE thread_id = ${threadId})
        AND retired = 0 AND (last_activity_at IS NULL OR last_activity_at < ${timestamp})`.pipe(
        Effect.mapError(storageFailure),
      );
    }),
    adoptFirstProjectSession: Effect.fn("BotStore.adoptFirstProjectSession")(function* (thread) {
      if (
        thread.createdBy !== "user" ||
        thread.creationSource !== "web" ||
        thread.lineage.parentThreadId !== null ||
        thread.archivedAt !== null ||
        thread.deletedAt !== null
      )
        return;
      const [project] = yield* sql<{
        title: string;
        workspace_root: string;
      }>`SELECT title, workspace_root FROM projection_projects WHERE project_id = ${thread.projectId} AND deleted_at IS NULL`;
      if (
        !project ||
        project.title === "No project" ||
        /\/\.(?:t3|me-code)\/scratch(?:\/|$)/.test(project.workspace_root)
      )
        return;
      if ((yield* select({ projectId: thread.projectId, includeRetired: true }))[0]) return;
      const id = `bot:project:${thread.projectId}`;
      const timestamp = DateTime.formatIso(thread.createdAt);
      yield* sql`INSERT INTO me_code_bots (bot_id, project_id, name, current_thread_id, species, growth, retired, revision, created_at, updated_at)
        VALUES (${id}, ${thread.projectId}, ${project.title.slice(0, 120)}, ${thread.id}, ${assignedPikminSpecies(id)}, 'reference', 0, 1, ${timestamp}, ${timestamp})`;
      yield* sql`INSERT INTO me_code_bot_sessions (thread_id, bot_id, created_at) VALUES (${thread.id}, ${id}, ${timestamp})`;
    }, Effect.mapError(storageFailure)),
    get,
    list: Effect.fn("BotStore.list")((input) =>
      select({ ...input, includeRetired: input.includeRetired ?? false }).pipe(
        Effect.mapError(storageFailure),
      ),
    ),
    create: Effect.fn("BotStore.create")(function* (bot) {
      const result = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const existing = yield* select({ projectId: bot.projectId, includeRetired: true });
            if (existing[0] !== undefined) {
              if (existing[0].id === bot.id) return existing[0];
              return yield* new ProjectBotError({
                code: "duplicate",
                message: meCodeCopy.errors.duplicateProjectBot,
              });
            }
            yield* sql`INSERT INTO me_code_bots (bot_id, project_id, name, current_thread_id, species, growth, retired, pinned, active, last_activity_at, revision, created_at, updated_at)
          VALUES (${bot.id}, ${bot.projectId}, ${bot.name}, ${bot.currentThreadId}, ${bot.species}, ${bot.growth}, ${bot.retired ? 1 : 0}, ${bot.pinned ? 1 : 0}, ${bot.active ? 1 : 0}, ${bot.lastActivityAt ?? null}, ${bot.revision}, ${bot.createdAt}, ${bot.updatedAt})`;
            yield* sql`INSERT INTO me_code_bot_sessions (thread_id, bot_id, created_at) VALUES (${bot.currentThreadId}, ${bot.id}, ${bot.createdAt})`;
            return bot;
          }),
        )
        .pipe(Effect.mapError(storageFailure));
      yield* announce;
      return result;
    }),
    update,
    moveProjectForThread: Effect.fn("BotStore.moveProjectForThread")(
      function* (threadId, projectId, updatedAt) {
        yield* sql`UPDATE me_code_bots SET project_id = ${projectId}, revision = revision + 1, updated_at = ${updatedAt}
        WHERE current_thread_id = ${threadId} AND project_id <> ${projectId}`.pipe(
          Effect.mapError(storageFailure),
        );
        // EventSink publishes the committed application event after its transaction.
      },
    ),
    bindSession: Effect.fn("BotStore.bindSession")(function* (id, previousThreadId, threadId) {
      const timestamp = yield* now;
      const result = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const bot = yield* get(id);
            if (bot.currentThreadId === threadId) return bot;
            if (bot.currentThreadId !== previousThreadId) return yield* botConflict(bot.name);
            yield* assertIdle(bot.currentThreadId);
            yield* sql`INSERT INTO me_code_bot_sessions (thread_id, bot_id, created_at) VALUES (${threadId}, ${id}, ${timestamp})`;
            yield* sql`UPDATE me_code_bots SET current_thread_id = ${threadId}, revision = revision + 1, updated_at = ${timestamp} WHERE bot_id = ${id}`;
            return {
              ...bot,
              currentThreadId: threadId,
              revision: bot.revision + 1,
              updatedAt: timestamp,
            };
          }),
        )
        .pipe(Effect.mapError(storageFailure));
      yield* announce;
      return result;
    }),
    memory: Effect.fn("BotStore.memory")((id) => memory(id).pipe(Effect.mapError(storageFailure))),
    sessions: Effect.fn("BotStore.sessions")((id) =>
      sessions(id).pipe(Effect.mapError(storageFailure)),
    ),
    putMemory: Effect.fn("BotStore.putMemory")(function* (id, input) {
      const timestamp = yield* now;
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* get(id);
            const entries = yield* memory(id);
            const previous = entries.find((entry) => entry.id === input.id);
            if ((previous?.revision ?? 0) !== input.expectedRevision) return yield* conflict();
            if (previous === undefined && entries.length >= 64)
              return yield* new ProjectBotError({
                code: "invalid",
                message: meCodeCopy.errors.invalidMemory,
              });
            if (previous === undefined) {
              yield* sql`INSERT INTO me_code_bot_memory (bot_id, entry_id, title, content, revision, created_at, updated_at)
            VALUES (${id}, ${input.id}, ${input.title}, ${input.content}, 1, ${timestamp}, ${timestamp})`;
            } else {
              const written = yield* sql<{
                revision: number;
              }>`UPDATE me_code_bot_memory SET title = ${input.title}, content = ${input.content},
            revision = revision + 1, updated_at = ${timestamp}
            WHERE bot_id = ${id} AND entry_id = ${input.id} AND revision = ${input.expectedRevision} RETURNING revision`;
              if (written.length !== 1) return yield* conflict();
            }
          }),
        )
        .pipe(Effect.mapError(storageFailure));
      yield* announce;
    }),
    removeMemory: Effect.fn("BotStore.removeMemory")(function* (id, entryId, expectedRevision) {
      const deleted = yield* sql<{ revision: number }>`DELETE FROM me_code_bot_memory
        WHERE bot_id = ${id} AND entry_id = ${entryId} AND revision = ${expectedRevision} RETURNING revision`.pipe(
        Effect.mapError(storageFailure),
      );
      if (deleted.length !== 1) return yield* conflict();
      yield* announce;
    }),
    changes: Stream.fromPubSub(changes),
    subscribeChanges: PubSub.subscribe(changes).pipe(
      Effect.map((subscription) => Stream.fromSubscription(subscription)),
    ),
  });
});

export const layer = Layer.effect(BotStore, make.pipe(Effect.mapError(storageFailure)));
