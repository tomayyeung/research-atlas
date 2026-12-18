import type { PaperStatus, Tag } from "@/lib/domain";

/**
 * Library filter state, kept in the URL so filters survive reloads and the back button.
 *   ?flag=starred&tag=<id>&tag=<id>&from=2020&to=2023&status=complete&q=pink1&paper=<id>
 * Multiple tags narrow the results (a paper must have all selected tags); multiple statuses widen
 * them (any selected status).
 */

export type QuickFlag = "all" | "starred" | "recommended" | "my_research";

export type LibraryFilters = {
  flag: QuickFlag;
  tagIds: string[];
  yearFrom: number | null;
  yearTo: number | null;
  statuses: PaperStatus[];
};

export const NO_FILTERS: LibraryFilters = { flag: "all", tagIds: [], yearFrom: null, yearTo: null, statuses: [] };

type ParamSource = { get(key: string): string | null; getAll(key: string): string[] };

const FLAGS: QuickFlag[] = ["all", "starred", "recommended", "my_research"];
const STATUSES: PaperStatus[] = ["draft", "in_progress", "complete"];

function year(value: string | null): number | null {
  if (!value || !/^\d{4}$/.test(value)) return null;
  return Number(value);
}

export function parseFilters(params: ParamSource): LibraryFilters {
  const flag = params.get("flag") as QuickFlag | null;
  return {
    flag: flag && FLAGS.includes(flag) ? flag : "all",
    tagIds: [...new Set(params.getAll("tag").filter((t) => /^[0-9a-f-]{36}$/i.test(t)))],
    yearFrom: year(params.get("from")),
    yearTo: year(params.get("to")),
    statuses: [
      ...new Set(params.getAll("status").filter((s): s is PaperStatus => STATUSES.includes(s as PaperStatus))),
    ],
  };
}

export function filtersToSearch(filters: LibraryFilters, extra: { q?: string; paper?: string | null }): string {
  const params = new URLSearchParams();
  if (extra.q) params.set("q", extra.q);
  if (filters.flag !== "all") params.set("flag", filters.flag);
  for (const id of filters.tagIds) params.append("tag", id);
  if (filters.yearFrom) params.set("from", String(filters.yearFrom));
  if (filters.yearTo) params.set("to", String(filters.yearTo));
  for (const s of filters.statuses) params.append("status", s);
  if (extra.paper) params.set("paper", extra.paper);
  const search = params.toString();
  return search ? `?${search}` : "";
}

export function hasActiveFilters(filters: LibraryFilters, q = ""): boolean {
  return (
    filters.flag !== "all" ||
    filters.tagIds.length > 0 ||
    filters.yearFrom !== null ||
    filters.yearTo !== null ||
    filters.statuses.length > 0 ||
    q.trim() !== ""
  );
}

type FilterablePaper = {
  id: string;
  starred: boolean;
  recommended: boolean;
  myResearch: boolean;
  year: number | null;
  status: PaperStatus;
  tags: Tag[];
};

export function matchesFlag(paper: FilterablePaper, flag: QuickFlag): boolean {
  switch (flag) {
    case "all":
      return true;
    case "starred":
      return paper.starred;
    case "recommended":
      return paper.recommended;
    case "my_research":
      return paper.myResearch;
  }
}

/**
 * Apply filters. `searchMatches` is the ranked id list from full-text search (null when there is
 * no keyword); when present, results follow the search ranking instead of last-modified order.
 */
export function applyFilters<T extends FilterablePaper>(
  papers: T[],
  filters: LibraryFilters,
  searchMatches: string[] | null,
): T[] {
  let result = papers.filter((p) => {
    if (!matchesFlag(p, filters.flag)) return false;
    if (filters.statuses.length && !filters.statuses.includes(p.status)) return false;
    if (filters.yearFrom !== null && (p.year === null || p.year < filters.yearFrom)) return false;
    if (filters.yearTo !== null && (p.year === null || p.year > filters.yearTo)) return false;
    if (filters.tagIds.length) {
      const ids = new Set(p.tags.map((t) => t.id));
      if (!filters.tagIds.every((id) => ids.has(id))) return false;
    }
    return true;
  });

  if (searchMatches) {
    const rank = new Map(searchMatches.map((id, i) => [id, i]));
    result = result.filter((p) => rank.has(p.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  }
  return result;
}

/** Every tag used in the library with its paper count, most used first. */
export function tagUsage(papers: { tags: Tag[] }[]): (Tag & { count: number })[] {
  const counts = new Map<string, Tag & { count: number }>();
  for (const paper of papers) {
    for (const tag of paper.tags) {
      const entry = counts.get(tag.id);
      if (entry) entry.count += 1;
      else counts.set(tag.id, { ...tag, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
