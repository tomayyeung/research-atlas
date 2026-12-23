"use client";

import clsx from "clsx";
import { useId, useState, type FormEvent } from "react";
import { Icon } from "@/components/icons/Icon";
import { Button } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/form";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/overlays";
import { MAX_PAGE } from "@/lib/notes/limits";
import { useEditorData } from "../EditorDataContext";
import { parsePage } from "../extensions/pageChip";
import { useTokenTrigger } from "./usePendingEdit";

const chip =
  "inline-flex shrink-0 items-center gap-[3px] border py-px pr-[5px] pl-1 align-baseline font-mono text-mono-sm not-italic";

/**
 * A "p. 4" chip that opens a small popover to change (or clear / remove) the page and, when the
 * paper has a PDF, to open that page in the viewer. Used by inline page chips, figures and quotes
 * from the paper. The chip carries `data-node-edit` so Enter on a selected atom opens it (see
 * NodeViewKeys).
 */
export function PageField({
  page,
  onChange,
  onRemove,
  removeLabel = "Remove",
  autoOpenToken = 0,
  onClosed,
  emptyLabel = "Add page",
  highlightId = null,
  className,
}: {
  page: number | null;
  onChange: (page: number | null) => void;
  /** Shown as a secondary action; when omitted, an empty value clears the page instead. */
  onRemove?: () => void;
  removeLabel?: string;
  /** Opens the popover whenever it changes to a new non-zero value (see usePendingEdit). */
  autoOpenToken?: number;
  /** Called after the popover closes (e.g. to put the caret back in the document). */
  onClosed?: () => void;
  emptyLabel?: string;
  /** The saved highlight this page belongs to (quotes from the paper): the viewer opens at it while it exists. */
  highlightId?: string | null;
  className?: string;
}) {
  const inputId = useId();
  const { pdf, highlights, openPdf } = useEditorData();
  const highlight = highlightId ? highlights.find((h) => h.id === highlightId && h.page === page) : undefined;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(page ? String(page) : "");
  const [error, setError] = useState<string | null>(null);
  if (useTokenTrigger(autoOpenToken)) {
    setDraft(page ? String(page) : "");
    setError(null);
    setOpen(true);
  }

  const openChange = (next: boolean) => {
    if (next) {
      setDraft(page ? String(page) : "");
      setError(null);
    }
    setOpen(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = parsePage(draft);
    if (draft.trim() && value === null) {
      setError(`Enter a page number from 1 to ${MAX_PAGE.toLocaleString("en-GB")}.`);
      return;
    }
    if (value === null && onRemove) {
      setError("Enter a page number, or remove the chip.");
      return;
    }
    onChange(value);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={openChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-node-edit=""
          aria-label={page ? `Page ${page}. ${pdf ? "Open in the PDF or change page" : "Change page"}` : emptyLabel}
          title={page ? `Page ${page} of the PDF` : emptyLabel}
          className={clsx(
            chip,
            page
              ? "border-line-strong bg-subtle text-link hover:bg-selected"
              : "border-dashed border-line-strong bg-surface text-fg-3 hover:text-fg-2",
            className,
          )}
        >
          <Icon name="file" size={11} />
          {page ? `p. ${page}` : emptyLabel}
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Page in the PDF"
        className="w-[220px] p-0"
        onCloseAutoFocus={(event) => {
          if (onClosed) {
            event.preventDefault();
            onClosed();
          }
        }}
      >
        {pdf && page && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              openPdf({ page, highlight: highlight?.id });
            }}
            className="flex w-full items-center gap-2 border-b border-line px-3 py-2 text-left font-sans text-label text-link not-italic hover:bg-subtle"
          >
            <Icon name="external" size={14} />
            Open p. {page} in the PDF
          </button>
        )}
        <form onSubmit={submit} className="flex flex-col gap-2 p-3 font-sans">
          <label htmlFor={inputId} className="text-label text-fg-2">
            Page in the PDF
          </label>
          <input
            id={inputId}
            className={inputClass}
            inputMode="numeric"
            autoComplete="off"
            maxLength={String(MAX_PAGE).length + 1}
            placeholder="e.g. 4"
            value={draft}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${inputId}-error` : undefined}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
          />
          {error && (
            <p id={`${inputId}-error`} className="text-caption text-error">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2">
            {onRemove && (
              <Button
                variant="ghost"
                className="px-1.5! text-error!"
                onClick={() => {
                  setOpen(false);
                  onRemove();
                }}
              >
                {removeLabel}
              </Button>
            )}
            <span className="flex-1" />
            <Button type="submit" variant="primary">
              Save
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
