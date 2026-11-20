import { ArrowUpIcon, BotIcon } from "lucide-react";
import { useId, useState } from "react";
import { create } from "zustand";
import {
  CommandId,
  meCodeAgentCopy as copy,
  type EnvironmentId,
  type ProjectBotSummary,
} from "@t3tools/contracts";
import { useAtomCommand } from "../state/use-atom-command";
import { randomUUID } from "../lib/utils";
import { botEnvironment } from "../state/bots";
import { useNavigate } from "@tanstack/react-router";
import { buildThreadRouteParams } from "../threadRoutes";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ComposerSurface } from "./chat/ComposerSurface";
import { Dialog, DialogPopup, DialogHeader, DialogTitle, DialogPanel } from "./ui/dialog";
import { Spinner } from "./ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

type Request = { environmentId: EnvironmentId; bot: ProjectBotSummary };
const useRequest = create<{ request: Request | null }>(() => ({ request: null }));
export const openNewBotAgent = (request: Request) => useRequest.setState({ request });
const close = () => useRequest.setState({ request: null });

export function NewBotAgentDialogHost() {
  const request = useRequest((state) => state.request);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup motion="fade" showCloseButton={!busy}>
        {request && (
          <AgentForm
            key={`${request.environmentId}:${request.bot.id}`}
            request={request}
            busy={busy}
            setBusy={setBusy}
          />
        )}
      </DialogPopup>
    </Dialog>
  );
}
function AgentForm({
  request,
  busy,
  setBusy,
}: {
  request: Request;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const [task, setTask] = useState("");
  const [submission, setSubmission] = useState<{ id: CommandId; task: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const command = useAtomCommand(botEnvironment.command, { reportFailure: false });
  const navigate = useNavigate();
  const submit = async () => {
    if (busy) return;
    if (!task.trim()) {
      setError(copy.agentTaskRequired);
      return;
    }
    const next =
      submission?.task === task.trim()
        ? submission
        : { id: CommandId.make(`me-code:agent:${randomUUID()}`), task: task.trim() };
    setSubmission(next);
    setBusy(true);
    setError(null);
    try {
      const result = await command({
        environmentId: request.environmentId,
        input: {
          type: "agent.start",
          commandId: next.id,
          botId: request.bot.id,
          expectedThreadId: request.bot.currentThreadId,
          task: task.trim(),
        },
      });
      if (result._tag === "Failure") {
        setError(copy.agentStartFailed);
        return;
      }
      if (result.value.threadId === null) {
        setError(copy.agentStartFailed);
        return;
      }
      close();
      await navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(
          scopeThreadRef(request.environmentId, result.value.threadId),
        ),
      });
    } catch {
      setError(copy.agentStartFailed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <DialogHeader className="me-5">
        <DialogTitle>
          <span className="flex items-start gap-2">
            <BotIcon aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0">
              {copy.agentDialogTitle.replace("{bot}", request.bot.name)}
            </span>
          </span>
        </DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <ComposerSurface.Shell>
            <ComposerSurface.Host className="flex flex-col p-2 has-[textarea:focus-visible]:ring-1 has-[textarea:focus-visible]:ring-inset has-[textarea:focus-visible]:ring-ring/40">
              <textarea
                autoFocus
                aria-label={copy.taskLabel}
                aria-describedby={error ? errorId : undefined}
                value={task}
                disabled={busy}
                rows={2}
                maxLength={120000}
                placeholder={copy.taskPlaceholder}
                className="field-sizing-content min-h-[3lh] max-h-[min(12lh,40dvh)] w-full resize-none px-2 py-1.5 text-base outline-none placeholder:text-muted-foreground sm:text-sm"
                onChange={(event) => setTask(event.target.value)}
              />
              <div className="flex justify-end pt-1">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="submit"
                        aria-label={busy ? copy.startingAgent : copy.startAgent}
                        disabled={busy || !task.trim()}
                        className="flex size-11 items-center justify-center rounded-full bg-message-action text-message-action-foreground transition-colors enabled:cursor-pointer enabled:hover:bg-message-action-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:bg-foreground/12 disabled:text-muted-foreground motion-reduce:transition-none sm:size-8"
                      />
                    }
                  >
                    {busy ? (
                      <Spinner size="sm" aria-hidden="true" />
                    ) : (
                      <ArrowUpIcon aria-hidden="true" className="size-4" />
                    )}
                  </TooltipTrigger>
                  <TooltipPopup>{busy ? copy.startingAgent : copy.startAgent}</TooltipPopup>
                </Tooltip>
              </div>
            </ComposerSurface.Host>
          </ComposerSurface.Shell>
          {error && (
            <p id={errorId} role="alert" className="mt-2 text-sm text-destructive">
              {error}
            </p>
          )}
        </form>
      </DialogPanel>
    </>
  );
}
