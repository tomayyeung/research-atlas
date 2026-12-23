"use client";

import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toolClass } from "@/components/editor/chrome/ToolButton";
import { Icon, type IconName } from "@/components/icons/Icon";
import { Button, buttonClass } from "@/components/ui/Button";
import type { FindUpdate } from "@/components/pdf/PdfCanvas";

export type ViewerTool = "select" | "highlight" | "highlight-note" | "capture";

const chromeIconButton =
  "inline-flex size-7 shrink-0 items-center justify-center text-chrome-fg outline-none hover:bg-chrome-2 focus-visible:outline-2 focus-visible:outline-sel-line disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

/** Page number field: shows the current page, accepts a typed page on Enter/blur. */
function PageInput({ page, pageCount, onGo }: { page: number; pageCount: number; onGo: (page: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft);
    if (Number.isInteger(n) && n >= 1 && n <= pageCount) onGo(n);
    setDraft(null);
  };
  return (
    <input
      aria-label={`Page (1 to ${pageCount})`}
      inputMode="numeric"
      value={draft ?? String(page)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 5))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          commit();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
      className="h-[20px] border border-chrome-line bg-chrome px-1.5 text-center font-mono text-mono-sm text-chrome-fg outline-none focus:border-chrome-muted"
      style={{ width: `${Math.max(2, String(pageCount).length) + 2}ch` }}
    />
  );
}

/** Dark viewer bar (design 73:2654): Back, title, page navigation, zoom, Download, Done. */
export function ViewerBar({
  title,
  backLabel,
  page,
  pageCount,
  scale,
  downloadUrl,
  onDownload,
  onBack,
  onDone,
  onPage,
  onZoom,
  onFit,
}: {
  title: string;
  backLabel: string;
  page: number;
  pageCount: number | null;
  scale: number | null;
  downloadUrl: string | null;
  /** Called on Download; may preventDefault and navigate to a fresh URL instead. */
  onDownload?: (event: { preventDefault(): void }) => void;
  onBack: () => void;
  onDone: () => void;
  onPage: (page: number) => void;
  onZoom: (direction: 1 | -1) => void;
  onFit: () => void;
}) {
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-3 overflow-hidden bg-chrome pr-4 pl-3">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex shrink-0 items-center gap-1.5 py-[5px] pr-2 pl-1.5 text-label text-chrome-fg hover:bg-chrome-2"
      >
        <Icon name="arrow-left" size={14} />
        {backLabel}
      </button>
      <span aria-hidden className="h-[22px] w-px shrink-0 bg-chrome-line" />
      <div className="flex min-w-0 shrink-[1000] flex-col">
        <p className="text-overline text-chrome-muted uppercase">Original paper · PDF</p>
        <h1 className="truncate text-title text-chrome-fg" title={title}>
          {title}
        </h1>
      </div>
      <div className="min-w-4 flex-1" />
      {pageCount !== null && (
        <nav aria-label="Pages" className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            className={chromeIconButton}
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          >
            <Icon name="chevron-left" size={14} />
          </button>
          <PageInput page={page} pageCount={pageCount} onGo={onPage} />
          <span className="px-1 font-mono text-mono-sm text-chrome-muted">of {pageCount}</span>
          <button
            type="button"
            className={chromeIconButton}
            aria-label="Next page"
            disabled={page >= pageCount}
            onClick={() => onPage(page + 1)}
          >
            <Icon name="chevron-right" size={14} />
          </button>
        </nav>
      )}
      {scale !== null && (
        <div role="group" aria-label="Zoom" className="flex shrink-0 items-center gap-0.5">
          <button type="button" className={chromeIconButton} aria-label="Zoom out" onClick={() => onZoom(-1)}>
            <Icon name="minus" size={14} />
          </button>
          <button
            type="button"
            onClick={onFit}
            title="Fit to width"
            aria-label={`Zoom ${Math.round(scale * 100)}%. Fit to width`}
            className="min-w-[44px] px-1 py-1 text-center font-mono text-mono-sm text-chrome-fg hover:bg-chrome-2"
          >
            {Math.round(scale * 100)}%
          </button>
          <button type="button" className={chromeIconButton} aria-label="Zoom in" onClick={() => onZoom(1)}>
            <Icon name="plus" size={14} />
          </button>
        </div>
      )}
      <div className="flex shrink-0 items-center gap-3">
        {downloadUrl && (
          <a href={downloadUrl} download onClick={onDownload} className={buttonClass("secondary")}>
            <Icon name="download" size={14} />
            Download
          </a>
        )}
        <Button variant="primary" icon="check" onClick={onDone}>
          Done
        </Button>
      </div>
    </header>
  );
}

function Tool({
  icon,
  glyph,
  label,
  active,
  disabled,
  title,
  shortcut,
  onClick,
}: {
  icon?: IconName;
  glyph?: ReactNode;
  label: string;
  active?: boolean;
  disabled?: boolean;
  title?: string;
  /** Keyboard shortcut (aria-keyshortcuts). */
  shortcut?: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-disabled={disabled || undefined}
      aria-keyshortcuts={shortcut}
      title={title}
      onClick={disabled ? undefined : onClick}
      className={toolClass(active)}
    >
      {icon && <Icon name={icon} size={16} />}
      {glyph}
      {label}
    </button>
  );
}

