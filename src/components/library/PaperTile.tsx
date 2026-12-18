"use client";

import clsx from "clsx";
import { Icon } from "@/components/icons/Icon";
import { StatusLabel } from "@/components/ui/bits";
import { CoverImage } from "@/components/ui/CoverImage";
import { LocalDate } from "@/components/ui/LocalDate";
import type { LibraryPaper } from "@/lib/data/papers";

function Badge({ icon, label }: { icon: "thumbs-up" | "user"; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 border border-neutral-strong bg-surface px-1.5 py-0.5 text-tag text-fg">
      <Icon name={icon} size={12} />
      {label}
    </span>
  );
}

/**
 * Library tile (design 34:1847): cover with flag badges, 2-line title + star toggle, journal ·
 * year with modified date, status, figure and finding counts. Click selects; double-click opens.
 */
export function PaperTile({
  paper,
  selected,
  onSelect,
  onOpen,
  onToggleStar,
}: {
  paper: LibraryPaper;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onToggleStar: () => void;
}) {
  return (
    <article
      onClick={onSelect}
      onDoubleClick={onOpen}
      className={clsx(
        "group relative flex cursor-default flex-col border border-line bg-surface select-none",
        selected ? "outline-2 -outline-offset-2 outline-neutral-strong" : "hover:border-line-strong",
      )}
    >
      <div className="relative h-[126px] w-full overflow-hidden">
        <CoverImage url={paper.cover?.url} alt="" className="size-full" />
        {(paper.recommended || paper.myResearch) && (
          <div className="absolute top-2 left-2 flex gap-1">
            {paper.recommended && <Badge icon="thumbs-up" label="Recommended" />}
            {paper.myResearch && <Badge icon="user" label="My research" />}
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1 px-2.5 pt-2 pb-[9px]">
        <div className="flex items-start gap-1.5">
          <h3 className="min-w-0 flex-1">
            <button
              type="button"
              aria-pressed={selected}
              onClick={(e) => {
                e.stopPropagation();
                onSelect();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && selected) {
                  e.preventDefault();
                  onOpen();
                }
              }}
              title={paper.title}
              className="line-clamp-2 text-left text-title text-link hover:underline"
            >
              {paper.title}
            </button>
          </h3>
          <button
            type="button"
            aria-pressed={paper.starred}
            aria-label={paper.starred ? "Unstar" : "Star"}
            title={paper.starred ? "Starred" : "Star"}
            onClick={(e) => {
              e.stopPropagation();
              onToggleStar();
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className={clsx(
              "flex size-5 shrink-0 items-center justify-center",
              paper.starred ? "text-warn" : "text-fg-3 hover:text-fg-2",
            )}
          >
            <Icon name={paper.starred ? "star-filled" : "star"} size={16} />
          </button>
        </div>
        <div className="flex items-center gap-1.5 text-caption text-fg-3">
          <span className="min-w-0 flex-1 truncate font-mono text-mono-sm">
            {[paper.journal, paper.year].filter(Boolean).join(" · ") || "—"}
          </span>
          <span className="shrink-0">
            Modified <LocalDate iso={paper.modifiedAt} format="short" />
          </span>
        </div>
        <div className="flex items-center gap-2 pt-0.5">
          <StatusLabel status={paper.status} />
          <div className="flex-1" />
          <span className="flex items-center gap-[3px] text-fg-2" title={`${paper.figureCount} figures`}>
            <Icon name="image" size={12} />
            <span className="font-mono text-mono-sm">{paper.figureCount}</span>
            <span className="sr-only">figures</span>
          </span>
          <span className="flex items-center gap-[3px] text-fg-2" title={`${paper.findings.length} key findings`}>
            <Icon name="flask" size={12} />
            <span className="font-mono text-mono-sm">{paper.findings.length}</span>
            <span className="sr-only">findings</span>
          </span>
        </div>
      </div>
    </article>
  );
}
