import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useBlocker, type ShouldBlockFn } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import {
  composerDraftHasUserContent,
  DraftId,
  flushComposerDraftStorage,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { useStableCallback } from "../../hooks/useStableCallback";
import { discardComposerDraft } from "../../lib/discardComposerDraft";
import { isAppModalPage } from "../sidebar/mainAppLocation";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";

interface PendingNavigation {
  draftId: DraftId;
  resolve: (block: boolean) => void;
}

function flushDraftChanges() {
  try {
    flushComposerDraftStorage();
  } catch (error) {
    toastManager.add({ type: "error", title: String(error) });
  }
}

export function DraftNavigationGuard() {
  const pending = useRef<PendingNavigation | null>(null);
  const [confirmation, setConfirmation] = useState<PendingNavigation | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const shouldBlock = useStableCallback(({ current, next }: Parameters<ShouldBlockFn>[0]) => {
    if (pending.current) return true;
    if (current.pathname === next.pathname || isAppModalPage(next.pathname)) return false;
    if ("environmentId" in current.params && "threadId" in current.params) {
      flushDraftChanges();
      return false;
    }
    if (!("draftId" in current.params)) return false;
    const draftId = DraftId.make(current.params.draftId);
    const store = useComposerDraftStore.getState();
    const session = store.getDraftSession(draftId);
    if (
      !session ||
      session.promotedTo ||
      !composerDraftHasUserContent(store.getComposerDraft(draftId))
    ) {
      return false;
    }
    return new Promise<boolean>((resolve) => {
      const request = { draftId, resolve };
      pending.current = request;
      setConfirmation(request);
    });
  });
  useBlocker({ shouldBlockFn: shouldBlock, enableBeforeUnload: false });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Cancel any suspended history transition if the layout unmounts.
  useEffect(
    () => () => {
      pending.current?.resolve(true);
      pending.current = null;
    },
    [],
  );

  const finish = (block: boolean) => {
    const request = pending.current;
    if (!request) return;
    pending.current = null;
    setConfirmation(null);
    setSaveError(null);
    request.resolve(block);
  };

  return (
    <AlertDialog open={confirmation !== null} onOpenChange={(open) => !open && finish(true)}>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>Save as Draft?</AlertDialogTitle>
          {saveError && <AlertDialogDescription role="alert">{saveError}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" />}>Cancel</AlertDialogClose>
          <Button
            variant="destructive-outline"
            onClick={() => {
              if (!confirmation) return;
              const session = useComposerDraftStore
                .getState()
                .getDraftSession(confirmation.draftId);
              // Keep the empty session until navigation commits, so its route cannot redirect home.
              if (session && !session.promotedTo) {
                discardComposerDraft(scopeThreadRef(session.environmentId, session.threadId));
                flushDraftChanges();
              }
              finish(false);
            }}
          >
            Discard draft
          </Button>
          <Button
            onClick={() => {
              try {
                flushComposerDraftStorage();
                finish(false);
              } catch (error) {
                setSaveError(error instanceof Error ? error.message : String(error));
              }
            }}
          >
            Save as Draft
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
