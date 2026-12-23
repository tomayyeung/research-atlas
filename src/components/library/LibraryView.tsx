"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AddPaperButton, useAddPaper } from "@/components/add-paper/AddPaperProvider";
import { Icon } from "@/components/icons/Icon";
import { useLibraryFlags } from "@/components/paper/usePaperActions";
import { Button } from "@/components/ui/Button";
import { Popover, PopoverTrigger } from "@/components/ui/overlays";
import { TagButton } from "@/components/ui/Tag";
import type { LibraryPaper } from "@/lib/data/papers";
import type { Flag, TagType } from "@/lib/domain";
import {
  NO_FILTERS,
  applyFilters,
  filtersToSearch,
  hasActiveFilters,
  matchesFlag,
  parseFilters,
  tagUsage,
  type LibraryFilters,
} from "@/lib/library-filters";
import { rememberLibrarySearch } from "@/lib/library-return";
import { DetailPanel } from "./DetailPanel";
import { FilterBar, TagFilterPanel } from "./FilterBar";
import { PaperTile } from "./PaperTile";

const TAG_ROW_LIMIT = 10;
const flagField = { starred: "starred", recommended: "recommended", my_research: "myResearch" } as const;

export function LibraryView({
  papers: serverPapers,
  tagTypes,
  query,
  searchMatches,
}: {
  papers: LibraryPaper[];
  tagTypes: TagType[];
  query: string;
  searchMatches: string[] | null;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const openAddPaper = useAddPaper();
  const [filters, setFilters] = useState<LibraryFilters>(() => parseFilters(params));
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get("paper"));
  const [panelOpen, setPanelOpen] = useState(true);
  const [keyword, setKeyword] = useState(query);
  const [searching, startSearch] = useTransition();
  const { overrides, toggle } = useLibraryFlags();

  // Papers deleted from the panel, hidden until the refreshed list arrives without them.
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(() => new Set());
  const papers = useMemo(
    () =>
      serverPapers.filter((p) => !deleted.has(p.id)).map((p) => (overrides[p.id] ? { ...p, ...overrides[p.id] } : p)),
    [serverPapers, overrides, deleted],
  );

  const visible = useMemo(() => applyFilters(papers, filters, searchMatches), [papers, filters, searchMatches]);
  const tags = useMemo(() => tagUsage(papers), [papers]);
  const years = useMemo(() => [...new Set(papers.map((p) => p.year).filter((y): y is number => y !== null))], [papers]);
  const counts = useMemo(
    () => ({
      all: papers.length,
      starred: papers.filter((p) => matchesFlag(p, "starred")).length,
      recommended: papers.filter((p) => matchesFlag(p, "recommended")).length,
      my_research: papers.filter((p) => matchesFlag(p, "my_research")).length,
    }),
    [papers],
  );

  // Default selection: the first visible paper.
  const selected = panelOpen
    ? (papers.find((p) => p.id === selectedId) ?? (selectedId ? null : (visible[0] ?? null)))
    : null;

  // Remember this view for "Back to library" on entry pages.
  useEffect(() => {
    rememberLibrarySearch(filtersToSearch(filters, { q: query, paper: selectedId }));
  }, [filters, query, selectedId]);

  // Mirror filter state into the URL without a server round trip.
  const syncUrl = (next: LibraryFilters, paper: string | null) => {
    window.history.replaceState(null, "", `/library${filtersToSearch(next, { q: query, paper })}`);
  };

  const updateFilters = (next: LibraryFilters) => {
    setFilters(next);
    syncUrl(next, selectedId);
  };

  const select = (id: string | null) => {
    setPanelOpen(true);
    setSelectedId(id);
    syncUrl(filters, id);
  };

  // Keyword search runs server-side (full text over notes and captions too); debounce it.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const q = keyword.trim();
    if (q === query) return;
    const handle = setTimeout(() => {
      startSearch(() =>
        router.replace(`/library${filtersToSearch(filters, { q, paper: selectedId })}`, { scroll: false }),
      );
    }, 300);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when the keyword changes
  }, [keyword]);

  // The header search can change ?q= while this view stays mounted.
  const [lastQuery, setLastQuery] = useState(query);
  if (query !== lastQuery) {
    setLastQuery(query);
    setKeyword(query);
  }

  const active = hasActiveFilters(filters, query);
  const clearAll = () => {
    setFilters(NO_FILTERS);
    setKeyword("");
    router.replace(`/library${filtersToSearch(NO_FILTERS, { paper: selectedId })}`, { scroll: false });
  };

  const toggleFlag = (paper: LibraryPaper, flag: Flag) => toggle(paper.id, flag, paper[flagField[flag]]);

  const topTags = tags.slice(0, TAG_ROW_LIMIT);
  const toggleTag = (id: string) =>
    updateFilters({
      ...filters,
      tagIds: filters.tagIds.includes(id) ? filters.tagIds.filter((t) => t !== id) : [...filters.tagIds, id],
    });

  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-w-0 flex-1 overflow-y-auto px-5 pt-3.5 pb-6">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-body-sm">
          <Link href="/library" className="text-link hover:underline">
            Research Atlas
          </Link>
          <Icon name="chevron-right" size={12} className="text-fg-3" />
          <span aria-current="page" className="text-fg-2">
            Library
          </span>
        </nav>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <h1 className="text-page-title">Library</h1>
          <p className="text-body text-fg-3" aria-live="polite">
            {active
              ? `${visible.length} of ${papers.length} papers`
              : `${papers.length} ${papers.length === 1 ? "paper" : "papers"}`}
            {query ? ` · ranked by match for “${query}”` : " · sorted by last modified"}
            {searching && " · searching…"}
          </p>
          {active && (
            <button type="button" onClick={clearAll} className="text-body text-link hover:underline">
              Clear filters
            </button>
          )}
          <div className="flex-1" />
          <Button
            icon="download"
            disabled
            title="Library-wide Markdown/JSON export arrives with Import & export (M5). Export one paper from its entry page."
          >
            Export
          </Button>
          <AddPaperButton />
        </div>

        {papers.length > 0 && (
          <>
            <div className="mt-3">
              <FilterBar
                filters={filters}
                counts={counts}
                tags={tags}
                years={years}
                keyword={keyword}
                onKeywordChange={setKeyword}
                onChange={updateFilters}
              />
            </div>

            {tags.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="text-label text-fg-2">Filter by tag</span>
                {topTags.map((t) => (
                  <TagButton
                    key={t.id}
                    color={t.type.color}
                    typeName={t.type.name}
                    name={t.name}
                    count={t.count}
                    selected={filters.tagIds.includes(t.id)}
                    onClick={() => toggleTag(t.id)}
                  />
                ))}
                <Popover>
                  <PopoverTrigger className="flex items-center gap-[3px] text-body-sm text-link hover:underline">
                    All {tags.length} tags
                    <Icon name="chevron-down" size={12} />
                  </PopoverTrigger>
                  <TagFilterPanel
                    tags={tags}
                    selected={filters.tagIds}
                    onToggle={toggleTag}
                    onClear={() => updateFilters({ ...filters, tagIds: [] })}
                  />
                </Popover>
              </div>
            )}
          </>
        )}

        {papers.length === 0 ? (
          <div className="mt-6 flex flex-col items-center gap-2 border border-line bg-surface px-6 py-14 text-center">
            <Icon name="library" size={32} className="text-fg-3" />
            <p className="text-title">Your library is empty</p>
            <p className="max-w-[380px] text-body-sm text-fg-3">
              Add a paper from its DOI, PubMed ID, arXiv ID or link. You can add a cover image and tags as you go.
            </p>
            <Button variant="primary" icon="plus" onClick={openAddPaper} className="mt-2">
              Add your first paper
            </Button>
          </div>
        ) : visible.length === 0 ? (
          <div className="mt-6 flex flex-col items-center gap-2 border border-line bg-surface px-6 py-12 text-center">
            <Icon name="filter" size={32} className="text-fg-3" />
            <p className="text-title">No papers match these filters</p>
            <button type="button" onClick={clearAll} className="text-body-sm text-link hover:underline">
              Clear filters
            </button>
          </div>
        ) : (
          <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3" aria-label="Papers">
            {visible.map((paper) => (
              <li key={paper.id} className="flex">
                <div className="flex w-full flex-col [&>article]:flex-1">
                  <PaperTile
                    paper={paper}
                    selected={selected?.id === paper.id}
                    onSelect={() => select(paper.id)}
                    onOpen={() => router.push(`/papers/${paper.id}`)}
                    onToggleStar={() => toggleFlag(paper, "starred")}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="hidden w-[420px] shrink-0 border-l border-line lg:block">
        <DetailPanel
          paper={selected}
          tagTypes={tagTypes}
          onClose={() => {
            setPanelOpen(false);
            setSelectedId(null);
            syncUrl(filters, null);
          }}
          onToggleFlag={(flag) => selected && toggleFlag(selected, flag)}
          onDeleted={(id) => {
            setDeleted((ids) => new Set(ids).add(id));
            // The first visible paper becomes the selection, as when the Library opens.
            setSelectedId(null);
            syncUrl(filters, null);
            router.refresh();
          }}
        />
      </div>
    </div>
  );
}
