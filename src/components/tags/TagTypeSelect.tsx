"use client";

import { useRef } from "react";
import { MenuItem } from "@/components/ui/overlays";
import { SelectMenu } from "@/components/ui/SelectMenu";
import { TagSwatch } from "@/components/ui/Tag";
import type { TagType } from "@/lib/domain";

/**
 * Tag type dropdown (app-styled, not a native select): the user's types with their colors, then
 * "New tag type…" and "Manage tag types…". Follow-ups run once the menu has closed (Radix returns
 * focus to the trigger from a timeout, which would otherwise win): choosing a type hands focus to
 * the name box so its suggestions open; the actions open the new-type form or the dialog.
 */
export function TagTypeSelect({
  types,
  value,
  onValueChange,
  onChosen,
  onNewType,
  onManage,
  disabled,
  triggerRef,
}: {
  types: TagType[];
  value: string;
  onValueChange: (id: string) => void;
  /** After a type is chosen and the menu has closed (focus the name box here). */
  onChosen: () => void;
  onNewType: () => void;
  onManage: () => void;
  disabled?: boolean;
  triggerRef?: React.Ref<HTMLButtonElement>;
}) {
  const pending = useRef<"chosen" | "new" | "manage" | null>(null);

  return (
    <SelectMenu
      label="Tag type"
      header="Tag type"
      value={value}
      placeholder="No types yet"
      disabled={disabled}
      triggerRef={triggerRef}
      className="w-[136px]! shrink-0"
      contentClassName="w-[240px]"
      options={types.map((t) => ({ value: t.id, label: t.name, marker: <TagSwatch color={t.color} /> }))}
      onValueChange={(id) => {
        pending.current = "chosen";
        onValueChange(id);
      }}
      onCloseAutoFocus={(e) => {
        const action = pending.current;
        if (!action) return;
        pending.current = null;
        e.preventDefault();
        if (action === "chosen") onChosen();
        else if (action === "new") onNewType();
        else onManage();
      }}
      footer={
        <>
          <MenuItem icon="plus" title="New tag type…" onSelect={() => (pending.current = "new")} />
          <MenuItem icon="settings" title="Manage tag types…" onSelect={() => (pending.current = "manage")} />
        </>
      }
    />
  );
}
