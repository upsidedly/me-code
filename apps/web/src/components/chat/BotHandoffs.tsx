import { Link } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ProjectBotHandoff, ProjectId, ScopedThreadRef } from "@t3tools/contracts";
import { botEnvironment, useProjectBots } from "../../state/bots";
import { useEnvironmentQuery } from "../../state/query";
import { buildThreadRouteParams } from "../../threadRoutes";
import { BotAvatar } from "../BotAvatar";

const HANDOFF_STATUS: Record<NonNullable<ProjectBotHandoff["status"]>, string> = {
  preparing: "Preparing",
  queued: "Queued",
  starting: "Starting",
  running: "Working",
  waiting: "Awaiting input",
  completed: "Completed",
  interrupted: "Interrupted",
  failed: "Failed",
  cancelled: "Cancelled",
  rolled_back: "Rolled back",
};

export function BotHandoffs({
  threadRef,
  projectId,
}: {
  threadRef: ScopedThreadRef;
  projectId: ProjectId;
}) {
  const { environmentId, threadId } = threadRef;
  const bots = useProjectBots(environmentId).data?.bots ?? [];
  const bot = bots.find((candidate) => candidate.projectId === projectId);
  const detail = useEnvironmentQuery(
    bot
      ? botEnvironment.detail({ environmentId, input: { target: bot.id, includeHandoffs: true } })
      : null,
  );
  const handoffs = detail.data?.handoffs?.filter((handoff) => handoff.sourceThreadId === threadId);
  if (!handoffs?.length) return null;

  return (
    <details className="mb-1 rounded-xl border border-border bg-background px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium">
        Handoffs <span className="text-muted-foreground">{handoffs.length}</span>
      </summary>
      <ul className="mt-2 max-h-60 space-y-2 overflow-y-auto">
        {handoffs.map((handoff) => {
          const target = bots.find((candidate) => candidate.id === handoff.targetBotId);
          return (
            <li key={handoff.targetMessageId} className="border-t border-border pt-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {target ? <BotAvatar bot={target} className="size-4" /> : null}
                <Link
                  to="/$environmentId/$threadId"
                  params={buildThreadRouteParams(
                    scopeThreadRef(environmentId, handoff.targetThreadId),
                  )}
                  className="font-medium hover:underline"
                >
                  {handoff.targetName}
                </Link>
                <span className="text-xs text-muted-foreground">
                  {handoff.status === null ? "Unavailable" : HANDOFF_STATUS[handoff.status]}
                </span>
              </div>
              <p className="my-1 whitespace-pre-wrap break-words text-xs">{handoff.task}</p>
              <Link
                to="/$environmentId/$threadId"
                params={buildThreadRouteParams(
                  scopeThreadRef(environmentId, handoff.sourceThreadId),
                )}
                className="text-xs text-muted-foreground hover:underline"
              >
                Source context
              </Link>
              {handoff.result ? (
                <details className="mt-1 text-xs">
                  <summary className="cursor-pointer">Result</summary>
                  <p className="whitespace-pre-wrap break-words pt-1">{handoff.result}</p>
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
