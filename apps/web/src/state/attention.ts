import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { isProviderNativeSubagentThread, RuntimeRequestId } from "@t3tools/contracts";
import type {
  OrchestrationV2PendingRuntimeRequestSummary,
  ProjectId,
  ScopedThreadRef,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import { environmentCatalog } from "../connection/catalog";
import { previewStateAtom, previewThreadRefsAtom } from "../previewStateStore";
import { environmentShell } from "./shell";
import { environmentThreadShells } from "./threads";

export interface AttentionRequest {
  readonly ref: ScopedThreadRef;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly id: RuntimeRequestId;
  readonly kind: "approval" | "question" | "review" | "browser";
  readonly browserTabId?: string;
  readonly ask: string | null;
  readonly createdAt: number;
}

export function attentionRequestKind(
  request: Pick<OrchestrationV2PendingRuntimeRequestSummary, "kind" | "question">,
): AttentionRequest["kind"] | null {
  if (request.kind === "user_input") return request.question?.review ? "review" : "question";
  if (request.kind === "auth_refresh" || request.kind === "dynamic_tool_call") return null;
  return "approval";
}

export const attentionRequestsAtom = Atom.make((get): ReadonlyArray<AttentionRequest> => {
  const previous = Option.getOrUndefined(get.self<ReadonlyArray<AttentionRequest>>());
  const previousByKey = new Map(
    previous?.map((entry) => [JSON.stringify([threadKey(entry.ref), entry.id]), entry]),
  );
  const hidden = get(environmentThreadShells.hiddenThreadKeysAtom);
  const requests: AttentionRequest[] = [];
  const previewRefs = get(previewThreadRefsAtom);
  for (const environmentId of enabledEnvironmentIds(get(environmentCatalog.catalogValueAtom))) {
    if (get(environmentShell.statusAtom(environmentId)) !== "live") continue;
    for (const thread of get(environmentThreadShells.environmentThreadsAtom(environmentId))) {
      if (thread.archivedAt !== null || isProviderNativeSubagentThread(thread)) continue;
      const ref = { environmentId, threadId: thread.id };
      if (hidden.has(threadKey(ref))) continue;
      const previewKey = scopedThreadKey(ref);
      if (previewRefs.has(previewKey)) {
        for (const session of Object.values(get(previewStateAtom(previewKey)).sessions)) {
          const handoff = session.handoff;
          if (!handoff) continue;
          const id = RuntimeRequestId.make(`preview-handoff:${handoff.id}`);
          const existing = previousByKey.get(JSON.stringify([threadKey(ref), id]));
          requests.push(
            existing?.title === thread.title && existing.projectId === thread.projectId
              ? existing
              : {
                  ref,
                  projectId: thread.projectId,
                  title: thread.title,
                  id,
                  kind: "browser",
                  browserTabId: session.tabId,
                  ask: handoff.reason,
                  createdAt: Date.parse(handoff.createdAt),
                },
          );
        }
      }
      const request = thread.pendingRuntimeRequest;
      if (!request) continue;
      const kind = attentionRequestKind(request);
      if (kind === null) continue;
      const ask = request.question?.text ?? null;
      const existing = previousByKey.get(JSON.stringify([threadKey(ref), request.id]));
      requests.push(
        existing?.id === request.id &&
          existing.kind === kind &&
          existing.ask === ask &&
          existing.title === thread.title &&
          existing.projectId === thread.projectId
          ? existing
          : {
              ref,
              projectId: thread.projectId,
              title: thread.title,
              id: request.id,
              kind,
              ask,
              createdAt: DateTime.toEpochMillis(request.createdAt),
            },
      );
    }
  }
  requests.sort((left, right) => left.createdAt - right.createdAt);
  return previous?.length === requests.length &&
    requests.every((request, index) => request === previous[index])
    ? previous
    : requests;
}).pipe(Atom.withLabel("me-code-attention-requests"));

export const attentionOpenAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("me-code-attention-open"),
);

export const attentionAvailabilityAtom = Atom.make((get) => {
  const catalog = get(environmentCatalog.catalogValueAtom);
  const ids = [...enabledEnvironmentIds(catalog)];
  if (!catalog.isReady) return "loading";
  return ids.every((id) => get(environmentShell.statusAtom(id)) === "live") ? "live" : "partial";
}).pipe(Atom.withLabel("me-code-attention-availability"));

export const attentionTargetAtom = Atom.make<{
  readonly ref: ScopedThreadRef;
  readonly id: RuntimeRequestId;
} | null>(null).pipe(Atom.keepAlive, Atom.withLabel("me-code-attention-target"));

export function prioritizeAttentionRequest<T extends { readonly requestId: RuntimeRequestId }>(
  requests: T[],
  requestedId: RuntimeRequestId | null,
): T[] {
  if (requestedId === null) return requests;
  const index = requests.findIndex((request) => request.requestId === requestedId);
  if (index <= 0) return requests;
  return [requests[index]!, ...requests.slice(0, index), ...requests.slice(index + 1)];
}
