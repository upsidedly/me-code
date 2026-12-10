import { useMessages } from "gt-react";
import type { ProjectIconColor } from "@t3tools/contracts";
import type { Ref } from "react";
import { cn } from "~/lib/utils";
import { lucideIconByName } from "../lib/lucideIconByName";
import {
  filterProjectIconNames,
  PROJECT_ICON_COLORS,
  projectIconColorClassName,
} from "../projectIconOptions";
import { Input } from "./ui/input";
import { ScrollArea } from "./ui/scroll-area";

export function IconColorSwatches({
  color,
  onColorChange,
}: {
  readonly color: ProjectIconColor;
  readonly onColorChange: (color: ProjectIconColor) => void;
}) {
  const m = useMessages();
  return (
    <div>
      <div className="mb-2 text-xs font-medium text-muted-foreground">Color</div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Icon color">
        {PROJECT_ICON_COLORS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-label={m(option.label)}
            aria-pressed={color === option.value}
            className={cn(
              "flex size-6 items-center justify-center rounded-full border border-transparent outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              color === option.value && "border-foreground/64",
            )}
            onClick={() => onColorChange(option.value)}
          >
            <span className={cn("size-4 rounded-full", option.swatchClassName)} />
          </button>
        ))}
      </div>
    </div>
  );
}

export function LucideIconChoices({
  name,
  color,
  onNameChange,
  query,
  onQueryChange,
  searchRef,
}: {
  readonly name: string | null;
  readonly color: ProjectIconColor;
  readonly onNameChange: (name: string) => void;
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  readonly searchRef?: Ref<HTMLInputElement> | undefined;
}) {
  const icons = filterProjectIconNames(query);
  const selectedColorClassName = projectIconColorClassName(color);
  return (
    <>
      <Input
        ref={searchRef}
        type="search"
        value={query}
        aria-label="Search Lucide icons"
        placeholder="Search all Lucide icons"
        onChange={(event) => onQueryChange(event.currentTarget.value)}
      />
      <ScrollArea scrollFade className="max-h-64">
        <div className="grid grid-cols-8 gap-1 p-0.5 sm:grid-cols-10">
          {icons.map((iconName) => {
            const Icon = lucideIconByName(iconName);
            if (!Icon) return null;
            const label = iconName
              .split("-")
              .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
              .join(" ");
            return (
              <button
                key={iconName}
                type="button"
                aria-label={label}
                aria-pressed={name === iconName}
                className={cn(
                  "flex aspect-square items-center justify-center rounded-md border border-transparent outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  name === iconName && "border-border bg-accent",
                  selectedColorClassName,
                )}
                onClick={() => onNameChange(iconName)}
              >
                <Icon className="size-5" aria-hidden />
              </button>
            );
          })}
        </div>
      </ScrollArea>
      {icons.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No icons found.</p>
      ) : null}
    </>
  );
}
