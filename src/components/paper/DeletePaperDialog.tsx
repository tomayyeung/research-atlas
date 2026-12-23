"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deletePaper } from "@/app/actions/papers";
import { clearDraft } from "@/components/editor/chrome/localDraft";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/overlays";
import { useToast } from "@/components/ui/toast";
import { libraryHrefWithout } from "@/lib/library-return";
import { clearPaperQueues } from "@/lib/pending-insert";

/** What deleting a paper takes with it, as the confirmation lists it. */
export type DeletablePaper = {
  id: string;
  title: string;
  hasNotes: boolean;
  highlights: number;
  figures: number;
  hasCover: boolean;
  hasPdf: boolean;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Deleted “Title”", shortened for a toast. */
function deletedTitle(title: string) {
  return `Deleted “${title.length > 80 ? `${title.slice(0, 79).trimEnd()}…` : title}”`;
}

/**
 * Delete a paper, after saying what goes with it. Cancel has the focus, so Enter never deletes.
 * Afterwards this paper's drafts and queues on this device are forgotten; by default the Library
 * opens (with its remembered filters), or `onDeleted` decides (the Library itself refreshes).
 */
export function DeletePaperDialog({
  open,
  onOpenChange,
  paper,
  onDeleted,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paper: DeletablePaper;
  onDeleted?: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [deleting, startDeleting] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  function remove() {
    setError(null);
    startDeleting(async () => {
      const result = await deletePaper(paper.id).catch(
        () =>
          ({
            ok: false,
            error: "The connection to the server was lost. Check your connection and try again.",
          }) as const,
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // Best-effort: the unsaved notes draft, queued quotes and figures, and the editor's cursor.
      clearDraft(paper.id);
      clearPaperQueues(paper.id);
      toast.success(deletedTitle(result.title));
      if (onDeleted) {
        onOpenChange(false);
        onDeleted();
      } else {
        router.replace(libraryHrefWithout(paper.id));
        // Pages kept for Back/Forward (this entry, the Library that listed it) would still show the
        // paper. Refreshing once the Library is open drops them. Not refresh() in deletePaper:
        // that re-renders this page first, as "not found", before the Library opens.
        router.refresh();
      }
    });
  }

  const items = [
    paper.hasNotes && "Your notes and their version history",
    paper.highlights > 0 && plural(paper.highlights, "highlight"),
    paper.figures > 0 && `${plural(paper.figures, "figure")}${paper.hasCover ? ", including the cover image" : ""}`,
    paper.hasPdf && "The attached PDF",
  ].filter((item): item is string => Boolean(item));

  return (
    <Dialog open={open} onOpenChange={(next) => !deleting && onOpenChange(next)}>
      <DialogContent
        title="Delete this paper?"
        className="w-[min(480px,calc(100vw-32px))]!"
        onCloseAutoFocus={onCloseAutoFocus}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          cancelRef.current?.focus();
        }}
        footer={
          <>
            <div className="flex-1" />
            <DialogClose asChild>
              <Button ref={cancelRef} disabled={deleting}>
                Cancel
              </Button>
            </DialogClose>
            <Button icon="trash" className="text-error!" onClick={remove} disabled={deleting}>
              {deleting ? "Deleting…" : "Delete paper"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2 px-4 py-3.5 text-body text-fg-2">
          {error && (
            <p role="alert" className="text-body-sm text-error">
              {error}
            </p>
          )}
          <p>
            <span className="text-fg">“{paper.title}”</span> is removed from your library
            {items.length ? ", with everything that belongs to it:" : ". It has no notes, highlights, figures or PDF."}
          </p>
          {items.length > 0 && (
            <ul className="flex list-disc flex-col gap-0.5 pl-5" aria-label="Also deleted">
              {items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
          <p>Its tags stay in your tag list for other papers. This can’t be undone.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
