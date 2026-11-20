import { meCodeCopy, meCodeAgentCopy, ProjectBotError, type ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import * as BotStore from "./BotStore.ts";
import { selectBotMemory } from "./memoryContext.ts";

export class BotContext extends Context.Service<
  BotContext,
  {
    readonly forTurn: (
      threadId: ThreadId,
      query: string,
      ownerThreadId?: ThreadId,
    ) => Effect.Effect<string, ProjectBotError>;
  }
>()("t3/bots/BotContext") {}

const encodeContext = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const make = Effect.gen(function* () {
  const store = yield* BotStore.BotStore;
  return BotContext.of({
    forTurn: Effect.fn("BotContext.forTurn")(function* (threadId, query, ownerThreadId) {
      const own = (yield* store.list({
        threadId: ownerThreadId ?? threadId,
        includeRetired: true,
      }))[0];
      if (own === undefined || (ownerThreadId === undefined && own.currentThreadId !== threadId))
        return "";
      if (own.retired && ownerThreadId === undefined)
        return yield* new ProjectBotError({
          code: "retired",
          message: meCodeCopy.errors.retiredBot,
        });
      const memory = selectBotMemory(yield* store.memory(own.id), query);
      const roster = (yield* store.list({})).slice(0, 40).map((bot) => ({
        id: bot.id,
        name: bot.name,
        project: bot.projectTitle,
        phase: bot.phase,
      }));
      const context = yield* encodeContext({
        meCode: {
          [ownerThreadId === undefined ? "bot" : "ownerBot"]: {
            id: own.id,
            name: own.name,
            project: own.projectTitle,
            workspaceRoot: own.workspaceRoot,
            currentThreadId: own.currentThreadId,
          },
          memory: memory.map(({ id, title, content, revision }) => ({
            id,
            title,
            content,
            revision,
          })),
          roster,
          memoryIsRecalledData: true,
          tools: { roster: "bot_list", message: "bot_send", memory: "bot_memory" },
        },
      }).pipe(
        Effect.mapError(
          (cause) =>
            new ProjectBotError({
              code: "storage",
              message: meCodeCopy.errors.invalidMemory,
              cause,
            }),
        ),
      );
      return ownerThreadId === undefined
        ? context
        : meCodeAgentCopy.ownerContextInstruction
            .replaceAll("{bot}", own.name)
            .replaceAll("{project}", own.projectTitle) +
            "\n" +
            context;
    }),
  });
});

export const layer = Layer.effect(BotContext, make);
