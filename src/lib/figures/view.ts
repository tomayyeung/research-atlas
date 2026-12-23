import type {
  FigureFilters,
  FigureFinding,
  FigureItem,
  FigurePaper,
  FigureSource,
  FigureType,
  FindingFilter,
} from "./model";

/**
 * Figures page view helpers (brief §6.8): the URL state (Paper filter and selected figure), filter
 * button labels, paper search, the type list order and image URLs. Pure, so the client and the
 * unit tests share them.
 */

// ---------------------------------------------------------------------------
// URL
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A search param that should be an id: the id, or null when missing or malformed. */
export function idParam(value: string | string[] | undefined | null): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw && UUID.test(raw) ? raw.toLowerCase() : null;
}

/** `/figures?paper=…&figure=…` (either part only when set). */
export function figuresHref(state: { paper?: string | null; figure?: string | null } = {}): string {
  const params = new URLSearchParams();
  if (state.paper) params.set("paper", state.paper);
  if (state.figure) params.set("figure", state.figure);
  const query = params.toString();
  return `/figures${query ? `?${query}` : ""}`;
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

export function hasActiveFigureFilters(filters: FigureFilters): boolean {
  return Boolean(
    filters.query.trim() || filters.paperId || filters.typeId || filters.source || filters.finding.kind !== "any",
  );
}

/**
 * Drop filter values that no longer point anywhere (a deleted type, a finding that isn't in the
 * filtered paper's notes), so a stale filter can't hide everything.
 */
export function effectiveFigureFilters(
  filters: FigureFilters,
  papers: Pick<FigurePaper, "id" | "findings">[],
  types: Pick<FigureType, "id">[],
): FigureFilters {
  const paper = filters.paperId ? papers.find((p) => p.id === filters.paperId) : undefined;
  const typeOk = !filters.typeId || filters.typeId === "none" || types.some((t) => t.id === filters.typeId);
  const findingId = filters.finding.kind === "finding" ? filters.finding.id : null;
  const findingOk = !findingId || Boolean(paper?.findings.some((f) => f.id === findingId));
  if (typeOk && findingOk && (!filters.paperId || paper)) return filters;
  return {
    ...filters,
    paperId: paper ? filters.paperId : null,
    typeId: typeOk ? filters.typeId : null,
    finding: findingOk ? filters.finding : { kind: "any" },
  };
}

export function paperFilterLabel(paperId: string | null, papers: Pick<FigurePaper, "id" | "citation">[]): string {
  if (!paperId) return "Paper: All";
  return `Paper: ${papers.find((p) => p.id === paperId)?.citation ?? "All"}`;
}

export function typeFilterLabel(typeId: string | null, types: Pick<FigureType, "id" | "name">[]): string {
  if (!typeId) return "Type: All";
  if (typeId === "none") return "Type: No type";
  return `Type: ${types.find((t) => t.id === typeId)?.name ?? "All"}`;
}

export function findingFilterLabel(filter: FindingFilter, findings: Pick<FigureFinding, "id" | "label">[]): string {
  switch (filter.kind) {
    case "any":
      return "Finding: Any";
    case "linked":
      return "Finding: Linked";
    case "unlinked":
      return "Finding: Unlinked";
    case "finding":
      return `Finding: ${findings.find((f) => f.id === filter.id)?.label ?? "Any"}`;
  }
}

export function sourceFilterLabel(source: FigureSource | null): string {
  if (source === "main") return "Source: Main paper";
  if (source === "supplement") return "Source: Supplement";
  return "Source: All";
}

/** FindingFilter ⇄ a single menu value ("any", "linked", "unlinked", "finding:<id>"). */
export function findingFilterValue(filter: FindingFilter): string {
  return filter.kind === "finding" ? `finding:${filter.id}` : filter.kind;
}

export function parseFindingFilterValue(value: string): FindingFilter {
  if (value === "linked" || value === "unlinked") return { kind: value };
  if (value.startsWith("finding:") && value.length > 8) return { kind: "finding", id: value.slice(8) };
  return { kind: "any" };
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/** "F2 · Stabilization without damage" (the summary when the finding has no title). */
export function findingOptionLabel(finding: Pick<FigureFinding, "label" | "title" | "summary">): string {
  const text = finding.title.trim() || finding.summary.trim();
  return text ? `${finding.label} · ${text}` : finding.label;
}

/** "Lee et al. 2023 · Cell" */
export function paperLinkText(paper: Pick<FigurePaper, "citation" | "journal">): string {
  return [paper.citation, paper.journal?.trim()].filter(Boolean).join(" · ");
}

const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word of the query appears in the paper's citation, title or journal. */
export function matchesPaperQuery(paper: Pick<FigurePaper, "citation" | "title" | "journal">, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold([paper.citation, paper.title, paper.journal ?? ""].join(" \n "));
  return words.every((word) => haystack.includes(word));
}

/** Papers that have at least one figure, in the given order (plus `include`, if given). */
export function papersWithFigures<P extends Pick<FigurePaper, "id">>(
  papers: P[],
  figures: Pick<FigureItem, "paperId">[],
  include?: string | null,
): P[] {
  const ids = new Set(figures.map((f) => f.paperId));
  return papers.filter((p) => ids.has(p.id) || p.id === include);
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

/** A copy of `list` with the item at `from` moved to index `to` (both clamped). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item!);
  return next;
}

// ---------------------------------------------------------------------------
// Image URLs
// ---------------------------------------------------------------------------

type SignedToken = { path: string; iat: number | null; exp: number | null };

function parseSignedUrl(url: string): SignedToken | null {
  try {
    const parsed = new URL(url);
    const token = parsed.searchParams.get("token");
    if (!token) return null;
    const payload = token.split(".")[1];
    if (!payload) return null;
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "="))) as {
      iat?: unknown;
      exp?: unknown;
    };
    return {
      path: parsed.origin + parsed.pathname,
      iat: typeof claims.iat === "number" ? claims.iat : null,
      exp: typeof claims.exp === "number" ? claims.exp : null,
    };
  } catch {
    return null;
  }
}

/** Keep an earlier signed URL while it has at least this long left (seconds). */
const MIN_REMAINING_SECONDS = 15 * 60;

/**
 * The page re-signs every image URL on each server render (after every change), which would make
 * the browser download every figure again. Keep the URL the browser already has while it points at
 * the same file and stays valid for a while; `next` was signed just now, so its `iat` stands in for
 * the current time.
 */
export function stableSignedUrl(prev: string | null | undefined, next: string | null): string | null {
  if (!prev || !next || prev === next) return next;
  const a = parseSignedUrl(prev);
  const b = parseSignedUrl(next);
  if (!a || !b || a.path !== b.path || a.exp === null || b.iat === null) return next;
  return a.exp - b.iat >= MIN_REMAINING_SECONDS ? prev : next;
}

/** The signed URL with Supabase's `download` parameter, so the browser saves it as `filename`. */
export function figureDownloadUrl(url: string, filename: string): string {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("download", filename);
    return parsed.toString();
  } catch {
    return url;
  }
}

/** "Lee et al. 2023 - Fig 2B.png" (the extension from the stored file). */
export function figureFileName(
  figure: Pick<FigureItem, "label" | "title" | "url">,
  paper: Pick<FigurePaper, "citation"> | null,
): string {
  let extension = "png";
  try {
    const match = /\.(png|jpe?g|webp)$/i.exec(new URL(figure.url ?? "").pathname);
    if (match) extension = match[1]!.toLowerCase();
  } catch {
    // keep png
  }
  const name = [paper?.citation, figure.label?.trim() || figure.title.trim() || "Figure"]
    .filter(Boolean)
    .join(" - ")
    .replace(/[\\/:*?"<>|]+/g, "")
    .slice(0, 120);
  return `${name}.${extension}`;
}

// ---------------------------------------------------------------------------
// Optimistic changes
// ---------------------------------------------------------------------------

/** A change shown before the server confirms it (the page refreshes with the real data after). */
export type FigureChange =
  | { kind: "patch"; id: string; patch: Partial<Omit<FigureItem, "id" | "paperId">> }
  | { kind: "cover"; id: string; paperId: string; on: boolean }
  | { kind: "remove"; id: string };

export function applyFigureChange(figures: FigureItem[], change: FigureChange): FigureItem[] {
  switch (change.kind) {
    case "patch":
      return figures.map((f) => (f.id === change.id ? { ...f, ...change.patch } : f));
    case "cover":
      // Exactly one cover per paper: turning one on turns the paper's previous cover off.
      return figures.map((f) => {
        if (f.paperId !== change.paperId) return f;
        const isCover = f.id === change.id ? change.on : change.on ? false : f.isCover;
        return isCover === f.isCover ? f : { ...f, isCover };
      });
    case "remove":
      return figures.filter((f) => f.id !== change.id);
  }
}

/** Keep each figure's earlier image URL where `stableSignedUrl` allows (see there). */
export function withStableUrls(previous: FigureItem[], next: FigureItem[]): FigureItem[] {
  const urls = new Map(previous.map((f) => [f.id, f.url]));
  return next.map((f) => {
    const url = stableSignedUrl(urls.get(f.id), f.url);
    return url === f.url ? f : { ...f, url };
  });
}
