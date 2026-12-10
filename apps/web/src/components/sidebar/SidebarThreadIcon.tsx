import { ProjectIconColor } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { lazy, Suspense } from "react";
import { cn } from "~/lib/utils";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { projectIconColorClassName } from "../../projectIconColors";

const ThreadIconSchema = Schema.Struct({
  name: Schema.String.check(Schema.isMaxLength(64), Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  color: ProjectIconColor,
});
export type ThreadIcon = typeof ThreadIconSchema.Type;
const ThreadIconsSchema = Schema.Record(Schema.String, ThreadIconSchema);
const emptyThreadIcons: typeof ThreadIconsSchema.Type = {};

const LucideThreadIcon = lazy(() =>
  import("../../lib/lucideIconByName").then(({ lucideIconByName }) => ({
    default: function LucideThreadIcon({ name }: { name: string }) {
      const Icon = lucideIconByName(name);
      return Icon ? <Icon className="size-full" /> : null;
    },
  })),
);

export function useSidebarThreadIcons() {
  const [threadIcons, setThreadIcons] = useLocalStorage(
    "me-code:sidebar-thread-icons:v1",
    emptyThreadIcons,
    ThreadIconsSchema,
  );
  const setThreadIcon = (key: string, icon: ThreadIcon | null) =>
    setThreadIcons((current) => {
      const next = { ...current };
      if (icon === null) delete next[key];
      else next[key] = icon;
      return next;
    });
  return { threadIcons, setThreadIcon };
}

export function SidebarThreadIcon({ icon }: { readonly icon: ThreadIcon }) {
  return (
    <span
      aria-hidden
      data-thread-icon={icon.name}
      className={cn("inline-flex size-4 shrink-0", projectIconColorClassName(icon.color))}
    >
      <Suspense fallback={null}>
        <LucideThreadIcon name={icon.name} />
      </Suspense>
    </span>
  );
}
