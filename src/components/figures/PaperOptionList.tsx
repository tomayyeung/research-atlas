"use client";

import clsx from "clsx";
import { useState, type KeyboardEvent } from "react";
import { Icon } from "@/components/icons/Icon";
import type { FigurePaper } from "@/lib/figures/model";
import { matchesPaperQuery } from "@/lib/figures/view";

type PaperOption = Pick<FigurePaper, "id" | "citation" | "title" | "journal">;

/**
 * A list of papers to choose from (citation + title), with a search box once the list is long.
 * Used by the Paper filter, Upload figure's paper picker and Capture from PDF. Arrow keys move
 * between the search box and the rows.
 */
export function PaperOptionList<P extends PaperOption>({
  papers,
  value,
  onChoose,
  disabledReason,
  searchThreshold = 8,
  autoFocus,
  leading,
  className,
  label = "Papers",
}: {
  papers: P[];
  value?: string | null;
  onChoose: (paper: P) => void;
  /** Why a paper can't be chosen (shown under its title), or null when it can. */
  disabledReason?: (paper: P) => string | null;
  searchThreshold?: number;
  autoFocus?: boolean;
  /** Rows above the papers (e.g. "All papers"), as [key, label, selected, onChoose]. */
  leading?: { key: string; label: string; selected: boolean; onChoose: () => void }[];
  className?: string;
  label?: string;
}) {
  const [query, setQuery] = useState("");
  const searchable = papers.length > searchThreshold;
  const visible = searchable ? papers.filter((p) => matchesPaperQuery(p, query)) : papers;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [
      ...e.currentTarget.querySelectorAll<HTMLElement>("input[data-paper-search], button[data-paper-option]:enabled"),
    ];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = items[e.key === "ArrowDown" ? index + 1 : index - 1];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  const row = "flex w-full items-start gap-2 px-3 py-[7px] text-left outline-none";
  return (
    <div className={clsx("flex min-h-0 flex-col", className)} onKeyDown={onKeyDown}>
      {searchable && (
        <div className="border-b border-line p-2">
          <label className="flex h-7 items-center gap-1.5 border border-line-strong bg-surface pr-1.5 pl-2 focus-within:border-neutral-strong">
            <Icon name="search" size={14} className="text-fg-2" />
            <input
              data-paper-search
              autoFocus={autoFocus}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a paper"
              aria-label="Find a paper"
              className="min-w-0 flex-1 bg-transparent text-body-sm placeholder:text-fg-3 focus:outline-none"
            />
          </label>
        </div>
      )}
      <ul aria-label={label} className="min-h-0 flex-1 overflow-y-auto py-1">
        {leading?.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              data-paper-option
              aria-pressed={item.selected}
              onClick={item.onChoose}
              className={clsx(
                row,
                "items-center hover:bg-subtle focus-visible:bg-selected",
                item.selected && "bg-selected",
              )}
            >
              <span className="min-w-0 flex-1 text-label">{item.label}</span>
              {item.selected && <Icon name="check" size={14} className="text-fg" />}
            </button>
          </li>
        ))}
        {visible.map((paper) => {
          const reason = disabledReason?.(paper) ?? null;
          const selected = paper.id === value;
          return (
            <li key={paper.id}>
              <button
                type="button"
                data-paper-option
                aria-pressed={selected}
                disabled={Boolean(reason)}
                onClick={() => onChoose(paper)}
                className={clsx(
                  row,
                  "focus-visible:bg-selected enabled:hover:bg-subtle disabled:cursor-not-allowed",
                  selected && "bg-selected",
                )}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={clsx("text-title", reason ? "text-fg-3" : "text-fg")}>{paper.citation}</span>
                  <span
                    className={clsx("truncate text-body-sm", reason ? "text-fg-3" : "text-fg-2")}
                    title={paper.title}
                  >
                    {paper.title}
                  </span>
                  {reason && <span className="text-caption text-fg-3">{reason}</span>}
                </span>
                {selected && <Icon name="check" size={14} className="mt-0.5 text-fg" />}
              </button>
            </li>
          );
        })}
        {visible.length === 0 && (
          <li className="px-3 py-2 text-body-sm text-fg-3">
            {papers.length === 0 ? "No papers yet." : "No papers match."}
          </li>
        )}
      </ul>
    </div>
  );
}
