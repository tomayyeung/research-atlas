"use client";

import { useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { attachOpenAccess, attachSummary, checkPdfFile } from "@/components/pdf/uploadPdf";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/toast";
import { PdfDropZone, ProgressBar, UploadProgress, usePdfUpload } from "./pdfUpload";

type OpenAccessState =
  { phase: "idle" } | { phase: "working" } | { phase: "error"; message: string; url: string | null };

/**
 * The Original paper panel's PDF tab when the paper has no PDF: choose or drop a file, or fetch
 * an open-access copy (arXiv / Unpaywall) when the paper has a DOI or arXiv ID.
 */
export function PdfAttach({ paperId, canFindOpenAccess }: { paperId: string; canFindOpenAccess: boolean }) {
  const toast = useToast();
  const upload = usePdfUpload(paperId);
  const [fileError, setFileError] = useState<string | null>(null);
  const [openAccess, setOpenAccess] = useState<OpenAccessState>({ phase: "idle" });
  const busy = upload.busy || openAccess.phase === "working";

  async function attachFile(file: File) {
    setFileError(null);
    setOpenAccess({ phase: "idle" });
    const invalid = checkPdfFile(file);
    if (invalid) {
      setFileError(invalid);
      return;
    }
    const result = await upload.start(file);
    if (result) {
      toast.success("PDF attached", attachSummary(result, "Use Open to highlight to read it full-size."));
    }
  }

  async function findOpenAccess() {
    setFileError(null);
    upload.reset();
    setOpenAccess({ phase: "working" });
    const result = await attachOpenAccess(paperId);
    if (!result.ok) {
      setOpenAccess({ phase: "error", message: result.error, url: result.url ?? null });
      return;
    }
    setOpenAccess({ phase: "idle" });
    toast.success("Open-access PDF attached", attachSummary(result, `From ${result.host} (${result.source}).`));
  }

  const error = fileError ?? (upload.state.phase === "error" ? upload.state.message : null);

  return (
    <div className="flex flex-col gap-3 border-b border-line bg-canvas px-4 py-4">
      <PdfDropZone
        onFile={attachFile}
        disabled={busy}
        title="No PDF attached"
        caption="Drop the paper’s PDF here, or choose it. Up to 50 MB."
        className="min-h-[200px]"
      />
      <UploadProgress state={upload.state} />
      {error && (
        <p role="alert" className="flex items-start gap-1.5 text-body-sm text-error">
          <Icon name="x" size={14} className="mt-px shrink-0" />
          {error}
        </p>
      )}

      {canFindOpenAccess && (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <div className="flex items-center gap-2.5">
            <Button icon="download" onClick={findOpenAccess} disabled={busy}>
              {openAccess.phase === "working" ? "Finding…" : "Find open-access PDF"}
            </Button>
            <p className="text-caption text-fg-3">
              Looks the paper up on arXiv and Unpaywall and attaches a free copy.
            </p>
          </div>
          {openAccess.phase === "working" && (
            <div className="flex flex-col gap-1.5" role="status" aria-live="polite">
              <p className="text-body-sm text-fg-2">Looking for an open-access PDF and downloading it…</p>
              <ProgressBar fraction={null} />
            </div>
          )}
          {openAccess.phase === "error" && (
            <div role="alert" className="flex flex-col gap-1 text-body-sm">
              <p className="flex items-start gap-1.5 text-fg-2">
                <Icon name="x" size={14} className="mt-px shrink-0 text-error" />
                {openAccess.message}
              </p>
              {openAccess.url && (
                <p className="pl-5 text-caption text-fg-3">
                  <a
                    href={openAccess.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-body-sm text-link hover:underline"
                  >
                    Open the article
                    <Icon name="external" size={12} />
                  </a>{" "}
                  to download the PDF yourself, then drop it above.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
