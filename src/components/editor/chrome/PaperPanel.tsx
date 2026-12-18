"use client";

import clsx from "clsx";
import { useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { PageChip } from "@/components/ui/bits";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/overlays";
import type { EditorHighlight } from "../EditorDataContext";
import { HIGHLIGHT_DRAG_TYPE } from "./chromeExtensions";

const PDF_LATER = "PDF viewer arrives in M3";

type Sort = "page" | "section";

/** Highlights without a section go last. */
const bySection = (a: EditorHighlight, b: EditorHighlight) =>
  a.sectionLabel && b.sectionLabel
    ? a.sectionLabel.localeCompare(b.sectionLabel)
    : a.sectionLabel
      ? -1
      : b.sectionLabel
        ? 1
        : 0;

const linkButton =
  "text-body-sm whitespace-nowrap text-link hover:underline disabled:cursor-not-allowed disabled:text-fg-3 disabled:no-underline";

function QuoteCard({
  highlight,
  disabledReason,
  onInsert,
  onCite,
}: {
  highlight: EditorHighlight;
  disabledReason: string | null;
  onInsert: () => void;
  onCite: () => void;
}) {
  return (
    <li
      draggable={!disabledReason}
      onDragStart={(event) => {
        event.dataTransfer.setData(HIGHLIGHT_DRAG_TYPE, highlight.id);
        event.dataTransfer.setData("text/plain", highlight.quote);
        event.dataTransfer.effectAllowed = "copy";
      }}
      title={disabledReason ? undefined : "Drag into the notes to quote it there"}
      className={clsx("flex border border-line bg-surface", !disabledReason && "cursor-grab active:cursor-grabbing")}
    >
      <span className="w-[3px] shrink-0 bg-hl-bar" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 px-2.5 py-2">
        <p className="text-body-sm text-fg">“{highlight.quote}”</p>
        {highlight.note && <p className="text-caption text-fg-2">{highlight.note}</p>}
        <div className="flex items-center gap-1.5">
          <PageChip page={highlight.page} />
          {highlight.sectionLabel && (
            <span className="min-w-0 truncate text-caption text-fg-3">{highlight.sectionLabel}</span>
          )}
          <span className="flex-1" />
          <button
            type="button"
            className={linkButton}
            disabled={disabledReason !== null}
            title={disabledReason ?? "Insert this quote at the cursor"}
            onClick={onInsert}
          >
            Insert quote
          </button>
          <button
            type="button"
            className={linkButton}
            disabled={disabledReason !== null}
            title={disabledReason ?? `Cite page ${highlight.page} at the cursor`}
            onClick={onCite}
          >
            Cite page
          </button>
        </div>
      </div>
    </li>
  );
}

/**
 * "From the paper" (design 52:1803): the paper's saved highlights, searchable, with Insert quote /
 * Cite page (and drag into the notes). The PDF viewer, its text search and "Open PDF to
 * highlight" arrive in M3 and are shown disabled.
 */
export function PaperPanel({
  subtitle,
  highlights,
  disabledReason,
  onInsertQuote,
  onCitePage,
}: {
  /** "Lee et al. 2023 · Cell · 18 pages" */
  subtitle: string;
  highlights: EditorHighlight[];
  /** Why inserting isn't possible right now (Preview / Markdown view), or null. */
  disabledReason: string | null;
  onInsertQuote: (highlight: EditorHighlight) => void;
  onCitePage: (page: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("page");
  const q = query.trim().toLowerCase();
  const shown = highlights
    .filter((h) => !q || [h.quote, h.note, h.sectionLabel ?? ""].some((text) => text.toLowerCase().includes(q)))
    .sort((a, b) => (sort === "section" ? bySection(a, b) || a.page - b.page : a.page - b.page));

  return (
    <aside aria-label="From the paper" className="flex w-[340px] shrink-0 flex-col border-l border-line bg-surface">
      <div className="flex flex-col gap-0.5 px-4 pt-3 pb-2">
        <div className="flex items-center">
          <h2 className="text-heading">From the paper</h2>
          <span className="flex-1" />
          <span className="cursor-not-allowed text-body-sm text-fg-3" title={PDF_LATER} aria-disabled>
            Open full PDF
          </span>
        </div>
        <p className="truncate text-caption text-fg-3">{subtitle}</p>
      </div>
      <div role="tablist" aria-label="Paper content" className="flex border-b border-line pl-2">
        <button
          type="button"
          role="tab"
          aria-selected
          className="border-b-2 border-neutral-strong px-2.5 py-[7px] text-title text-fg"
        >
          Highlights ({highlights.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={false}
          aria-disabled
          title={PDF_LATER}
          className="cursor-not-allowed px-2.5 py-[7px] text-body text-fg-3"
        >
          Search text
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 py-3">
        <label className="flex h-7 shrink-0 items-center gap-1.5 border border-line-strong bg-surface pr-1.5 pl-2 focus-within:border-neutral-strong">
          <Icon name="search" size={14} className="text-fg-2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search highlights"
            aria-label="Search highlights"
            className="min-w-0 flex-1 bg-transparent text-body-sm text-fg outline-none placeholder:text-fg-3"
          />
        </label>
        <div className="flex shrink-0 flex-col gap-1.5">
          <button
            type="button"
            aria-disabled
            title={PDF_LATER}
            className="inline-flex w-full cursor-not-allowed items-center justify-center gap-1.5 border border-line-strong bg-surface px-2.5 py-[5px] text-label text-fg opacity-50"
          >
            <Icon name="highlighter" size={14} />
            Open PDF to highlight
          </button>
          <p className="text-caption text-fg-3">Opens the full-size PDF viewer. New highlights show up in this list.</p>
        </div>
        <div className="flex shrink-0 items-center pt-1">
          <h3 className="text-title">Saved highlights</h3>
          <span className="flex-1" />
          <Menu>
            <MenuTrigger className="inline-flex items-center gap-0.5 text-body-sm text-fg-2 hover:text-fg">
              Sort: {sort === "page" ? "by page" : "by section"}
              <Icon name="chevron-down" size={12} />
            </MenuTrigger>
            <MenuContent align="end" className="w-[160px] py-1">
              <MenuRadioGroup value={sort} onValueChange={(value) => setSort(value as Sort)}>
                <MenuRadioItem value="page" title="By page" />
                <MenuRadioItem value="section" title="By section" />
              </MenuRadioGroup>
            </MenuContent>
          </Menu>
        </div>
        {highlights.length === 0 ? (
          <p className="text-caption text-fg-3">
            No saved highlights yet. Once the PDF viewer arrives (M3), quotes you highlight appear here, ready to
            insert.
          </p>
        ) : shown.length === 0 ? (
          <p className="text-caption text-fg-3">No highlights match “{query.trim()}”.</p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {shown.map((h) => (
              <QuoteCard
                key={h.id}
                highlight={h}
                disabledReason={disabledReason}
                onInsert={() => onInsertQuote(h)}
                onCite={() => onCitePage(h.page)}
              />
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
