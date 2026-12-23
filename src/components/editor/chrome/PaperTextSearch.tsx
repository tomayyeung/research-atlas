"use client";

import { useEffect, useState, type ReactNode } from "react";
import { searchPaperText, type TextSearchHit } from "@/app/actions/pdf";
import { Icon } from "@/components/icons/Icon";
import { PageChip } from "@/components/ui/bits";
import { Button } from "@/components/ui/Button";
import type { PdfInfo } from "@/lib/data/papers";

const SEARCH_DELAY_MS = 300;
/** The server searches queries of at least this many characters. */
export const MIN_TEXT_QUERY = 2;

type SearchResult =
  { query: string; ok: true; hits: TextSearchHit[]; total: number } | { query: string; ok: false; error: string };

/** Whether the PDF has text to search (`null`: a PDF attached before text extraction; try anyway). */
export function textSearchable(pdf: PdfInfo | null): boolean {
  return pdf !== null && pdf.textStatus !== "empty" && pdf.textStatus !== "failed";
}

/**
 * The PDF text search, debounced. Only the latest query's answer is shown: an answer that arrives
 * after the query changed (or the tab closed) is dropped.
 */
function useTextSearch(paperId: string, query: string, enabled: boolean) {
  const [result, setResult] = useState<SearchResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled || query.length < MIN_TEXT_QUERY) return;
    let current = true;
    const timer = setTimeout(async () => {
      let next: SearchResult;
      try {
        const response = await searchPaperText(paperId, query);
        next = response.ok
          ? { query, ok: true, hits: response.hits, total: response.total }
          : { query, ok: false, error: response.error };
      } catch {
        next = { query, ok: false, error: "Couldn’t reach the server. Check your connection and try again." };
      }
      if (current) setResult(next);
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [paperId, query, enabled, attempt]);

  const retry = () => {
    setResult(null);
    setAttempt((n) => n + 1);
  };
  // Results for another query are still loading for this one.
  return { result: result?.query === query ? result : null, retry };
}

const linkButton =
  "text-body-sm whitespace-nowrap text-link hover:underline disabled:cursor-not-allowed disabled:text-fg-3 disabled:no-underline";

function Message({ children }: { children: ReactNode }) {
  return <p className="text-caption text-fg-3">{children}</p>;
}

/** One page of results: page chip (opens the viewer there), match count, Cite page, snippets. */
function PageHit({
  hit,
  canOpen,
  disabledReason,
  onOpenPage,
  onCitePage,
}: {
  hit: TextSearchHit;
  canOpen: boolean;
  disabledReason: string | null;
  onOpenPage: () => void;
  onCitePage: () => void;
}) {
  const more = hit.count - hit.snippets.length;
  return (
    <li className="flex flex-col gap-1.5 border border-line bg-surface px-2.5 py-2">
      <div className="flex items-center gap-1.5">
        {canOpen ? (
          <button type="button" onClick={onOpenPage} title={`Open p. ${hit.page} in the PDF`} className="flex">
            <PageChip page={hit.page} className="hover:bg-selected" />
          </button>
        ) : (
          <PageChip page={hit.page} />
        )}
        <span className="text-caption text-fg-3">{hit.count === 1 ? "1 match" : `${hit.count} matches`}</span>
        <span className="flex-1" />
        <button
          type="button"
          className={linkButton}
          disabled={disabledReason !== null}
          title={disabledReason ?? `Cite page ${hit.page} at the cursor`}
          onClick={onCitePage}
        >
          Cite page
        </button>
      </div>
      <ul className="flex flex-col gap-1">
        {hit.snippets.map((snippet, index) => (
          <li key={index} className="text-body-sm break-words text-fg-2">
            {snippet.before}
            <mark className="bg-hl px-px text-fg">{snippet.match}</mark>
            {snippet.after}
          </li>
        ))}
      </ul>
      {more > 0 && <p className="text-caption text-fg-3">+{more} more on this page</p>}
    </li>
  );
}

/**
 * "Search text" tab of From the paper: searches the PDF's text (extracted at upload), results
 * grouped by page. The query is the panel's search field.
 */
export function PaperTextSearch({
  paperId,
  pdf,
  query,
  disabledReason,
  leaving,
  onOpenPage,
  onCitePage,
  onOpenEntry,
}: {
  paperId: string;
  pdf: PdfInfo | null;
  /** Trimmed. */
  query: string;
  /** Why citing isn't possible right now (Preview / Markdown view), or null. */
  disabledReason: string | null;
  /** The editor is on its way out: no more navigation. */
  leaving: boolean;
  onOpenPage: (page: number) => void;
  onCitePage: (page: number) => void;
  onOpenEntry: () => void;
}) {
  const searchable = textSearchable(pdf);
  const { result, retry } = useTextSearch(paperId, query, searchable);

  if (!pdf) {
    return (
      <div className="flex flex-col items-start gap-1.5">
        <Message>This paper has no PDF, so there’s no text to search.</Message>
        <button type="button" className={linkButton} disabled={leaving} onClick={onOpenEntry}>
          Attach a PDF on the entry page
        </button>
      </div>
    );
  }
  if (pdf.textStatus === "empty") {
    return (
      <Message>
        This PDF has no selectable text (it looks like a scanned copy), so it can’t be searched. Highlights you save
        still show up under Highlights.
      </Message>
    );
  }
  if (pdf.textStatus === "failed") {
    return (
      <Message>
        The text couldn’t be read from this PDF, so it can’t be searched. Replacing the PDF on the entry page may help.
      </Message>
    );
  }
  if (!query) {
    return <Message>Type above to search the full text of the PDF. Results are grouped by page.</Message>;
  }
  if (query.length < MIN_TEXT_QUERY) {
    return <Message>Type at least {MIN_TEXT_QUERY} characters to search the PDF.</Message>;
  }
  if (!result) {
    return (
      <p role="status" className="flex items-center gap-1.5 text-caption text-fg-3">
        <Icon name="search" size={12} />
        Searching the PDF…
      </p>
    );
  }
  if (!result.ok) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2">
        <p className="text-caption text-error">{result.error}</p>
        <Button onClick={retry}>Try again</Button>
      </div>
    );
  }
  if (result.hits.length === 0) {
    return <Message>No matches for “{query}” in the PDF text.</Message>;
  }
  const pages = result.hits.length;
  return (
    <div className="flex flex-col gap-2">
      <p role="status" className="text-caption text-fg-3">
        {result.total === 1 ? "1 match" : `${result.total} matches`} on {pages === 1 ? "1 page" : `${pages} pages`}
      </p>
      <ul className="flex flex-col gap-2.5">
        {result.hits.map((hit) => (
          <PageHit
            key={hit.page}
            hit={hit}
            canOpen={!leaving}
            disabledReason={disabledReason}
            onOpenPage={() => onOpenPage(hit.page)}
            onCitePage={() => onCitePage(hit.page)}
          />
        ))}
      </ul>
    </div>
  );
}
