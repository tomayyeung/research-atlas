"use client";

import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { Icon } from "@/components/icons/Icon";
import {
  Menu,
  MenuContent,
  MenuHeader,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/overlays";
import type { FigureFilters, FigurePaper, FigureSource, FigureType } from "@/lib/figures/model";
import {
  findingFilterLabel,
  findingFilterValue,
  findingOptionLabel,
  paperFilterLabel,
  parseFindingFilterValue,
  sourceFilterLabel,
  typeFilterLabel,
} from "@/lib/figures/view";
import { PaperOptionList } from "./PaperOptionList";

export type FiguresLayout = "grouped" | "all";

const triggerClass = (active: boolean) =>
  clsx(
    "flex shrink-0 items-center gap-1.5 border px-2.5 py-[5px] text-label whitespace-nowrap outline-none focus-visible:border-neutral-strong data-[state=open]:bg-subtle",
    active ? "border-neutral-strong bg-selected text-fg" : "border-line-strong bg-surface text-fg hover:bg-subtle",
  );

/** Filter dropdown with a single-choice menu (Type, Finding, Source). */
function FilterMenu({
  label,
  active,
  value,
  onValueChange,
  children,
  className,
}: {
  label: string;
  active: boolean;
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Menu>
      <MenuTrigger className={triggerClass(active)}>
        {label}
        <Icon name="chevron-down" size={12} />
      </MenuTrigger>
      <MenuContent className={clsx("max-h-[min(420px,70vh)] overflow-y-auto", className)}>
        <MenuRadioGroup value={value} onValueChange={onValueChange} className="py-1">
          {children}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

function PaperFilter({
  papers,
  paperId,
  onChange,
}: {
  papers: FigurePaper[];
  paperId: string | null;
  onChange: (paperId: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const choose = (id: string | null) => {
    setOpen(false);
    onChange(id);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={triggerClass(Boolean(paperId))}>
        {paperFilterLabel(paperId, papers)}
        <Icon name="chevron-down" size={12} />
      </PopoverTrigger>
      <PopoverContent className="flex max-h-[min(440px,70vh)] w-[340px] flex-col">
        <PaperOptionList
          papers={papers}
          value={paperId}
          autoFocus
          label="Papers with figures"
          leading={[{ key: "all", label: "All papers", selected: !paperId, onChoose: () => choose(null) }]}
          onChoose={(paper) => choose(paper.id)}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Figures filter bar (design 73:2138): search, Paper, Type, Finding, Source, and the layout toggle. */
export function FigureFilterBar({
  filters,
  onChange,
  papers,
  types,
  layout,
  onLayoutChange,
}: {
  filters: FigureFilters;
  onChange: (next: FigureFilters) => void;
  /** Papers for the Paper filter (those with figures). */
  papers: FigurePaper[];
  types: FigureType[];
  layout: FiguresLayout;
  onLayoutChange: (layout: FiguresLayout) => void;
}) {
  const paper = filters.paperId ? papers.find((p) => p.id === filters.paperId) : undefined;
  const findings = paper?.findings ?? [];

  return (
    <div className="flex flex-wrap items-center gap-1.5 border border-line bg-surface px-2 py-1.5">
      <label className="flex h-7 min-w-[220px] flex-1 items-center gap-1.5 border border-line-strong bg-surface pr-1.5 pl-2 focus-within:border-neutral-strong">
        <Icon name="search" size={14} className="text-fg-2" />
        <input
          type="search"
          value={filters.query}
          onChange={(e) => onChange({ ...filters, query: e.target.value })}
          placeholder="Search captions and your interpretations"
          aria-label="Search figure labels, titles, captions and your interpretations"
          className="min-w-0 flex-1 bg-transparent text-body-sm placeholder:text-fg-3 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {filters.query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => onChange({ ...filters, query: "" })}
            className="text-fg-3 hover:text-fg"
          >
            <Icon name="x" size={12} />
          </button>
        )}
      </label>

      <PaperFilter
        papers={papers}
        paperId={filters.paperId}
        onChange={(paperId) =>
          onChange({
            ...filters,
            paperId,
            // A specific finding belongs to the previous paper.
            finding: filters.finding.kind === "finding" ? { kind: "any" } : filters.finding,
          })
        }
      />

      <FilterMenu
        label={typeFilterLabel(filters.typeId, types)}
        active={Boolean(filters.typeId)}
        value={filters.typeId ?? ""}
        onValueChange={(typeId) => onChange({ ...filters, typeId: typeId || null })}
        className="w-[220px]"
      >
        <MenuRadioItem value="" title="All types" />
        <MenuRadioItem value="none" title="No type" />
        {types.length > 0 && <MenuSeparator />}
        {types.map((t) => (
          <MenuRadioItem key={t.id} value={t.id} title={t.name} />
        ))}
      </FilterMenu>

      <FilterMenu
        label={findingFilterLabel(filters.finding, findings)}
        active={filters.finding.kind !== "any"}
        value={findingFilterValue(filters.finding)}
        onValueChange={(value) => onChange({ ...filters, finding: parseFindingFilterValue(value) })}
        className="w-[300px]"
      >
        <MenuRadioItem value="any" title="Any" />
        <MenuRadioItem value="linked" title="Linked to a finding" />
        <MenuRadioItem value="unlinked" title="Not linked" />
        {paper ? (
          findings.length > 0 && (
            <>
              <MenuSeparator />
              <MenuHeader>Findings in {paper.citation}</MenuHeader>
              {findings.map((f) => (
                <MenuRadioItem key={f.id} value={`finding:${f.id}`} title={findingOptionLabel(f)} />
              ))}
            </>
          )
        ) : (
          <p className="border-t border-line px-3 pt-1.5 pb-1 text-caption text-fg-3">
            Choose a paper to filter by one of its findings.
          </p>
        )}
      </FilterMenu>

      <FilterMenu
        label={sourceFilterLabel(filters.source)}
        active={Boolean(filters.source)}
        value={filters.source ?? ""}
        onValueChange={(source) => onChange({ ...filters, source: (source || null) as FigureSource | null })}
        className="w-[180px]"
      >
        <MenuRadioItem value="" title="All" />
        <MenuRadioItem value="main" title="Main paper" />
        <MenuRadioItem value="supplement" title="Supplement" />
      </FilterMenu>

      <div role="radiogroup" aria-label="Layout" className="flex shrink-0 border border-line-strong">
        {(
          [
            ["grouped", "By paper"],
            ["all", "All figures"],
          ] as const
        ).map(([value, label], i) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={layout === value}
            onClick={() => onLayoutChange(value)}
            className={clsx(
              "px-2.5 py-[5px] text-label whitespace-nowrap",
              i > 0 && "border-l border-line-strong",
              layout === value ? "bg-selected text-fg" : "bg-surface text-fg-2 hover:bg-subtle",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
