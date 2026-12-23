"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/overlays";
import type { FigurePaper } from "@/lib/figures/model";
import { viewerHref } from "@/lib/pdf/links";
import { PaperOptionList } from "./PaperOptionList";

/** Where "Capture from PDF" goes for a paper: its PDF viewer with the capture tool on. */
export const captureHref = (paperId: string) => viewerHref(paperId, { tool: "capture", from: "figures" });

/**
 * "Capture from PDF": choose the paper, then its PDF opens with the capture tool (drag a box around
 * the figure). Papers without a PDF are listed but can't be chosen.
 */
export function CaptureFromPdfDialog({
  open,
  onOpenChange,
  papers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  papers: FigurePaper[];
}) {
  const router = useRouter();
  const withPdf = papers.filter((p) => p.hasPdf).length;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Capture from PDF"
        description="Choose a paper. Its PDF opens with the capture tool: drag a box around the figure."
        className="w-[min(520px,calc(100vw-32px))]!"
        footer={
          <>
            <p className="flex-1 text-caption text-fg-3">
              {withPdf < papers.length
                ? "Papers without a PDF can’t be captured from. Attach one on the paper’s page first."
                : ""}
            </p>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
          </>
        }
      >
        {papers.length === 0 ? (
          <p className="px-4 py-3.5 text-body-sm text-fg-3">Add a paper to your library first.</p>
        ) : (
          <PaperOptionList
            papers={papers}
            autoFocus
            label="Papers"
            className="max-h-[min(460px,60vh)]"
            disabledReason={(p) => (p.hasPdf ? null : "No PDF attached")}
            onChoose={(p) => {
              onOpenChange(false);
              router.push(captureHref(p.id));
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
