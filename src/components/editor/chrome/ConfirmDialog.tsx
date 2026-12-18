"use client";

import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent } from "@/components/ui/overlays";

/** A small yes / no dialog (discard changes, leave without saving). */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Keep editing",
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onCancel()}>
      <DialogContent
        title={title}
        className="w-[min(440px,calc(100vw-32px))]"
        footer={
          <>
            <span className="flex-1" />
            <Button onClick={onCancel} disabled={busy} autoFocus>
              {cancelLabel}
            </Button>
            <Button variant="primary" onClick={onConfirm} disabled={busy}>
              {busy ? "Working…" : confirmLabel}
            </Button>
          </>
        }
      >
        <p className="px-4 py-3 text-body text-fg-2">{description}</p>
      </DialogContent>
    </Dialog>
  );
}
