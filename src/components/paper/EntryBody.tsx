"use client";

import { useState, type ReactNode } from "react";
import { Icon } from "@/components/icons/Icon";
import type { HighlightInfo, PdfInfo } from "@/lib/data/papers";
import { OriginalPaperPanel } from "./OriginalPaperPanel";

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

  return (
    <div className="flex flex-1 items-stretch">
      <nav aria-label="On this page" className="hidden w-[220px] shrink-0 md:block">
        <div className="sticky top-10 max-h-[calc(100vh-40px)] overflow-y-auto px-4 pt-[22px] pb-5">{outline}</div>
      </nav>
      <div className="min-w-0 flex-1 pt-5 pr-6 pb-8 pl-4 md:pl-0">{notes}</div>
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
