"use client";

import clsx from "clsx";
import { useMemo, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons/Icon";
import { CheckboxMark } from "@/components/ui/bits";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/overlays";
import { inputClass } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/SelectMenu";
import { tagColors } from "@/components/ui/Tag";
import { STATUSES, sortTagTypes, statusMeta, type PaperStatus, type Tag, type TagType } from "@/lib/domain";
import type { LibraryFilters, QuickFlag } from "@/lib/library-filters";

type Counts = Record<QuickFlag, number>;

const QUICK: { value: QuickFlag; label: string; icon?: IconName }[] = [
  { value: "all", label: "All" },
  { value: "starred", label: "Starred", icon: "star-filled" },
  { value: "recommended", label: "Recommended", icon: "thumbs-up" },
  { value: "my_research", label: "My research", icon: "user" },
];

function QuickFilter({
  value,
  counts,
  onChange,
}: {
  value: QuickFlag;
  counts: Counts;
  onChange: (v: QuickFlag) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Show" className="flex shrink-0 border border-line-strong">
      {QUICK.map((q, i) => {
        const active = value === q.value;
        return (
          <button
            key={q.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(q.value)}
            className={clsx(
              "flex items-center gap-[5px] px-2.5 py-[5px] whitespace-nowrap",
              i > 0 && "border-l border-line-strong",
              active ? "bg-selected text-fg" : "bg-surface text-fg-2 hover:bg-subtle",
            )}
          >
            {q.icon && <Icon name={q.icon} size={14} className={q.value === "starred" ? "text-warn" : undefined} />}
            <span className="text-label">{q.label}</span>
            <span className="font-mono text-mono-sm text-fg-3">{counts[q.value]}</span>
          </button>
        );
      })}
    </div>
  );
}

function DropdownButton({ label, active, children }: { label: string; active: boolean; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger
        className={clsx(
          "flex shrink-0 items-center gap-1.5 border px-2.5 py-[5px] text-label whitespace-nowrap data-[state=open]:bg-subtle",
          active
            ? "border-neutral-strong bg-selected text-fg"
            : "border-line-strong bg-surface text-fg hover:bg-subtle",
        )}
      >
        {label}
        <Icon name="chevron-down" size={12} />
      </PopoverTrigger>
      {children}
    </Popover>
  );
}

function OptionRow({
  checked,
  onChange,
  children,
  count,
}: {
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
  count?: number;
}) {
  return (
    <label className="flex h-[26px] cursor-pointer items-center gap-2 px-3 hover:bg-subtle">
      <input type="checkbox" checked={checked} onChange={onChange} className="sr-only" />
      <CheckboxMark checked={checked} />
      <span className="min-w-0 flex-1 truncate text-body-sm">{children}</span>
      {count !== undefined && <span className="font-mono text-mono-sm text-fg-3">{count}</span>}
    </label>
  );
}

export function TagFilterPanel({
  tags,
  selected,
  onToggle,
  onClear,
}: {
  tags: (Tag & { count: number })[];
  selected: string[];
  onToggle: (id: string) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState("");
  const visible = tags.filter((t) => t.name.toLowerCase().includes(query.trim().toLowerCase()));
  // Group by the user's own tag types, in their order.
  const types = sortTagTypes([...new Map(tags.map((t) => [t.type.id, t.type] as [string, TagType])).values()]);
  return (
    <PopoverContent className="flex max-h-[min(480px,70vh)] w-[300px] flex-col">
      <div className="border-b border-line p-2">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a tag"
          aria-label="Find a tag"
          className={inputClass}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {types.map((type) => {
          const group = visible.filter((t) => t.type.id === type.id);
          if (group.length === 0) return null;
          return (
            <div key={type.id} className="py-1">
              <p className="px-3 pb-1 eyebrow">{type.name}</p>
              {group.map((tag) => (
                <OptionRow
                  key={tag.id}
                  checked={selected.includes(tag.id)}
                  onChange={() => onToggle(tag.id)}
                  count={tag.count}
                >
                  <span className={clsx("px-[5px] py-px text-tag", tagColors[tag.type.color])}>{tag.name}</span>
                </OptionRow>
              ))}
            </div>
          );
        })}
        {visible.length === 0 && <p className="px-3 py-2 text-body-sm text-fg-3">No matching tags.</p>}
      </div>
      <div className="flex items-center border-t border-line bg-subtle px-3 py-1.5">
        <span className="flex-1 text-caption text-fg-3">Papers must have every selected tag.</span>
        <button
          type="button"
          onClick={onClear}
          disabled={selected.length === 0}
          className="text-body-sm text-link disabled:text-fg-3"
        >
          Clear
        </button>
      </div>
    </PopoverContent>
  );
}

function yearLabel(from: number | null, to: number | null) {
  if (from === null && to === null) return "Year: All";
  if (from !== null && to !== null) return from === to ? `Year: ${from}` : `Year: ${from}–${to}`;
  if (from !== null) return `Year: ${from}+`;
  return `Year: ≤${to}`;
}

function statusLabel(statuses: PaperStatus[]) {
  if (statuses.length === 0) return "Status: Any";
  if (statuses.length === 1) return `Status: ${statusMeta(statuses[0]!).label}`;
  return `Status: ${statuses.length} selected`;
}

function tagsLabel(selected: string[], tags: Tag[]) {
  if (selected.length === 0) return "Tags: Any";
  if (selected.length === 1) return `Tags: ${tags.find((t) => t.id === selected[0])?.name ?? "1 selected"}`;
  return `Tags: ${selected.length} selected`;
}

export function FilterBar({
  filters,
  counts,
  tags,
  years,
  keyword,
  onKeywordChange,
  onChange,
}: {
  filters: LibraryFilters;
  counts: Counts;
  tags: (Tag & { count: number })[];
  years: number[];
  keyword: string;
  onKeywordChange: (q: string) => void;
  onChange: (next: LibraryFilters) => void;
}) {
  const yearOptions = useMemo(
    () => [
      { value: "", label: "Any" },
      ...[...years].sort((a, b) => b - a).map((y) => ({ value: String(y), label: String(y) })),
    ],
    [years],
  );
  const toggleIn = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  return (
    <div className="flex flex-wrap items-center gap-1.5 border border-line bg-surface px-2 py-1.5">
      <QuickFilter value={filters.flag} counts={counts} onChange={(flag) => onChange({ ...filters, flag })} />

      <DropdownButton label={tagsLabel(filters.tagIds, tags)} active={filters.tagIds.length > 0}>
        <TagFilterPanel
          tags={tags}
          selected={filters.tagIds}
          onToggle={(id) => onChange({ ...filters, tagIds: toggleIn(filters.tagIds, id) })}
          onClear={() => onChange({ ...filters, tagIds: [] })}
        />
      </DropdownButton>

      <DropdownButton
        label={yearLabel(filters.yearFrom, filters.yearTo)}
        active={filters.yearFrom !== null || filters.yearTo !== null}
      >
        <PopoverContent className="w-[240px] p-3">
          <div className="flex items-end gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-label text-fg-2">From</span>
              <SelectMenu
                label="From year"
                value={filters.yearFrom ? String(filters.yearFrom) : ""}
                options={yearOptions}
                onValueChange={(v) => onChange({ ...filters, yearFrom: v ? Number(v) : null })}
              />
            </div>
            <span className="pb-1.5 text-fg-3">–</span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-label text-fg-2">To</span>
              <SelectMenu
                label="To year"
                value={filters.yearTo ? String(filters.yearTo) : ""}
                options={yearOptions}
                onValueChange={(v) => onChange({ ...filters, yearTo: v ? Number(v) : null })}
              />
            </div>
          </div>
          <button
            type="button"
            className="mt-2 text-body-sm text-link disabled:text-fg-3"
            disabled={filters.yearFrom === null && filters.yearTo === null}
            onClick={() => onChange({ ...filters, yearFrom: null, yearTo: null })}
          >
            Clear
          </button>
        </PopoverContent>
      </DropdownButton>

      <DropdownButton label={statusLabel(filters.statuses)} active={filters.statuses.length > 0}>
        <PopoverContent className="w-[220px] py-1">
          {STATUSES.map((s) => (
            <OptionRow
              key={s.value}
              checked={filters.statuses.includes(s.value)}
              onChange={() => onChange({ ...filters, statuses: toggleIn(filters.statuses, s.value) })}
            >
              <span className="inline-flex items-center gap-[5px]">
                <span className={clsx("size-[7px]", s.marker)} />
                {s.label}
              </span>
            </OptionRow>
          ))}
        </PopoverContent>
      </DropdownButton>

      <label className="flex h-7 min-w-[160px] flex-1 items-center gap-1.5 border border-line-strong bg-surface pr-1.5 pl-2 focus-within:border-neutral-strong">
        <Icon name="search" size={14} className="text-fg-2" />
        <input
          type="search"
          value={keyword}
          onChange={(e) => onKeywordChange(e.target.value)}
          placeholder="Filter by keyword"
          aria-label="Filter by keyword (searches titles, authors, notes and captions)"
          className="min-w-0 flex-1 bg-transparent text-body-sm placeholder:text-fg-3 focus:outline-none"
        />
        {keyword && (
          <button
            type="button"
            aria-label="Clear keyword"
            onClick={() => onKeywordChange("")}
            className="text-fg-3 hover:text-fg"
          >
            <Icon name="x" size={12} />
          </button>
        )}
      </label>

      <div className="flex shrink-0 border border-line-strong" role="group" aria-label="View">
        <button
          type="button"
          aria-pressed="true"
          title="Grid view"
          className="flex h-[26px] w-7 items-center justify-center bg-selected text-fg"
        >
          <Icon name="grid" size={14} />
        </button>
        <button
          type="button"
          aria-pressed="false"
          disabled
          title="List view (coming later)"
          className="flex h-[26px] w-7 items-center justify-center bg-surface text-fg-3"
        >
          <Icon name="list" size={14} />
        </button>
      </div>
    </div>
  );
}
