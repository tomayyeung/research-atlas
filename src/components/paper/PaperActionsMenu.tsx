"use client";

import { useRef, useState, type ReactNode } from "react";
import { IconButton } from "@/components/ui/Button";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/overlays";
import { DeletePaperDialog, type DeletablePaper } from "./DeletePaperDialog";
import { EditDetailsDialog, type EditablePaper } from "./EditDetailsDialog";

/**
 * "…" menu with Edit details… and Delete paper… (entry page header, Library panel), after any
 * `leadingItems`. `onDeleted` as for DeletePaperDialog (default: open the Library).
 */
export function PaperActionsMenu({
  paper,
  deletable,
  leadingItems,
  size = 28,
  onDeleted,
}: {
  paper: EditablePaper;
  deletable: DeletablePaper;
  leadingItems?: ReactNode;
  size?: 26 | 28;
  onDeleted?: () => void;
}) {
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  // Each opening starts afresh (the paper as saved, no earlier error), so this menu can stay
  // mounted when the Library panel moves to another paper, and take the focus back after a delete.
  const [session, setSession] = useState(0);
  const close = (open: boolean) => !open && setDialog(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  /** Set while a menu row opens a dialog: the closing menu mustn't take the focus back. */
  const opening = useRef(false);
  const open = (which: "edit" | "delete") => {
    opening.current = true;
    setSession((n) => n + 1);
    setDialog(which);
  };
  // When a dialog closes, focus returns to this menu's button (if it's still there).
  const returnFocus = (e: Event) => {
    e.preventDefault();
    triggerRef.current?.focus();
  };

  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <IconButton ref={triggerRef} icon="more" label="More actions" size={size} />
        </MenuTrigger>
        <MenuContent
          align="end"
          className="w-[240px]"
          onCloseAutoFocus={(e) => {
            if (opening.current) e.preventDefault();
            opening.current = false;
          }}
        >
          {leadingItems}
          <MenuItem
            icon="edit"
            title="Edit details…"
            description="Title, authors, journal, identifiers"
            onSelect={() => open("edit")}
          />
          <MenuSeparator />
          <MenuItem icon="trash" title="Delete paper…" onSelect={() => open("delete")} />
        </MenuContent>
      </Menu>
      <EditDetailsDialog
        key={`edit-${session}`}
        open={dialog === "edit"}
        onOpenChange={close}
        paper={paper}
        onCloseAutoFocus={returnFocus}
      />
      <DeletePaperDialog
        key={`delete-${session}`}
        open={dialog === "delete"}
        onOpenChange={close}
        paper={deletable}
        onDeleted={onDeleted}
        onCloseAutoFocus={returnFocus}
      />
    </>
  );
}
