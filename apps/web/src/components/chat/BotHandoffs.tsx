import { Link } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ProjectBotHandoff, ProjectId, ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { ArrowRightLeftIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { botEnvironment, useProjectBots } from "../../state/bots";
import { useEnvironmentQuery } from "../../state/query";
import { buildThreadRouteParams } from "../../threadRoutes";
import { BotAvatar } from "../BotAvatar";
import { Button } from "../ui/button";
import { TimelineSystemDivider } from "./TimelineSystemDivider";

const DismissedHandoffIds = Schema.Array(Schema.String);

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
  const [dismissedIds, setDismissedIds] = useLocalStorage(
    `t3code:bot-handoff-dismissals:${JSON.stringify([environmentId, threadId])}`,
    [],
    DismissedHandoffIds,
  );
  const [expanded, setExpanded] = useState(false);
  const handoffs = detail.data?.handoffs?.filter(
    (handoff) =>
      handoff.sourceThreadId === threadId &&
      (handoff.status !== "completed" || !dismissedIds.includes(handoff.targetMessageId)),
  );
  if (!handoffs?.length) return null;
  const completedIds = handoffs
    .filter((handoff) => handoff.status === "completed")
    .map((handoff) => handoff.targetMessageId);

  return (
    <div className="rounded-xl bg-background">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <TimelineSystemDivider
            label="Handoffs"
            detail={String(handoffs.length)}
            icon={ArrowRightLeftIcon}
            showDetailSeparator={false}
            actionLabel={`Handoffs ${handoffs.length}`}
            actionExpanded={expanded}
            onAction={() => setExpanded((open) => !open)}
          />
        </div>
        {completedIds.length > 0 ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Dismiss completed handoffs"
            title="Dismiss completed handoffs"
            onClick={() => {
              setDismissedIds((ids) => [...new Set([...ids, ...completedIds])]);
              if (completedIds.length === handoffs.length) setExpanded(false);
            }}
          >
            <XIcon />
          </Button>
        ) : null}
      </div>
      {expanded ? (
        <ul className="max-h-60 space-y-2 overflow-y-auto px-3 pb-2 text-sm">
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
      ) : null}
    </div>
  );
}
