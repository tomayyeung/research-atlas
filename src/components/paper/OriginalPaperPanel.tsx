"use client";

import clsx from "clsx";
import { useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { ButtonLink, IconButton } from "@/components/ui/Button";
import { PageChip } from "@/components/ui/bits";
import type { HighlightInfo, PdfInfo } from "@/lib/data/papers";
import { sourceHost } from "@/lib/format";
import { viewerHref } from "@/lib/pdf/links";
import { PdfAttach } from "./PdfAttach";
import { PdfPreview } from "./PdfPreview";

const PREVIEW_COUNT = 3;

function QuoteCard({ highlight, href }: { highlight: HighlightInfo; href?: string }) {
  return (
    <li className="flex border border-line bg-surface">
      <span className="w-[3px] shrink-0 bg-hl-bar" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 px-2.5 py-2">
        <p className="text-body-sm">“{highlight.quote}”</p>
        {highlight.note && <p className="text-caption text-fg-2">{highlight.note}</p>}
        <div className="flex items-center gap-1.5">
          <PageChip page={highlight.page} href={href} />
          {highlight.sectionLabel && <span className="text-caption text-fg-3">{highlight.sectionLabel}</span>}
        </div>
      </div>
    </li>
  );
}

/**
 * Right-hand "Original paper" panel (design 52:1015): a read-only PDF preview (or a place to
 * attach one), the publisher page link, and the paper's saved highlights.
 */
export function OriginalPaperPanel({
  paperId,
  sourceUrl,
  pdf,
  canFindOpenAccess,
  highlights,
  onCollapse,
}: {
  paperId: string;
  sourceUrl: string | null;
  pdf: PdfInfo | null;
  /** The paper has a DOI or arXiv ID to look up an open-access PDF with. */
  canFindOpenAccess: boolean;
  highlights: HighlightInfo[];
  onCollapse: () => void;
}) {
  // Without a PDF, the publisher page is the more useful default, unless there's no link either.
  const [tab, setTab] = useState<"pdf" | "publisher">(pdf || !sourceUrl ? "pdf" : "publisher");
  const [showAll, setShowAll] = useState(false);
  const host = sourceHost(sourceUrl);
  const shown = showAll ? highlights : highlights.slice(0, PREVIEW_COUNT);

  return (
    <aside aria-label="Original paper" className="flex h-full flex-col bg-surface">
      <div className="flex items-center gap-2 border-b border-line py-[9px] pr-3 pl-4">
        <h2 className="flex-1 text-heading">Original paper</h2>
        <div role="tablist" aria-label="Source" className="flex border border-line-strong">
          {(["pdf", "publisher"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              type="button"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={clsx(
                "px-[9px] py-1 text-label",
                t === "publisher" && "border-l border-line-strong",
                tab === t ? "bg-selected text-fg" : "bg-surface text-fg-2 hover:bg-subtle",
              )}
            >
              {t === "pdf" ? "PDF" : "Publisher page"}
            </button>
          ))}
        </div>
        {sourceUrl ? (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="Open the publisher page in a new tab"
            title="Open in new tab"
            className="inline-flex size-7 items-center justify-center border border-line-strong bg-surface text-fg-2 hover:bg-subtle hover:text-fg"
          >
            <Icon name="external" size={14} />
          </a>
        ) : (
          <IconButton icon="external" label="No source link" disabled />
        )}
        <IconButton icon="panel-right" label="Hide the paper panel" onClick={onCollapse} />
      </div>

      {tab === "pdf" ? (
        pdf ? (
          <PdfPreview paperId={paperId} pdf={pdf} highlights={highlights} />
        ) : (
          <PdfAttach paperId={paperId} canFindOpenAccess={canFindOpenAccess} />
        )
      ) : (
        <div className="flex flex-col gap-3 border-b border-line px-4 py-4">
          {sourceUrl ? (
            <>
              <div className="flex flex-col gap-0.5">
                <span className="text-caption text-fg-3">Article page</span>
                <a
                  href={sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-body break-all text-link hover:underline"
                >
                  {host ?? sourceUrl}
                </a>
              </div>
              <div>
                <ButtonLink href={sourceUrl} target="_blank" rel="noreferrer" icon="external">
                  Open in new tab
                </ButtonLink>
              </div>
              <p className="text-caption text-fg-3">
                Publishers don’t allow their pages to be embedded, so they open in a new tab.
              </p>
            </>
          ) : (
            <p className="text-body-sm text-fg-3">No publisher link for this paper.</p>
          )}
          {!pdf && (
            <p className="flex items-center gap-1.5 border-t border-line pt-3 text-body-sm text-fg-2">
              <Icon name="file" size={14} className="text-fg-3" />
              No PDF attached yet.
              <button type="button" onClick={() => setTab("pdf")} className="text-link hover:underline">
                Attach the PDF
              </button>
            </p>
          )}
        </div>
      )}

      <section aria-label="Highlights" className="flex flex-col gap-2 px-4 pt-3 pb-4">
        <div className="flex items-center gap-1.5">
          <h3 className="text-title">Highlights</h3>
          <span className="text-body-sm text-fg-3">({highlights.length})</span>
          <div className="flex-1" />
          {highlights.length > PREVIEW_COUNT && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="text-body-sm text-link hover:underline"
            >
              {showAll ? "Show fewer" : "View all"}
            </button>
          )}
        </div>
        {highlights.length === 0 ? (
          <p className="text-caption text-fg-3">
            {pdf
              ? "No highlights yet. Use Open to highlight to read the PDF full-size and save quotes with page numbers."
              : "No highlights yet. Attach the PDF, then use Open to highlight to save quotes with page numbers."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {shown.map((h) => (
              <QuoteCard
                key={h.id}
                highlight={h}
                href={pdf ? viewerHref(paperId, { page: h.page, highlight: h.id }) : undefined}
              />
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
