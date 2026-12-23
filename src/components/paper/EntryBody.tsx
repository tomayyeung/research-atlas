"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Icon } from "@/components/icons/Icon";
import type { HighlightInfo, PdfInfo } from "@/lib/data/papers";
import { flashElement } from "@/lib/flash";
import { OriginalPaperPanel } from "./OriginalPaperPanel";

/** How long to wait for a linked block to appear (the notes stream in after the page shell). */
const HASH_WAIT_MS = 3000;

/**
 * Links to a block of the notes (/papers/{id}#{nodeId}: a figure or finding, from the Figures
 * page's "Used in notes") scroll it into view and emphasize it briefly. Next's client navigation
 * may arrive before the notes are rendered, or show this page again from its cache without
 * scrolling, so this looks for the block itself (only within these notes: pages Next keeps hidden
 * may hold elements with the same id). Runs whenever the page is shown and on hash changes.
 */
function useBlockHashTarget(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let frame = 0;
    let started = 0;
    const find = () => {
      frame = 0;
      const id = decodeURIComponent(window.location.hash.slice(1));
      const el = id ? root.current?.querySelector(`[id="${CSS.escape(id)}"][data-block-anchor]`) : null;
      if (el) {
        el.scrollIntoView({ block: "center" });
        flashElement(el);
      } else if (id && performance.now() - started < HASH_WAIT_MS) {
        frame = requestAnimationFrame(find);
      }
    };
    const go = () => {
      if (frame) cancelAnimationFrame(frame);
      started = performance.now();
      frame = requestAnimationFrame(find);
    };
    go();
    window.addEventListener("hashchange", go);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", go);
    };
  }, [root]);
}

/** Three-column entry body: outline · notes · original paper (collapsible). */
export function EntryBody({
  outline,
  notes,
  paper,
}: {
  outline: ReactNode;
  notes: ReactNode;
  paper: {
    id: string;
    sourceUrl: string | null;
    pdf: PdfInfo | null;
    canFindOpenAccess: boolean;
    highlights: HighlightInfo[];
  };
}) {
  const [panelOpen, setPanelOpen] = useState(true);
  const notesRef = useRef<HTMLDivElement>(null);
  useBlockHashTarget(notesRef);

  return (
    <div className="flex flex-1 items-stretch">
      <nav aria-label="On this page" className="hidden w-[220px] shrink-0 md:block">
        <div className="sticky top-10 max-h-[calc(100vh-40px)] overflow-y-auto px-4 pt-[22px] pb-5">{outline}</div>
      </nav>
      <div ref={notesRef} className="min-w-0 flex-1 pt-5 pr-6 pb-8 pl-4 md:pl-0">
        {notes}
      </div>
      {panelOpen ? (
        <div className="hidden w-[460px] shrink-0 border-l border-line bg-surface lg:block">
          <div className="sticky top-10 max-h-[calc(100vh-40px)] overflow-y-auto">
            <OriginalPaperPanel
              paperId={paper.id}
              sourceUrl={paper.sourceUrl}
              pdf={paper.pdf}
              canFindOpenAccess={paper.canFindOpenAccess}
              highlights={paper.highlights}
              onCollapse={() => setPanelOpen(false)}
            />
          </div>
        </div>
      ) : (
        <div className="hidden w-10 shrink-0 border-l border-line bg-surface lg:block">
          <button
            type="button"
            onClick={() => setPanelOpen(true)}
            className="sticky top-10 flex w-full flex-col items-center gap-2 py-3 text-fg-2 hover:text-fg"
            aria-label="Show the paper panel"
            title="Show the paper panel"
          >
            <Icon name="panel-right" size={14} />
            <span className="text-label [writing-mode:vertical-rl]">Original paper</span>
          </button>
        </div>
      )}
    </div>
  );
}
