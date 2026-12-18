"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { restoreNoteVersion, type SaveNotesResult } from "@/app/actions/notes";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/overlays";
import { useToast } from "@/components/ui/toast";
import { formatDateTime } from "@/lib/format";

/** "Restore this version" with a confirm step; on success, back to the entry page with a toast. */
export function RestoreVersionButton({
  paperId,
  versionId,
  createdAt,
  expectedRevision,
  disabledReason,
}: {
  paperId: string;
  versionId: string;
  createdAt: string;
  /** The notes revision this page was loaded with (a newer save elsewhere is a conflict). */
  expectedRevision: number;
  /** Shown as a tooltip when restoring makes no sense (e.g. the version is the current notes). */
  disabledReason?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const when = formatDateTime(createdAt);

  const restore = () =>
    startTransition(async () => {
      let result: SaveNotesResult;
      try {
        result = await restoreNoteVersion({ paperId, versionId, expectedRevision });
      } catch {
        result = { ok: false, error: "Check your connection and try again." };
      }
      if (result.ok) {
        // Next keeps this page alive (hidden) after navigating away; it must not reopen on return.
        setOpen(false);
        toast.success("Version restored", `Your notes are back to the version from ${when}.`, {
          label: "History",
          href: `/papers/${paperId}/history`,
        });
        router.push(`/papers/${paperId}`);
        return;
      }
      setOpen(false);
      if (result.conflict) {
        toast.error(
          "Your notes changed since this page opened",
          "They were saved in another tab or device. The list is up to date now; try again.",
        );
        router.refresh();
      } else {
        toast.error("Couldn't restore this version", result.error);
      }
    });

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="primary" icon="undo" disabled={Boolean(disabledReason)} title={disabledReason}>
          Restore this version
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Restore this version?"
        className="w-[min(480px,calc(100vw-32px))]!"
        footer={
          <>
            <div className="flex-1" />
            <DialogClose asChild>
              <Button disabled={pending}>Cancel</Button>
            </DialogClose>
            <Button variant="primary" icon="undo" onClick={restore} disabled={pending}>
              {pending ? "Restoring…" : "Restore version"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2 px-4 py-3.5 text-body text-fg-2">
          <p>
            Your notes will be replaced with the version saved on <span className="text-fg">{when}</span>.
          </p>
          <p>
            Nothing is lost: your current notes are kept in History as “Before restore”, so you can switch back at any
            time.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
