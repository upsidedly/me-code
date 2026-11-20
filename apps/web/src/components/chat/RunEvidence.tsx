import { ChevronRightIcon, ClipboardCheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { RunId } from "@t3tools/contracts";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";

const surfaces = {
  dev: "Dev",
  installed: "Installed",
  preview: "Preview",
  production: "Production",
} as const;

export function parseRunEvidence(source: string) {
  const newline = source.indexOf("\n");
  if (newline < 0) return null;
  const surface = source.slice(0, newline).trim().toLowerCase();
  const markdown = source.slice(newline + 1).trim();
  if (!Object.hasOwn(surfaces, surface) || markdown.length === 0) return null;
  return { surface: surfaces[surface as keyof typeof surfaces], markdown };
}

export function RunEvidence({
  runId,
  surface,
  children,
}: {
  readonly runId: RunId;
  readonly surface: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="my-2 rounded-lg border border-border/60 bg-muted/30">
      <Collapsible defaultOpen data-run-evidence={runId}>
        <CollapsibleTrigger className="group flex min-h-9 w-full items-center gap-2 rounded-lg px-3 text-start text-xs font-medium outline-none hover:bg-accent/55 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <ClipboardCheckIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
          <span className="flex-1">Evidence</span>
          <span className="text-muted-foreground">{surface}</span>
          <ChevronRightIcon
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-panel-open:rotate-90 motion-reduce:transition-none"
          />
        </CollapsibleTrigger>
        <CollapsiblePanel animate={false}>
          <div className="px-3 pb-2">{children}</div>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
}
