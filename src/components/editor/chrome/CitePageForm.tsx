"use client";

import { useId, useState, type FormEvent } from "react";
import { Icon } from "@/components/icons/Icon";
import { inputClass } from "@/components/ui/form";
import { MAX_PAGE } from "@/lib/notes/limits";
import { parsePage } from "../extensions/pageChip";

const PAGE_ERROR = `Enter a page number from 1 to ${MAX_PAGE.toLocaleString("en-GB")}.`;

/**
 * "Cite page [ 4 ] Insert ×": asks for a page number (selection bubble, and the Page citation
 * block's prompt). An invalid number shows an inline error (announced) instead of inserting.
 */
export function CitePageForm({
  onCite,
  onCancel,
  framed = true,
}: {
  onCite: (page: number) => void;
  onCancel: () => void;
  /** Draw its own border and shadow (the bubble); off inside a popover that has them. */
  framed?: boolean;
}) {
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const fieldId = useId();
  const errorId = `${fieldId}-error`;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const page = parsePage(value);
    if (page === null) {
      setInvalid(true);
      return;
    }
    onCite(page);
  };

  return (
    <form
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
      className={
        framed
          ? "flex flex-col border border-line-strong bg-surface shadow-[0_4px_12px_rgba(13,20,26,0.16)]"
          : "flex flex-col"
      }
    >
      <div className="flex items-center gap-1.5 py-1 pr-1 pl-2.5">
        <Icon name="cite" size={14} className="text-fg-2" />
        <label htmlFor={fieldId} className="text-label whitespace-nowrap text-fg-2">
          Cite page
        </label>
        <input
          id={fieldId}
          autoFocus
          inputMode="numeric"
          autoComplete="off"
          placeholder="e.g. 4"
          maxLength={7}
          value={value}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setInvalid(false);
          }}
          className={`${inputClass} h-6! w-[72px]! font-mono ${invalid ? "border-error!" : ""}`}
        />
        <button
          type="submit"
          className="inline-flex h-6 items-center border border-teal bg-teal px-2 text-label text-on-accent hover:bg-teal-hover"
        >
          Insert
        </button>
        <button
          type="button"
          aria-label="Cancel"
          onClick={onCancel}
          className="inline-flex size-6 items-center justify-center text-fg-2 hover:bg-subtle"
        >
          <Icon name="x" size={12} />
        </button>
      </div>
      {invalid && (
        <p id={errorId} role="alert" className="px-2.5 pb-1.5 text-caption text-error">
          {PAGE_ERROR}
        </p>
      )}
    </form>
  );
}
