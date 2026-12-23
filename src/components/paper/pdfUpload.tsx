"use client";

import clsx from "clsx";
import { useCallback, useRef, useState, type ReactNode } from "react";
import type { PdfAttached } from "@/app/actions/pdf";
import { Icon } from "@/components/icons/Icon";
import { Button } from "@/components/ui/Button";
import { PDF_ACCEPT, uploadPdf } from "@/components/pdf/uploadPdf";

/** Shared pieces for attaching a PDF: the upload state hook, its progress line and the drop zone. */

export type PdfUploadState =
  | { phase: "idle" }
  | { phase: "uploading"; fraction: number; filename: string }
  /** Uploaded; the server checks the file and extracts its text. */
  | { phase: "processing"; filename: string }
  | { phase: "error"; message: string };

/** Upload a PDF to a paper (replacing any previous one), tracking progress for the UI. */
export function usePdfUpload(paperId: string) {
  const [state, setState] = useState<PdfUploadState>({ phase: "idle" });
  const busy = state.phase === "uploading" || state.phase === "processing";

  const start = useCallback(
    async (file: File): Promise<PdfAttached | null> => {
      setState({ phase: "uploading", fraction: 0, filename: file.name });
      const result = await uploadPdf(paperId, file, (p) =>
        setState(
          p.phase === "uploading"
            ? { phase: "uploading", fraction: p.fraction, filename: file.name }
            : { phase: "processing", filename: file.name },
        ),
      );
      if (!result.ok) {
        setState({ phase: "error", message: result.error });
        return null;
      }
      setState({ phase: "idle" });
      return { pageCount: result.pageCount, textStatus: result.textStatus };
    },
    [paperId],
  );

  const reset = useCallback(() => setState({ phase: "idle" }), []);
  return { state, busy, start, reset };
}

/** Thin progress bar: determinate while uploading, pulsing while the server reads the file. */
export function ProgressBar({ fraction, className }: { fraction: number | null; className?: string }) {
  return (
    <div
      className={clsx("h-[3px] w-full overflow-hidden bg-line", className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}
    >
      <div
        className={clsx("h-full bg-teal transition-[width] duration-200", fraction === null && "w-full animate-pulse")}
        style={fraction === null ? undefined : { width: `${Math.round(fraction * 100)}%` }}
      />
    </div>
  );
}

/** "Uploading paper.pdf… 45%" / "Reading the PDF…" with a bar. Nothing when idle or failed. */
export function UploadProgress({ state, className }: { state: PdfUploadState; className?: string }) {
  if (state.phase !== "uploading" && state.phase !== "processing") return null;
  return (
    <div className={clsx("flex flex-col gap-1.5", className)} role="status" aria-live="polite">
      <p className="flex items-center gap-1.5 text-body-sm text-fg-2">
        <Icon name={state.phase === "uploading" ? "upload" : "file"} size={14} className="shrink-0 text-fg-3" />
        {state.phase === "uploading" ? (
          <>
            <span className="min-w-0 truncate">Uploading {state.filename}…</span>
            <span className="font-mono text-mono-sm text-fg-3">{Math.round(state.fraction * 100)}%</span>
          </>
        ) : (
          <span>Reading the PDF…</span>
        )}
      </p>
      <ProgressBar fraction={state.phase === "uploading" ? state.fraction : null} />
    </div>
  );
}

/**
 * Choose a PDF or drag one in. Validation is left to the caller (checkPdfFile), which also shows
 * any error.
 */
export function PdfDropZone({
  onFile,
  disabled,
  title = "Drop a PDF here",
  caption = "PDF up to 50 MB",
  className,
  children,
}: {
  onFile: (file: File) => void;
  disabled?: boolean;
  title?: string;
  caption?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <div
      onDragOver={(e) => {
        if (disabled || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (disabled) return;
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file) onFile(file);
      }}
      className={clsx(
        "flex flex-col items-center justify-center gap-2 border border-dashed px-4 py-5 text-center",
        over ? "border-neutral-strong bg-selected" : "border-line-strong bg-surface",
        disabled && "opacity-60",
        className,
      )}
    >
      <Icon name="upload" size={16} className="text-fg-3" />
      <div className="flex flex-col gap-0.5">
        <p className="text-title">{title}</p>
        {caption && <p className="text-caption text-fg-3">{caption}</p>}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={PDF_ACCEPT}
        hidden
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
      <Button icon="file" onClick={() => inputRef.current?.click()} disabled={disabled}>
        Choose PDF…
      </Button>
      {children}
    </div>
  );
}

/** Hidden file input + `open()` for choosing a PDF from a menu item. */
export function usePdfFileChooser(onFile: (file: File) => void) {
  const inputRef = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={inputRef}
      type="file"
      accept={PDF_ACCEPT}
      hidden
      tabIndex={-1}
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) onFile(file);
      }}
    />
  );
  return { input, open: () => inputRef.current?.click() };
}
