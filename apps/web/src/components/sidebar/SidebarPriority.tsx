import type { ContextMenuItem } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { cn } from "~/lib/utils";
import { useLocalStorage } from "../../hooks/useLocalStorage";

const levels = ["P1", "P2", "P3", "P4"] as const;
const prioritySchema = Schema.Literals(levels);
export type SidebarPriority = typeof prioritySchema.Type;
type SidebarPriorityMenuId = "priority" | "priority:clear" | `priority:${SidebarPriority}`;
const prioritiesSchema = Schema.Record(Schema.String, prioritySchema);
const emptyPriorities: typeof prioritiesSchema.Type = {};

const priorityColors: Record<SidebarPriority, string> = {
  P1: "bg-red-500/10 text-red-700 dark:text-red-300",
  P2: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  P3: "bg-sky-500/10 text-sky-800 dark:text-sky-300",
  P4: "bg-sidebar-row-hover text-secondary-label",
};

export function useSidebarPriorities() {
  const [priorities, setPriorities] = useLocalStorage(
    "me-code:sidebar-priorities:v1",
    emptyPriorities,
    prioritiesSchema,
  );
  const setPriority = (key: string, priority: SidebarPriority | null) =>
    setPriorities((current) => {
      const next = { ...current };
      if (priority === null) delete next[key];
      else next[key] = priority;
      return next;
    });
  return { priorities, setPriority };
}

export function sidebarPriorityMenu(
  priority: SidebarPriority | undefined,
): ContextMenuItem<SidebarPriorityMenuId> {
  return {
    id: "priority",
    label: "Priority",
    children: [
      ...levels.map<ContextMenuItem<SidebarPriorityMenuId>>((level) => ({
        id: `priority:${level}`,
        label: level,
        checked: priority === level,
      })),
      {
        id: "priority:clear",
        label: "Clear priority",
        separatorBefore: true,
        disabled: priority === undefined,
      },
    ],
  };
}

export function sidebarPriorityFromAction(
  action: string | null,
): SidebarPriority | null | undefined {
  if (action === "priority:clear") return null;
  const level = action?.startsWith("priority:") ? action.slice("priority:".length) : undefined;
  return Schema.is(prioritySchema)(level) ? level : undefined;
}

export function isSidebarPriorityMenuId(action: string): action is SidebarPriorityMenuId {
  return action === "priority" || sidebarPriorityFromAction(action) !== undefined;
}

export function sidebarPriorityLabel(priority: SidebarPriority) {
  return `Priority ${priority.slice(1)}`;
}

export function SidebarPriorityBadge({ priority }: { priority: SidebarPriority }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex h-4 min-w-5 shrink-0 select-none items-center justify-center rounded-sm px-1 align-middle text-2xs leading-none font-medium tabular-nums",
        priorityColors[priority],
      )}
    >
      {priority}
    </span>
  );
}
