import { WS_METHODS } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createBotEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  const roster = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "me-code:bots:roster",
    tag: WS_METHODS.botsSubscribe,
    idleTtlMs: 5000,
  });
  const detail = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "me-code:bots:detail",
    tag: WS_METHODS.botsDetailSubscribe,
    idleTtlMs: 5000,
  });
  return {
    roster,
    detail,
    command: createEnvironmentRpcCommand(runtime, {
      label: "me-code:bots:command",
      tag: WS_METHODS.botsCommand,
    }),
  };
}
