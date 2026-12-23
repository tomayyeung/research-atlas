"use client";

import clsx from "clsx";
import { Tabs } from "radix-ui";
import { useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { PageChip } from "@/components/ui/bits";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/overlays";
import type { PdfInfo } from "@/lib/data/papers";
import type { EditorHighlight, PdfTarget } from "../EditorDataContext";
import { HIGHLIGHT_DRAG_TYPE } from "./chromeExtensions";
import { MIN_TEXT_QUERY, PaperTextSearch, textSearchable } from "./PaperTextSearch";
import { filterHighlights } from "./quotes";

type Sort = "page" | "section";
type Tab = "highlights" | "text";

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

const NO_PDF = "This paper has no PDF yet. Attach one on the entry page.";

function QuoteCard({
  highlight,
  disabledReason,
  canOpen,
  onOpen,
  onInsert,
  onCite,
}: {
  highlight: EditorHighlight;
  disabledReason: string | null;
  /** Whether the page chip opens the viewer at this highlight. */
  canOpen: boolean;
  onOpen: () => void;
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
          {canOpen ? (
            <button
              type="button"
              onClick={onOpen}
              title={`Open p. ${highlight.page} in the PDF, at this highlight`}
              aria-label={`Open page ${highlight.page} in the PDF, at this highlight`}
              className="flex"
            >
              <PageChip page={highlight.page} className="hover:bg-selected" />
            </button>
          ) : (
            <PageChip page={highlight.page} />
          )}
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

/** Without a PDF: say so, and point at the entry page where one can be attached. */
function NoPdfNote({ leaving, onOpenEntry }: { leaving: boolean; onOpenEntry: () => void }) {
  return (
    <div className="flex shrink-0 flex-col items-start gap-1 border border-line bg-subtle px-2.5 py-2">
      <p className="flex items-center gap-1.5 text-label text-fg">
        <Icon name="file" size={14} className="text-fg-2" />
        No PDF attached
      </p>
      <p className="text-caption text-fg-3">
        Attach the paper’s PDF to highlight passages, quote them here and search its text.
      </p>
      <button type="button" className={linkButton} disabled={leaving} onClick={onOpenEntry}>
        Attach a PDF on the entry page
      </button>
    </div>
  );
}

const tabClass =
  "border-b-2 border-transparent px-2.5 py-[7px] text-body text-fg-2 outline-none hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sel-line data-[state=active]:border-neutral-strong data-[state=active]:text-title data-[state=active]:text-fg";

/**
 * "From the paper" (design 52:1803): the paper's saved highlights (Insert quote / Cite page, drag
 * into the notes, page chip opens the viewer at the highlight) and a search of the PDF's text.
 * The search field is shared: it filters highlights on one tab and searches the text on the other.
 * Opening the PDF goes through the editor's leave path (`onOpenPdf`).
 */
export function PaperPanel({
  paperId,
  subtitle,
  pdf,
  highlights,
  disabledReason,
  leaving,
  onInsertQuote,
  onCitePage,
  onOpenPdf,
  onOpenEntry,
}: {
  paperId: string;
  /** "Lee et al. 2023 · Cell · 18 pages" */
  subtitle: string;
  pdf: PdfInfo | null;
  highlights: EditorHighlight[];
  /** Why inserting isn't possible right now (Preview / Markdown view), or null. */
  disabledReason: string | null;
  /** The editor is on its way out (saving before it navigates): no more navigation from here. */
  leaving: "pdf" | "other" | null;
  onInsertQuote: (highlight: EditorHighlight) => void;
  onCitePage: (page: number) => void;
  onOpenPdf: (target?: PdfTarget) => void;
  /** Go to the entry page (where a PDF can be attached), saving first. */
  onOpenEntry: () => void;
}) {
  const [tab, setTab] = useState<Tab>("highlights");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("page");
  const q = query.trim();
  const shown = filterHighlights(highlights, q).sort((a, b) =>
    sort === "section" ? bySection(a, b) || a.page - b.page : a.page - b.page,
  );
  const canOpen = pdf !== null && leaving === null;
  const offerTextSearch = q.length >= MIN_TEXT_QUERY && textSearchable(pdf);

  return (
    <aside aria-label="From the paper" className="flex w-[340px] shrink-0 flex-col border-l border-line bg-surface">
      <div className="flex flex-col gap-0.5 px-4 pt-3 pb-2">
        <div className="flex items-center">
          <h2 className="text-heading">From the paper</h2>
          <span className="flex-1" />
          <button
            type="button"
            className={linkButton}
            disabled={!canOpen}
            title={pdf ? "Open the PDF in the full-size viewer" : NO_PDF}
            onClick={() => onOpenPdf()}
          >
            {leaving === "pdf" ? "Opening PDF…" : "Open full PDF"}
          </button>
        </div>
        <p className="truncate text-caption text-fg-3">{subtitle}</p>
      </div>
      <Tabs.Root value={tab} onValueChange={(value) => setTab(value as Tab)} className="flex min-h-0 flex-1 flex-col">
        <Tabs.List aria-label="Paper content" className="flex border-b border-line pl-2">
          <Tabs.Trigger value="highlights" className={tabClass}>
            Highlights ({highlights.length})
          </Tabs.Trigger>
          <Tabs.Trigger value="text" className={tabClass}>
            Search text
          </Tabs.Trigger>
        </Tabs.List>
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 py-3">
          <label className="flex h-7 shrink-0 items-center gap-1.5 border border-line-strong bg-surface pr-1.5 pl-2 focus-within:border-neutral-strong">
            <Icon name="search" size={14} className="text-fg-2" />
            <input
              type="search"
              value={query}
              maxLength={200}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tab === "text" ? "Search the PDF text" : "Search highlights"}
              aria-label={tab === "text" ? "Search the PDF text" : "Search highlights"}
              className="min-w-0 flex-1 bg-transparent text-body-sm text-fg outline-none placeholder:text-fg-3"
            />
          </label>
          <Tabs.Content value="highlights" className="flex flex-col gap-2.5 outline-none">
            {pdf ? (
              <div className="flex shrink-0 flex-col gap-1.5">
                <button
                  type="button"
                  disabled={!canOpen}
                  onClick={() => onOpenPdf()}
                  className="inline-flex w-full items-center justify-center gap-1.5 border border-line-strong bg-surface px-2.5 py-[5px] text-label text-fg not-disabled:hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Icon name="highlighter" size={14} />
                  {leaving === "pdf" ? "Opening PDF…" : "Open PDF to highlight"}
                </button>
                <p className="text-caption text-fg-3">
                  Opens the full-size PDF viewer. New highlights show up in this list.
                </p>
              </div>
            ) : (
              <NoPdfNote leaving={leaving !== null} onOpenEntry={onOpenEntry} />
            )}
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
                {pdf
                  ? "No saved highlights yet. Use Open PDF to highlight to mark passages in the paper; they appear here, ready to insert."
                  : "No saved highlights yet. Once the paper has a PDF, passages you highlight in it appear here, ready to insert."}
              </p>
            ) : shown.length === 0 ? (
              <p className="text-caption text-fg-3">No highlights match “{q}”.</p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {shown.map((h) => (
                  <QuoteCard
                    key={h.id}
                    highlight={h}
                    disabledReason={disabledReason}
                    canOpen={canOpen}
                    onOpen={() => onOpenPdf({ page: h.page, highlight: h.id })}
                    onInsert={() => onInsertQuote(h)}
                    onCite={() => onCitePage(h.page)}
                  />
                ))}
              </ul>
            )}
            {offerTextSearch && (
              <button type="button" className={clsx(linkButton, "self-start")} onClick={() => setTab("text")}>
                Search the PDF text for “{q}”
              </button>
            )}
          </Tabs.Content>
          <Tabs.Content value="text" className="outline-none">
            <PaperTextSearch
              paperId={paperId}
              pdf={pdf}
              query={tab === "text" ? q : ""}
              disabledReason={disabledReason}
              leaving={leaving !== null}
              onOpenPage={(page) => onOpenPdf({ page })}
              onCitePage={onCitePage}
              onOpenEntry={onOpenEntry}
            />
          </Tabs.Content>
        </div>
      </Tabs.Root>
    </aside>
  );
}
