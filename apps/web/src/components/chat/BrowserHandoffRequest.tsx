import type { ScopedThreadRef } from "@t3tools/contracts";
import { useThreadPreviewState } from "../../previewStateStore";
import { useRightPanelStore } from "../../rightPanelStore";
import { Button } from "../ui/button";

export function BrowserHandoffRequest({ threadRef }: { threadRef: ScopedThreadRef }) {
  const { sessions } = useThreadPreviewState(threadRef);
  const requests = Object.values(sessions).flatMap(({ tabId, handoff }) =>
    handoff ? [{ tabId, ...handoff }] : [],
  );
  if (requests.length === 0) return null;

  return (
    <div className="mb-1 max-h-40 space-y-1 overflow-y-auto">
      {requests.map((request) => (
        <section
          key={request.id}
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-border bg-background px-3 py-2"
        >
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-medium">Browser takeover</h3>
            <p className="break-words text-xs text-muted-foreground">{request.reason}</p>
          </div>
          <Button
            size="xs"
            variant="outline"
            onClick={() => useRightPanelStore.getState().openBrowser(threadRef, request.tabId)}
          >
            Open browser
          </Button>
        </section>
      ))}
    </div>
  );
}
