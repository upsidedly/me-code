import { useRef, useState } from "react";
import { IconColorSwatches, LucideIconChoices } from "../IconPickerFields";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { SidebarThreadIcon, type ThreadIcon } from "./SidebarThreadIcon";
import type { ProjectIconColor } from "@t3tools/contracts";

export default function ThreadIconPickerDialog({
  current,
  title,
  onClose,
  onApply,
}: {
  readonly current: ThreadIcon | undefined;
  readonly title: string;
  readonly onClose: () => void;
  readonly onApply: (icon: ThreadIcon | null) => void;
}) {
  const [name, setName] = useState(current?.name ?? null);
  const [color, setColor] = useState<ProjectIconColor>(current?.color ?? "gray");
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const icon = name === null ? null : { name, color };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup
        className="w-full sm:w-[32rem]"
        initialFocus={(openType) => (openType === "touch" ? true : (searchRef.current ?? true))}
        motion="fade"
      >
        <DialogHeader>
          <DialogTitle>Thread icon</DialogTitle>
          <DialogDescription>
            <span className="flex min-w-0 items-center gap-2">
              {icon && <SidebarThreadIcon icon={icon} />}
              <span className="min-w-0 truncate">{title}</span>
            </span>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="flex min-h-0 flex-col">
          <IconColorSwatches color={color} onColorChange={setColor} />
          <LucideIconChoices
            color={color}
            name={name}
            onNameChange={setName}
            query={query}
            onQueryChange={setQuery}
            searchRef={searchRef}
          />
        </DialogPanel>
        <DialogFooter>
          {current && (
            <Button variant="ghost" className="sm:me-auto" onClick={() => onApply(null)}>
              Remove icon
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={icon === null}
            onClick={() => {
              if (icon) onApply(icon);
            }}
          >
            Save icon
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