const HINTS: Record<ViewerTool, string> = {
  select: "Select text to highlight it, copy it as a quote or insert it into your notes.",
  highlight: "Drag across text to highlight. Highlights save with their page number and appear in the notes editor.",
  "highlight-note": "Drag across text to highlight it and add a note to the highlight.",
  capture: "Drag a rectangle around a figure to save it to Figures. Esc leaves this tool.",
};

/**
 * Tools row (design 73:2703): Select text, Highlight, Highlight + note, Capture figure (C), Find
 * in PDF.
 */
export function ViewerTools({
  tool,
  onTool,
  canHighlight,
  noTextReason,
  findOpen,
  onToggleFind,
  find,
  status,
}: {
  /** A transient status shown instead of the hint ("Saving highlight…"). */
  status?: string | null;
  tool: ViewerTool;
  onTool: (tool: ViewerTool) => void;
  canHighlight: boolean;
  /** Why the PDF can't be highlighted (no selectable text), or null. */
  noTextReason: string | null;
  findOpen: boolean;
  onToggleFind: () => void;
  find: ReactNode;
}) {
  // Capturing works without a text layer, so its hint wins over the "no selectable text" note.
  const hint = status ?? (tool === "capture" ? HINTS.capture : (noTextReason ?? HINTS[tool]));
  return (
    <div
      role="toolbar"
      aria-label="PDF tools"
      className="flex h-[39px] shrink-0 items-center gap-0.5 overflow-hidden border-b border-line bg-surface pr-4 pl-3"
    >
      <Tool
        glyph={
          <span aria-hidden className="w-2 text-center text-[13px] leading-[18px] font-semibold">
            I
          </span>
        }
        label="Select text"
        active={tool === "select"}
        onClick={() => onTool("select")}
      />
      <Tool
        icon="highlighter"
        label="Highlight"
        active={tool === "highlight"}
        disabled={!canHighlight}
        title={noTextReason ?? "Selecting text saves it as a highlight"}
        onClick={() => onTool("highlight")}
      />
      <Tool
        icon="message"
        label="Highlight + note"
        active={tool === "highlight-note"}
        disabled={!canHighlight}
        title={noTextReason ?? "Selecting text saves it as a highlight and opens a note for it"}
        onClick={() => onTool("highlight-note")}
      />
      <Tool
        icon="image"
        label="Capture figure"
        active={tool === "capture"}
        shortcut="C"
        title="Drag a rectangle around a figure to save it to Figures (C)"
        onClick={() => onTool("capture")}
      />
      <span aria-hidden className="mx-1.5 h-[18px] w-px shrink-0 bg-line" />
      <Tool
        icon="search"
        label="Find in PDF"
        active={findOpen}
        disabled={!canHighlight}
        title={noTextReason ?? "Find text in the PDF (Ctrl+F)"}
        onClick={onToggleFind}
      />
      {findOpen && find}
      <div className="min-w-4 flex-1" />
      {!findOpen && (
        <p aria-live="polite" className="min-w-0 truncate text-caption text-fg-3" title={hint}>
          {hint}
        </p>
      )}
    </div>
  );
}

/** Inline find field in the tools row: Enter = next, Shift+Enter = previous, Esc = close. */
export function FindField({
  update,
  onFind,
  onClose,
}: {
  update: FindUpdate | null;
  onFind: (query: string, options?: { previous?: boolean; again?: boolean }) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);

  useEffect(() => {
    const t = setTimeout(() => onFind(query), 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const status =
    !query.trim() || !update
      ? null
      : update.status === "pending"
        ? "Searching…"
        : update.total === 0
          ? "No matches"
          : `${update.current} of ${update.total}`;

  return (
    <div className="ml-1 flex shrink-0 items-center gap-1">
      <label className="flex h-7 w-[220px] items-center gap-1.5 border border-line-strong bg-surface pr-1.5 pl-2 focus-within:border-neutral-strong">
        <Icon name="search" size={14} className="text-fg-2" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          aria-label="Find in PDF"
          placeholder="Find in PDF"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onFind(query, { again: true, previous: e.shiftKey });
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-body-sm text-fg outline-none placeholder:text-fg-3"
        />
      </label>
      <span
        aria-live="polite"
        className={clsx("min-w-[64px] text-caption", update?.total === 0 ? "text-error" : "text-fg-3")}
      >
        {status}
      </span>
      <button
        type="button"
        className={toolClass(false, "w-7 px-0")}
        aria-label="Previous match"
        disabled={!query.trim()}
        onClick={() => onFind(query, { again: true, previous: true })}
      >
        <Icon name="chevron-left" size={14} />
      </button>
      <button
        type="button"
        className={toolClass(false, "w-7 px-0")}
        aria-label="Next match"
        disabled={!query.trim()}
        onClick={() => onFind(query, { again: true })}
      >
        <Icon name="chevron-right" size={14} />
      </button>
      <button type="button" className={toolClass(false, "w-7 px-0")} aria-label="Close find" onClick={onClose}>
        <Icon name="x" size={12} />
      </button>
    </div>
  );
}
