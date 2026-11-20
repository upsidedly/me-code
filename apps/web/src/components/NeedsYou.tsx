import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import {
  ArrowRightIcon,
  CheckIcon,
  ClipboardCheckIcon,
  MessageCircleQuestionIcon,
  ShieldQuestionIcon,
} from "lucide-react";
import {
  attentionAvailabilityAtom,
  attentionOpenAtom,
  attentionRequestsAtom,
  attentionTargetAtom,
  type AttentionRequest,
} from "../state/attention";
import { useProject } from "../state/entities";
import { useRightPanelStore } from "../rightPanelStore";
import { buildThreadRouteParams } from "../threadRoutes";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "./ui/dialog";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty";

export const NEEDS_YOU_LABEL = "Needs you";

function RequestRow({ request, onOpen }: { request: AttentionRequest; onOpen: () => void }) {
  const project = useProject({
    environmentId: request.ref.environmentId,
    projectId: request.projectId,
  });
  const approval = request.kind === "approval";
  const Icon = approval
    ? ShieldQuestionIcon
    : request.kind === "review"
      ? ClipboardCheckIcon
      : MessageCircleQuestionIcon;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex min-h-14 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-start hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      <Icon
        aria-hidden="true"
        className={approval ? "size-4 shrink-0 text-warning" : "size-4 shrink-0 text-info"}
      />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-medium text-sm wrap-anywhere">{request.title}</span>
        <span className="mt-0.5 block truncate text-muted-foreground text-xs">
          {approval
            ? "Approval needed"
            : request.kind === "review"
              ? "Review requested"
              : request.kind === "browser"
                ? "Browser takeover"
                : "Question"}
          {project && project.title !== request.title ? ` · ${project.title}` : ""}
        </span>
        {request.ask ? (
          <span className="mt-1 line-clamp-2 text-foreground/85 text-sm wrap-anywhere">
            {request.ask}
          </span>
        ) : null}
      </span>
      <ArrowRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  );
}

export function NeedsYouDialogHost() {
  const [open, setOpen] = useAtom(attentionOpenAtom);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogPopup motion="fade">
        {open ? <NeedsYouContents onClose={() => setOpen(false)} /> : null}
      </DialogPopup>
    </Dialog>
  );
}

function NeedsYouContents({ onClose }: { onClose: () => void }) {
  const requests = useAtomValue(attentionRequestsAtom);
  const availability = useAtomValue(attentionAvailabilityAtom);
  const setTarget = useAtomSet(attentionTargetAtom);
  const navigate = useNavigate();
  return (
    <>
      <DialogHeader>
        <DialogTitle>{NEEDS_YOU_LABEL}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
        {requests.length === 0 ? (
          <Empty size="compact">
            <EmptyMedia>
              <CheckIcon className="size-5 text-muted-foreground" />
            </EmptyMedia>
            <EmptyHeader>
              <EmptyTitle>
                {availability === "loading"
                  ? "Loading requests…"
                  : availability === "partial"
                    ? "No requests from connected environments"
                    : "Nothing needs your attention"}
              </EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul aria-label={NEEDS_YOU_LABEL} className="space-y-0.5">
            {requests.map((request) => (
              <li key={JSON.stringify([threadKey(request.ref), request.id])}>
                <RequestRow
                  request={request}
                  onOpen={() => {
                    if (request.browserTabId !== undefined) {
                      setTarget(null);
                      useRightPanelStore.getState().openBrowser(request.ref, request.browserTabId);
                    } else {
                      setTarget({ ref: request.ref, id: request.id });
                    }
                    void navigate({
                      to: "/$environmentId/$threadId",
                      params: buildThreadRouteParams(request.ref),
                    });
                    onClose();
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      </DialogPanel>
    </>
  );
}
