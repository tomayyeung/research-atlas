"use client";

import clsx from "clsx";
import { Icon } from "@/components/icons/Icon";
import { CoverImage } from "@/components/ui/CoverImage";
import { tagColors } from "@/components/ui/Tag";
import { figurePageLabel, figureTileText, type FigureFinding, type FigureItem } from "@/lib/figures/model";

/** The tile's DOM id (deep links scroll it into view). */
export const figureTileId = (figureId: string) => `figure-tile-${figureId}`;

/** "p. 5" / "S p. 3" chip, styled like PageChip (which only knows main-paper pages). */
function FigurePageChip({ label, title }: { label: string; title: string }) {
  return (
    <span
      title={title}
      className="inline-flex shrink-0 items-center gap-[3px] border border-line-strong bg-subtle py-px pr-[5px] pl-1 font-mono text-mono-sm text-link"
    >
      <Icon name="file" size={11} />
      {label}
    </span>
  );
}

/**
 * Figure tile (design 73:2138): image with a "Cover" badge, label + linked-finding chip, two lines
 * of title/caption, type tag and page chip. The whole tile is one button: click (or Enter/Space)
 * selects it.
 */
export function FigureTile({
  figure,
  typeName,
  finding,
  selected,
  onSelect,
}: {
  figure: FigureItem;
  typeName: string | null;
  finding: FigureFinding | null;
  selected: boolean;
  onSelect: () => void;
}) {
  const pageLabel = figurePageLabel(figure);
  const text = figureTileText(figure);
  return (
    <button
      type="button"
      id={figureTileId(figure.id)}
      aria-pressed={selected}
      onClick={onSelect}
      className={clsx(
        "flex w-[190px] shrink-0 scroll-my-3 flex-col border border-line bg-surface text-left select-none",
        selected
          ? "outline-2 -outline-offset-2 outline-neutral-strong"
          : "hover:border-line-strong focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal",
      )}
    >
      <span className="relative block h-[118px] w-full overflow-hidden border-b border-line">
        <CoverImage url={figure.url} alt="" className="size-full" />
        {figure.isCover && (
          <span className="absolute top-1.5 left-1.5 bg-neutral-strong px-1.5 py-px text-tag text-white">Cover</span>
        )}
      </span>
      <span className="flex flex-1 flex-col gap-1 px-[9px] pt-[7px] pb-2">
        <span className="flex items-center gap-1.5">
          <span className={clsx("min-w-0 flex-1 truncate text-title", !figure.label && "text-fg-3")}>
            {figure.label || "No label"}
          </span>
          {finding && (
            <span
              title={`Linked to ${finding.label}`}
              className="shrink-0 border border-line-strong px-1 font-mono text-mono-sm text-link"
            >
              {finding.label}
            </span>
          )}
        </span>
        <span className={clsx("line-clamp-2 min-h-8 text-body-sm", text ? "text-fg-2" : "text-fg-3")}>
          {text || "No caption"}
        </span>
        <span className="mt-auto flex min-h-[18px] items-center gap-1.5 pt-0.5">
          {typeName && (
            <span title={typeName} className={clsx("min-w-0 truncate px-[5px] py-px text-tag", tagColors.teal)}>
              {typeName}
            </span>
          )}
          <span className="flex-1" />
          {pageLabel && (
            <FigurePageChip
              label={pageLabel}
              title={
                figure.source === "supplement" ? `Supplement page ${figure.sourcePage}` : `Page ${figure.sourcePage}`
              }
            />
          )}
        </span>
      </span>
    </button>
  );
}
