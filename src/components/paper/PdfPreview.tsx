"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ComponentProps, type MouseEvent } from "react";
import { getPdfUrls, removePdf } from "@/app/actions/pdf";
import { Icon, type IconName } from "@/components/icons/Icon";
import { PdfCanvas, type PdfCanvasHandle } from "@/components/pdf/PdfCanvas";
import { attachSummary, checkPdfFile } from "@/components/pdf/uploadPdf";
import { Button } from "@/components/ui/Button";
import { LocalDate } from "@/components/ui/LocalDate";
import {
  Dialog,
  DialogClose,
  DialogContent,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/overlays";
import { useToast } from "@/components/ui/toast";
import type { HighlightInfo, PdfInfo } from "@/lib/data/papers";
import { viewerHref } from "@/lib/pdf/links";
import { formatFileSize } from "./fileSize";
import { UploadProgress, usePdfFileChooser, usePdfUpload } from "./pdfUpload";

/** Height of the preview pages area (design 52:1065: one page at panel width). */
const PREVIEW_HEIGHT = "h-[572px]";
/** Signed URLs last an hour; fetch fresh ones for a download after this long. */
const URL_MAX_AGE_MS = 50 * 60 * 1000;

const toolClass =
  "inline-flex size-7 shrink-0 items-center justify-center text-fg-2 enabled:hover:bg-selected enabled:hover:text-fg disabled:cursor-not-allowed disabled:opacity-40";

function ToolButton({ icon, label, ...props }: { icon: IconName; label: string } & ComponentProps<"button">) {
  return (
    <button type="button" aria-label={label} title={label} className={toolClass} {...props}>
      <Icon name={icon} size={14} />
    </button>
  );
}

/** A toolbar link that looks like ToolButton; rendered disabled (not a link) with `disabledReason`. */
function ToolLink({
  icon,
  label,
  href,
  disabledReason,
  ...props
}: { icon: IconName; label: string; href: string; disabledReason?: string } & Omit<ComponentProps<"a">, "href">) {
  if (disabledReason) {
    return (
      <span
        aria-disabled
        role="link"
        aria-label={label}
        title={disabledReason}
        className={clsx(toolClass, "cursor-not-allowed opacity-40")}
      >
        <Icon name={icon} size={14} />
      </span>
    );
  }
  return (
    <a
      href={href}
      aria-label={label}
      title={label}
      className={clsx(toolClass, "hover:bg-selected hover:text-fg")}
      {...props}
    >
      <Icon name={icon} size={14} />
    </a>
  );
}

type Urls = { key: string; url: string; downloadUrl: string; at: number };

/**
 * Read-only PDF preview for the entry page's Original paper panel (design 52:1015): page and zoom
 * controls, Open to highlight / search / download, and Replace or Remove in a small menu. Signed
 * URLs are requested only when the preview is shown. Saved highlights that have been anchored in
 * the viewer are drawn on the pages.
 */
export function PdfPreview({
  paperId,
  pdf,
  highlights,
}: {
  paperId: string;
  pdf: PdfInfo;
  highlights: HighlightInfo[];
}) {
  const toast = useToast();
  // The document's identity: a replaced PDF has a new added date.
  const docKey = `${paperId}:${pdf.addedAt ?? ""}:${pdf.filename ?? ""}:${pdf.sizeBytes ?? ""}`;
  const [urls, setUrls] = useState<Urls | null>(null);
  const [urlError, setUrlError] = useState<{ key: string; message: string } | null>(null);
  const handleRef = useRef<PdfCanvasHandle | null>(null);
  // The document the canvas last finished loading; controls work only while it's the current one.
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(pdf.pageCount ?? 0);
  const [scale, setScale] = useState<number | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const upload = usePdfUpload(paperId);

  const current = urls?.key === docKey ? urls : null;
  const failed = urlError?.key === docKey ? urlError.message : null;
  const ready = current !== null && readyKey === docKey;

  useEffect(() => {
    if (urls?.key === docKey) return;
    let cancelled = false;
    getPdfUrls(paperId).then(
      (result) => {
        if (cancelled) return;
        if (result.ok) setUrls({ key: docKey, url: result.url, downloadUrl: result.downloadUrl, at: Date.now() });
        else setUrlError({ key: docKey, message: result.error });
      },
      () => !cancelled && setUrlError({ key: docKey, message: "Couldn't open the PDF. Reload the page to try again." }),
    );
    return () => {
      cancelled = true;
    };
  }, [docKey, paperId, urls?.key]);

  const rectsByPage = useMemo(() => {
    const map = new Map<number, HighlightInfo[]>();
    for (const h of highlights) {
      if (h.rects.length === 0) continue;
      map.set(h.page, [...(map.get(h.page) ?? []), h]);
    }
    return map;
  }, [highlights]);

  const chooser = usePdfFileChooser(async (file) => {
    const invalid = checkPdfFile(file);
    if (invalid) {
      toast.error("Couldn't replace the PDF", invalid);
      return;
    }
    const result = await upload.start(file);
    if (result) {
      toast.success(
        "PDF replaced",
        attachSummary(result, "Highlights are kept and found again by their text in the new file."),
      );
    }
  });

  async function remove() {
    setRemoving(true);
    const result = await removePdf(paperId).catch(
      () =>
        ({ ok: false, error: "The connection to the server was lost. Check your connection and try again." }) as const,
    );
    setRemoving(false);
    if (!result.ok) {
      toast.error("Couldn't remove the PDF", result.error);
      return;
    }
    setConfirmRemove(false);
    toast.success("PDF removed", highlights.length ? "Your highlights are kept." : undefined);
  }

  async function download(e: MouseEvent<HTMLAnchorElement>) {
    if (current && Date.now() - current.at < URL_MAX_AGE_MS) return;
    e.preventDefault();
    const result = await getPdfUrls(paperId).catch(
      () =>
        ({ ok: false, error: "The connection to the server was lost. Check your connection and try again." }) as const,
    );
    if (!result.ok) {
      toast.error("Couldn't download the PDF", result.error);
      return;
    }
    setUrls({ key: docKey, url: result.url, downloadUrl: result.downloadUrl, at: Date.now() });
    window.location.assign(result.downloadUrl);
  }

  const textUnavailable =
    pdf.textStatus === "empty"
      ? "This PDF has no selectable text (it may be a scan), so search isn’t available"
      : pdf.textStatus === "failed"
        ? "The text of this PDF couldn’t be read, so search isn’t available"
        : undefined;
  const details = [
    pdf.pageCount ? `${pdf.pageCount} pages` : null,
    formatFileSize(pdf.sizeBytes) || null,
    pdf.source === "open_access" ? "open access" : null,
  ].filter(Boolean);

  return (
    <>
      <div className="flex items-center gap-0.5 border-b border-line bg-subtle py-[5px] pr-2 pl-1.5">
        <ToolButton
          icon="chevron-left"
          label="Previous page"
          disabled={!ready || page <= 1}
          onClick={() => handleRef.current?.goToPage(page - 1)}
        />
        <span className="min-w-[44px] text-center font-mono text-mono-sm text-fg-2 tabular-nums" aria-live="polite">
          {ready ? page : "–"} / {pageCount || "–"}
        </span>
        <ToolButton
          icon="chevron-right"
          label="Next page"
          disabled={!ready || page >= pageCount}
          onClick={() => handleRef.current?.goToPage(page + 1)}
        />
        <span className="mx-1 h-4 w-px bg-line-strong" aria-hidden />
        <ToolButton
          icon="minus"
          label="Zoom out"
          disabled={!ready || (scale ?? 1) <= 0.5}
          onClick={() => handleRef.current?.zoom(-1)}
        />
        <span className="min-w-[38px] text-center font-mono text-mono-sm text-fg-2 tabular-nums">
          {scale ? `${Math.round(scale * 100)}%` : "–"}
        </span>
        <ToolButton icon="plus" label="Zoom in" disabled={!ready} onClick={() => handleRef.current?.zoom(1)} />
        <div className="min-w-1 flex-1" />
        <Link
          href={viewerHref(paperId, { page: ready ? page : null })}
          className="flex h-7 shrink-0 items-center gap-[5px] px-1.5 text-label text-fg hover:bg-selected"
          title="Open the full PDF viewer to read, highlight and quote"
        >
          <Icon name="highlighter" size={16} />
          Open to highlight
        </Link>
        {textUnavailable ? (
          <ToolLink icon="search" label="Search the PDF" href="#" disabledReason={textUnavailable} />
        ) : (
          <Link
            href={viewerHref(paperId, { page: ready ? page : null, find: true })}
            aria-label="Search the PDF"
            title="Search the PDF"
            className={clsx(toolClass, "hover:bg-selected hover:text-fg")}
          >
            <Icon name="search" size={14} />
          </Link>
        )}
        <ToolLink
          icon="download"
          label="Download the PDF"
          href={current?.downloadUrl ?? "#"}
          disabledReason={current ? undefined : "Preparing the download…"}
          onClick={download}
        />
        <Menu>
          <MenuTrigger asChild>
            <button
              type="button"
              aria-label="More PDF actions"
              title="More"
              className={toolClass}
              disabled={upload.busy}
            >
              <Icon name="more" size={14} />
            </button>
          </MenuTrigger>
          <MenuContent align="end" className="w-[260px]">
            <div className="flex flex-col gap-px border-b border-line px-3 py-[7px]">
              <span className="truncate text-label text-fg" title={pdf.filename ?? undefined}>
                {pdf.filename ?? "PDF"}
              </span>
              <span className="text-caption text-fg-3">
                {details.join(" · ")}
                {pdf.addedAt && (
                  <>
                    {details.length ? " · added " : "Added "}
                    <LocalDate iso={pdf.addedAt} format="relative" />
                  </>
                )}
              </span>
            </div>
            <MenuItem
              icon="upload"
              title="Replace PDF…"
              description="Highlights are kept"
              onSelect={() => chooser.open()}
            />
            <MenuSeparator />
            <MenuItem icon="trash" title="Remove PDF" onSelect={() => setConfirmRemove(true)} />
          </MenuContent>
        </Menu>
        {chooser.input}
      </div>

      {upload.state.phase !== "idle" && (
        <div className="border-b border-line px-4 py-2.5">
          {upload.state.phase === "error" ? (
            <div role="alert" className="flex items-start gap-1.5 text-body-sm text-error">
              <Icon name="x" size={14} className="mt-px shrink-0" />
              <span className="min-w-0 flex-1">Couldn’t replace the PDF: {upload.state.message}</span>
              <button type="button" onClick={upload.reset} className="text-caption text-link hover:underline">
                Dismiss
              </button>
            </div>
          ) : (
            <UploadProgress state={upload.state} />
          )}
        </div>
      )}

      {textUnavailable && (
        <p className="flex items-start gap-1.5 border-b border-line bg-subtle px-4 py-2 text-caption text-fg-2">
          <Icon name="help" size={12} className="mt-px shrink-0 text-fg-3" />
          {pdf.textStatus === "empty"
            ? "This PDF has no selectable text (it is probably a scan), so highlighting and text search aren’t available."
            : "The text of this PDF couldn’t be read, so text search isn’t available."}
        </p>
      )}

      <div className={clsx("relative border-b border-line bg-canvas", PREVIEW_HEIGHT)}>
        {current ? (
          <PdfCanvas
            url={current.url}
            docKey={docKey}
            textLayer={false}
            initialScale="page-width"
            className="h-full"
            onReady={(handle) => {
              handleRef.current = handle;
              setPageCount(handle.pageCount);
              setScale(handle.viewer.currentScale);
              setPage(handle.viewer.currentPageNumber);
              setReadyKey(docKey);
            }}
            onPageChange={setPage}
            onScaleChange={setScale}
            renderOverlay={(n) =>
              rectsByPage.get(n)?.flatMap((h) =>
                h.rects.map((r, i) => (
                  <div
                    key={`${h.id}-${i}`}
                    className="ra-hl-rect"
                    style={{
                      left: `${r.x * 100}%`,
                      top: `${r.y * 100}%`,
                      width: `${r.width * 100}%`,
                      height: `${r.height * 100}%`,
                    }}
                  />
                )),
              )
            }
          />
        ) : (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-8 text-center"
            role="status"
          >
            {failed ? (
              <>
                <Icon name="file" size={32} className="text-fg-3" />
                <p className="max-w-[320px] text-body-sm text-fg-2">{failed}</p>
              </>
            ) : (
              <span className="text-body-sm text-fg-3">Loading PDF…</span>
            )}
          </div>
        )}
      </div>

      <Dialog open={confirmRemove} onOpenChange={(next) => !removing && setConfirmRemove(next)}>
        <DialogContent
          title="Remove the PDF?"
          className="w-[min(480px,calc(100vw-32px))]!"
          footer={
            <>
              <div className="flex-1" />
              <DialogClose asChild>
                <Button disabled={removing}>Cancel</Button>
              </DialogClose>
              <Button icon="trash" className="text-error!" onClick={remove} disabled={removing}>
                {removing ? "Removing…" : "Remove PDF"}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-2 px-4 py-3.5 text-body text-fg-2">
            <p>
              <span className="text-fg">{pdf.filename ?? "The PDF"}</span> is deleted from this paper, along with its
              extracted text.
            </p>
            <p>
              {highlights.length
                ? `Your ${highlights.length === 1 ? "highlight is" : `${highlights.length} highlights are`} kept as quotes with page numbers, and your notes don’t change.`
                : "Your notes don’t change."}{" "}
              You can attach a PDF again at any time.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
