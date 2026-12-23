"use client";

import clsx from "clsx";
import { useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import {
  Menu,
  MenuContent,
  MenuHeader,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/overlays";
import { selectTriggerClass } from "@/components/ui/SelectMenu";
import type { FigureType } from "@/lib/figures/model";
import { ManageFigureTypesDialog } from "./ManageFigureTypesDialog";
import { NewFigureTypeForm } from "./NewFigureTypeForm";

/**
 * Figure type dropdown (app-styled single choice): "No type", the user's own types, then
 * "New type…" (a name box under the picker; the new type is selected) and "Manage types…".
 * Follow-ups run once the menu has closed, so Radix's focus return doesn't steal focus from them.
 */
export function FigureTypePicker({
  id,
  types,
  value,
  onChange,
  onTypesChange,
  disabled,
  className,
}: {
  id?: string;
  types: FigureType[];
  value: string | null;
  onChange: (typeId: string | null) => void;
  /** The fresh list after a type is created, renamed, reordered or deleted here. */
  onTypesChange: (types: FigureType[]) => void;
  disabled?: boolean;
  className?: string;
}) {
  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState(false);
  const pending = useRef<"new" | "manage" | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selected = value ? types.find((t) => t.id === value) : undefined;

  return (
    <Popover open={creating} onOpenChange={setCreating}>
      <Menu>
        <PopoverAnchor asChild>
          <MenuTrigger
            ref={triggerRef}
            id={id}
            disabled={disabled}
            aria-label={`Figure type: ${selected?.name ?? "No type"}`}
            className={clsx(selectTriggerClass, className)}
          >
            <span className={clsx("min-w-0 flex-1 truncate", !selected && "text-fg-3")}>
              {selected?.name ?? "No type"}
            </span>
            <Icon name="chevron-down" size={12} className="shrink-0 text-fg-2" />
          </MenuTrigger>
        </PopoverAnchor>
        <MenuContent
          className="w-[220px] min-w-(--radix-dropdown-menu-trigger-width)!"
          onCloseAutoFocus={(e) => {
            const action = pending.current;
            if (!action) return;
            pending.current = null;
            e.preventDefault();
            if (action === "new") setCreating(true);
            else setManaging(true);
          }}
        >
          <MenuHeader>Figure type</MenuHeader>
          <div className="max-h-[min(280px,50vh)] overflow-y-auto py-1">
            <MenuRadioGroup value={value ?? ""} onValueChange={(next) => onChange(next || null)}>
              <MenuRadioItem value="" title={<span className="text-fg-2">No type</span>} />
              {types.map((t) => (
                <MenuRadioItem key={t.id} value={t.id} title={t.name} />
              ))}
            </MenuRadioGroup>
          </div>
          <MenuSeparator />
          <div className="py-1">
            <MenuItem icon="plus" title="New type…" onSelect={() => (pending.current = "new")} />
            <MenuItem icon="settings" title="Manage types…" onSelect={() => (pending.current = "manage")} />
          </div>
        </MenuContent>
      </Menu>
      <PopoverContent
        className="w-[260px] p-3"
        aria-label="New figure type"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          triggerRef.current?.focus();
        }}
      >
        <p className="mb-1.5 text-label text-fg-2">New figure type</p>
        <NewFigureTypeForm
          types={types}
          autoFocus
          onCancel={() => setCreating(false)}
          onCreated={(newId, next) => {
            onTypesChange(next);
            onChange(newId);
            setCreating(false);
          }}
        />
      </PopoverContent>
      <ManageFigureTypesDialog
        open={managing}
        onOpenChange={setManaging}
        types={types}
        onTypesChange={(next) => {
          onTypesChange(next);
          if (value && !next.some((t) => t.id === value)) onChange(null);
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          triggerRef.current?.focus();
        }}
      />
    </Popover>
  );
}
