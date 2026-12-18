"use client";

import clsx from "clsx";
import { useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { ButtonLink, IconButton } from "@/components/ui/Button";
import { PageChip } from "@/components/ui/bits";
import type { HighlightInfo } from "@/lib/data/papers";
import { sourceHost } from "@/lib/format";

const PREVIEW_COUNT = 3;

function QuoteCard({ highlight }: { highlight: HighlightInfo }) {
  return (
    <li className="flex border border-line bg-surface">
      <span className="w-[3px] shrink-0 bg-hl-bar" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 px-2.5 py-2">
        <p className="text-body-sm">“{highlight.quote}”</p>
        {highlight.note && <p className="text-caption text-fg-2">{highlight.note}</p>}
        <div className="flex items-center gap-1.5">
          <PageChip page={highlight.page} />
          {highlight.sectionLabel && <span className="text-caption text-fg-3">{highlight.sectionLabel}</span>}
        </div>
      </div>
    </li>
  );
}

/**
 * Right-hand "Original paper" panel (design 52:1015). The PDF preview arrives in M3; until then
 * the PDF tab explains that and the Publisher page tab links out.
 */
export function OriginalPaperPanel({
  sourceUrl,
  hasPdf,
  highlights,
  onCollapse,
}: {
  sourceUrl: string | null;
  hasPdf: boolean;
  highlights: HighlightInfo[];
  onCollapse: () => void;
}) {
  const [tab, setTab] = useState<"pdf" | "publisher">(hasPdf ? "pdf" : "publisher");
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
        <>
          <div className="flex items-center gap-2 border-b border-line bg-subtle px-3 py-[5px] text-fg-3" aria-disabled>
            <Icon name="chevron-left" size={14} />
            <span className="font-mono text-mono-sm">– / –</span>
            <Icon name="chevron-right" size={14} />
            <span className="h-4 w-px bg-line-strong" />
            <Icon name="minus" size={14} />
            <span className="font-mono text-mono-sm">100%</span>
            <Icon name="plus" size={14} />
            <div className="flex-1" />
            <span
              className="flex h-7 items-center gap-[5px] px-1.5 text-label"
              title="The full PDF viewer arrives in M3"
            >
              <Icon name="highlighter" size={16} />
              Open to highlight
            </span>
            <Icon name="search" size={14} />
            <Icon name="download" size={14} />
          </div>
          <div className="flex min-h-[320px] flex-col items-center justify-center gap-2 border-b border-line bg-canvas px-8 py-12 text-center">
            <Icon name="file" size={32} className="text-fg-3" />
            <p className="text-title">{hasPdf ? "PDF preview coming soon" : "No PDF attached"}</p>
            <p className="max-w-[300px] text-body-sm text-fg-3">
              PDF upload, the page preview and highlighting arrive in the next milestone (M3).
              {sourceUrl && " Meanwhile, the publisher page opens in a new tab."}
            </p>
          </div>
        </>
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
            No highlights yet. Use Open to highlight to read the PDF full-size and save quotes with page numbers.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {shown.map((h) => (
              <QuoteCard key={h.id} highlight={h} />
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
