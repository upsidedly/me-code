import { useEnvironmentScope } from "../../state/session";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import type { ProjectBotSummary } from "@t3tools/contracts";
import { meCodeAgentCopy as copy, meCodeExtraCopy } from "@t3tools/contracts";
import { BotAvatar } from "../BotAvatar";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useThreadShell } from "../../state/entities";
import { useUiStateStore } from "../../uiStateStore";
import {
  hasUnseenCompletion,
  resolveSidebarRowStatus,
  resolveSidebarTopStatus,
  resolveThreadLastVisitedAt,
} from "../Sidebar.logic";
import { TopStatusIcon } from "./SidebarStatusIcon";
import { useState } from "react";
import { Collapsible, CollapsiblePanel } from "../ui/collapsible";
import { cn } from "~/lib/utils";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useThreadHasUnsentDraft } from "../../composerDraftStore";
import { SidebarDraftIndicator } from "./SidebarThreadRow";
import {
  SidebarPriorityBadge,
  sidebarPriorityLabel,
  type SidebarPriority,
} from "./SidebarPriority";

export function SidebarBotHeader({
  group,
  bot,
  rowId,
  navigationParent,
  collapsed,
  active,
  priority,
  onOpen,
  onToggle,
  onNewAgent,
  onContextMenu,
}: {
  group: SidebarProjectSnapshot;
  bot: ProjectBotSummary;
  rowId: string;
  navigationParent?: string | undefined;
  collapsed: boolean;
  active: boolean;
  priority?: SidebarPriority | undefined;
  onOpen: () => void;
  onToggle: () => void;
  onNewAgent: () => void;
  onContextMenu: (position: { x: number; y: number }) => void;
}) {
  const canOperate = useEnvironmentScope(group.environmentId, AuthOrchestrationOperateScope);
  const threadRef = scopeThreadRef(group.environmentId, bot.currentThreadId);
  const thread = useThreadShell(threadRef);
  const hasUnsentDraft = useThreadHasUnsentDraft(threadRef) && !active;
  const localLastVisitedAt = useUiStateStore(
    (state) => state.threadLastVisitedAtById[`${group.environmentId}:${bot.currentThreadId}`],
  );
  const shownThread =
    thread === null
      ? null
      : {
          ...thread,
          lastVisitedAt: resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt),
        };
  const topStatus =
    shownThread === null || bot.retired
      ? null
      : resolveSidebarTopStatus(
          resolveSidebarRowStatus(shownThread),
          hasUnseenCompletion(shownThread),
          false,
          thread?.goal?.status === "active",
        );
  const status = {
    ready: meCodeExtraCopy.statusReady,
    working: meCodeExtraCopy.statusWorking,
    waiting: meCodeExtraCopy.statusWaiting,
    failed: meCodeExtraCopy.statusFailed,
    retired: meCodeExtraCopy.statusRetired,
    unavailable: meCodeExtraCopy.statusUnavailable,
  }[bot.phase];
  const [retainedStatus, setRetainedStatus] = useState(topStatus);
  if (topStatus !== null && topStatus.label !== retainedStatus?.label) setRetainedStatus(topStatus);
  const shownStatus = topStatus ?? retainedStatus;
  return (
    <li
      data-testid="sidebar-bot"
      data-bot-id={bot.id}
      className="group/bot relative mt-1 list-none first:mt-0"
    >
      <button
        type="button"
        data-sidebar-row={rowId}
        data-sidebar-parent={navigationParent}
        aria-label={[
          bot.name,
          topStatus?.label ?? status,
          priority && sidebarPriorityLabel(priority),
          hasUnsentDraft && "Unsent draft",
        ]
          .filter(Boolean)
          .join(", ")}
        aria-current={active ? "page" : undefined}
        aria-expanded={!collapsed}
        onClick={onOpen}
        onContextMenu={(event) => {
          event.preventDefault();
          onContextMenu({ x: event.clientX, y: event.clientY });
        }}
        className={cn(
          "flex h-10 w-full items-center gap-2.5 rounded-(--control-radius) pr-16 pl-(--sidebar-row-content-inset) text-left outline-none transition-[height] duration-200 starting:h-10 motion-reduce:transition-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          active && "bg-sidebar-row-active",
          topStatus && "h-12",
        )}
      >
        <span className="relative grid size-8 shrink-0 place-items-center">
          <BotAvatar
            bot={bot}
            animated={!bot.retired && bot.phase !== "unavailable"}
            className="size-8 object-contain"
          />
          <span className="absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-sm bg-sidebar ring-2 ring-sidebar">
            <ProjectFavicon project={group} className="size-3" />
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col justify-center">
          <span className="flex min-w-0 items-center gap-1.5">
            {priority && <SidebarPriorityBadge priority={priority} />}
            <span
              className={cn(
                "min-w-0 truncate text-sm font-medium",
                bot.retired && "text-sidebar-muted-foreground",
              )}
            >
              {bot.name}
            </span>
            {hasUnsentDraft && (
              <SidebarDraftIndicator testId={`sidebar-draft-indicator-${bot.currentThreadId}`} />
            )}
          </span>
          <Collapsible open={topStatus !== null} render={<span className="block" />}>
            <CollapsiblePanel render={<span className="block" />}>
              {shownStatus ? (
                <span
                  aria-hidden={topStatus === null || undefined}
                  className={cn(
                    "flex shrink-0 items-center gap-1 text-xs font-medium transition-opacity duration-200 [[data-starting-style]_&]:opacity-0 [[data-ending-style]_&]:opacity-0 motion-reduce:transition-none",
                    shownStatus.className,
                  )}
                >
                  <TopStatusIcon icon={shownStatus.icon} className="size-3" />
                  {shownStatus.label}
                </span>
              ) : null}
            </CollapsiblePanel>
          </Collapsible>
        </span>
      </button>
      <div className="absolute inset-y-0 right-0 flex items-center gap-0.5 pr-0.5">
        <span className="opacity-0 focus-within:opacity-100 group-hover/bot:opacity-100 pointer-coarse:opacity-100">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  data-sidebar-action-for={rowId}
                  aria-label={copy.newAgentFor.replace("{bot}", bot.name)}
                  disabled={!canOperate || bot.retired || bot.phase === "unavailable"}
                  onClick={onNewAgent}
                />
              }
            >
              <span aria-hidden className="text-lg leading-none">
                +
              </span>
            </TooltipTrigger>
            <TooltipPopup>{copy.newAgent}</TooltipPopup>
          </Tooltip>
        </span>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          data-sidebar-action-for={rowId}
          data-sidebar-toggle-for={rowId}
          aria-label={`${collapsed ? copy.expandBot : copy.collapseBot}: ${bot.name}`}
          aria-expanded={!collapsed}
          onClick={onToggle}
        >
          <svg
            aria-hidden
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className={cn("size-3 shrink-0", collapsed && "-rotate-90")}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </Button>
      </div>
    </li>
  );
}
