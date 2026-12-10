import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import {
  isDelegatedAppThread,
  isProviderNativeSubagentThread,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";

import { environmentCatalog } from "../connection/catalog";
import { environmentShell } from "./shell";
import { environmentThreadShells } from "./threads";

type AgentThread = Pick<
  OrchestrationV2ThreadShell,
  | "creationSource"
  | "lineage"
  | "delegatedFrom"
  | "status"
  | "activityRunStatus"
  | "pendingRuntimeRequest"
  | "blockedOnThreadWait"
  | "runningNativeSubagentCount"
>;

export function countRunningAgents(threads: ReadonlyArray<AgentThread>) {
  let agents = 0;
  let subagents = 0;
  let partial = false;
  for (const thread of threads) {
    subagents += thread.runningNativeSubagentCount ?? 0;
    partial ||= thread.runningNativeSubagentCount === undefined;
    if (isProviderNativeSubagentThread(thread)) continue;
    if (thread.blockedOnThreadWait) continue;
    if (thread.pendingRuntimeRequest && thread.pendingRuntimeRequest.blocking !== false) continue;
    const status = thread.activityRunStatus ?? thread.status;
    if (status !== "preparing" && status !== "starting" && status !== "running") continue;
    if (isDelegatedAppThread(thread)) subagents++;
    else agents++;
  }
  return { agents, subagents, partial };
}

type RunningAgentCounts = ReturnType<typeof countRunningAgents>;

export const runningAgentsAtom = Atom.make((get): RunningAgentCounts | null => {
  let agents = 0;
  let subagents = 0;
  let partial = false;
  let live = false;
  for (const id of enabledEnvironmentIds(get(environmentCatalog.catalogValueAtom))) {
    if (get(environmentShell.statusAtom(id)) !== "live") {
      partial = true;
      continue;
    }
    live = true;
    const counts = countRunningAgents(get(environmentThreadShells.environmentThreadsAtom(id)));
    agents += counts.agents;
    subagents += counts.subagents;
    partial ||= counts.partial;
  }
  if (!live) return null;
  const previous = Option.getOrNull(get.self<RunningAgentCounts | null>());
  return previous?.agents === agents &&
    previous.subagents === subagents &&
    previous.partial === partial
    ? previous
    : { agents, subagents, partial };
}).pipe(Atom.withLabel("me-code-running-agents"));
