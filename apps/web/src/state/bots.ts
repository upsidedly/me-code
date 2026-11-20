import { createBotEnvironmentAtoms } from "@t3tools/client-runtime/state/bots";
import {
  CommandId,
  meCodeCopy,
  type EnvironmentId,
  type ProjectBot,
  type ProjectBotSummary,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { foldSearchQuery, rankSearchItems, scoreSearchTerms } from "@t3tools/shared/paletteSearch";
import {
  threadContextRecord,
  toComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import { toastManager } from "../components/ui/toast";
import { connectionAtomRuntime } from "../connection/runtime";
import { randomUUID } from "../lib/utils";
import { useEnvironment } from "./environments";
import { useEnvironmentQuery } from "./query";
import { useAtomCommand } from "./use-atom-command";

export const botEnvironment = createBotEnvironmentAtoms(connectionAtomRuntime);

export function useProjectBotHead(ref: ScopedThreadRef | null) {
  return useProjectBots(ref?.environmentId ?? null).data?.bots.find(
    (bot) => bot.currentThreadId === ref?.threadId,
  );
}

export function useSetBotPinned() {
  const command = useAtomCommand(botEnvironment.command, { reportFailure: false });
  return async (environmentId: EnvironmentId, bot: ProjectBot, pinned: boolean) => {
    const result = await command({
      environmentId,
      input: {
        type: "update",
        commandId: CommandId.make(`me-code:pin:${randomUUID()}`),
        botId: bot.id,
        expectedRevision: bot.revision,
        pinned,
      },
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result))
      toastManager.add({ type: "error", title: meCodeCopy.bots.activityFailed });
  };
}
export function useBotThreadTitle(
  ref: ScopedThreadRef | null,
  thread: EnvironmentThreadShell | null,
) {
  const roster = useProjectBots(ref?.environmentId ?? null);
  const bot = roster.data?.bots.find(
    (bot) =>
      bot.currentThreadId === ref?.threadId ||
      (thread !== null &&
        bot.projectId === thread.projectId &&
        thread.lineage.parentThreadId === null),
  );
  const detail = useEnvironmentQuery(
    bot && ref && bot.currentThreadId !== ref.threadId
      ? botEnvironment.detail({ environmentId: ref.environmentId, input: { target: bot.id } })
      : null,
  );
  return bot &&
    (bot.currentThreadId === ref?.threadId ||
      detail.data?.sessions.some((session) => session.threadId === ref?.threadId))
    ? bot.name
    : thread?.title;
}
export function useProjectBotsSupported(environmentId: EnvironmentId | null) {
  return useEnvironment(environmentId)?.serverConfig?.environment.capabilities.projectBots === true;
}
export function useProjectBots(environmentId: EnvironmentId | null) {
  const supported = useProjectBotsSupported(environmentId);
  return useEnvironmentQuery(
    supported && environmentId !== null
      ? botEnvironment.roster({ environmentId, input: { includeRetired: true } })
      : null,
  );
}

export function searchProjectBots(bots: readonly ProjectBotSummary[], query: string) {
  const normalizedQuery = foldSearchQuery(query);
  if (normalizedQuery.length === 0) return [];
  return rankSearchItems(bots, (bot, options) =>
    scoreSearchTerms(normalizedQuery, [bot.name, bot.projectTitle], options),
  ).map(({ item }) => item);
}

const BOT_THREAD_CONTEXT_PREFIX = "bot_thread_";

export function botThreadContextRecord(ref: ScopedThreadRef, name: string) {
  return {
    ...threadContextRecord(ref, `@${name}`),
    contextId: toComposerContextId(
      `${BOT_THREAD_CONTEXT_PREFIX}${ref.environmentId}:${ref.threadId}`,
    ),
  };
}

export function isBotThreadContextId(id: string | undefined) {
  return id?.startsWith(BOT_THREAD_CONTEXT_PREFIX) === true;
}
