import type { OrchestrationV2ThreadShell, ThreadId } from "@t3tools/contracts";

/** Only targeted subagents descend from a bot; forks and siblings stay independent. */
export function botWorkers<
  T extends {
    id: ThreadId;
    lineage: Pick<OrchestrationV2ThreadShell["lineage"], "parentThreadId" | "relationshipToParent">;
  },
>(threads: ReadonlyArray<T>, root: ThreadId): ReadonlyArray<T> {
  const descendants: T[] = [];
  const owned = new Set<ThreadId>([root]);
  for (let pass = 0; pass < 32; pass++) {
    let added = false;
    for (const thread of threads) {
      if (
        owned.has(thread.id) ||
        thread.lineage.relationshipToParent !== "subagent" ||
        thread.lineage.parentThreadId === null ||
        !owned.has(thread.lineage.parentThreadId)
      )
        continue;
      owned.add(thread.id);
      descendants.push(thread);
      added = true;
    }
    if (!added) break;
  }
  return descendants;
}
