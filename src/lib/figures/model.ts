/**
 * The Figures page's data shapes and pure helpers (brief §6.8). Shared by the server (data layer,
 * actions) and the client (filters, tiles, detail panel), so nothing here touches Supabase.
 */

export type FigureSource = "main" | "supplement";

/** A region captured from a PDF page, normalized to 0..1 of the page with a top-left origin. */
export type CaptureRect = { x: number; y: number; width: number; height: number };

export type FigureItem = {
  id: string;
  paperId: string;
  /** Signed URL (valid for an hour), or null if signing failed. */
  url: string | null;
  width: number | null;
  height: number | null;
  /** "Fig 2B" */
  label: string | null;
  /** Short title shown on tiles ("PINK1 builds up on healthy mitochondria"). */
  title: string;
  /** The full legend. */
  caption: string;
  interpretation: string;
  typeId: string | null;
  source: FigureSource;
  sourcePage: number | null;
  captureRect: CaptureRect | null;
  findingId: string | null;
  isCover: boolean;
  createdAt: string;
};

export type FigureFinding = {
  id: string;
  /** The Finding block's id in the notes doc (links are written there). */
  nodeId: string;
  /** "F2" */
  label: string;
  title: string;
  summary: string;
};

export type FigurePaper = {
  id: string;
  title: string;
  /** "Lee et al. 2023" */
  citation: string;
  journal: string | null;
  hasPdf: boolean;
  pdfPageCount: number | null;
  coverFigureId: string | null;
  hasNotes: boolean;
  findings: FigureFinding[];
  modifiedAt: string;
};

export type FigureType = { id: string; name: string; position: number };

export type FiguresPageData = { figures: FigureItem[]; papers: FigurePaper[]; types: FigureType[] };

export const MAX_FIGURE_LABEL = 50;
export const MAX_FIGURE_TITLE = 200;
export const MAX_FIGURE_CAPTION = 4000;
export const MAX_FIGURE_INTERPRETATION = 10000;
export const MAX_FIGURE_TYPE_NAME = 40;

// ---------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------

/** Page chip text: "p. 5", or "S p. 3" for a supplement page; null without a page. */
export function figurePageLabel(figure: Pick<FigureItem, "source" | "sourcePage">): string | null {
  if (!figure.sourcePage) return null;
  return figure.source === "supplement" ? `S p. ${figure.sourcePage}` : `p. ${figure.sourcePage}`;
}

/** Detail heading: "Fig 2B — PINK1 builds up on healthy mitochondria". */
export function figureHeading(figure: Pick<FigureItem, "label" | "title" | "caption">): string {
  const label = figure.label?.trim() ?? "";
  const title = figure.title.trim();
  if (label && title) return `${label} — ${title}`;
  return label || title || firstSentence(figure.caption) || "Untitled figure";
}

/** The line a tile shows under the label: the title, else the start of the caption. */
export function figureTileText(figure: Pick<FigureItem, "title" | "caption">): string {
  return figure.title.trim() || figure.caption.trim();
}

/** "Fig. 2B · page 5" / "Fig S4 · supplement page 4" / "Page 5" / "—". */
export function figureSourceText(figure: Pick<FigureItem, "label" | "source" | "sourcePage">): string {
  const label = figure.label?.trim().replace(/^Fig\s+/i, "Fig. ") ?? "";
  const page = figure.sourcePage
    ? `${figure.source === "supplement" ? "supplement page" : "page"} ${figure.sourcePage}`
    : figure.source === "supplement"
      ? "supplement"
      : "";
  const text = [label, page].filter(Boolean).join(" · ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "—";
}

/** "45 figures from 12 papers · 12 used as covers" */
export function figuresSummary(figures: FigureItem[]): string {
  const papers = new Set(figures.map((f) => f.paperId)).size;
  const covers = figures.filter((f) => f.isCover).length;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  return `${plural(figures.length, "figure")} from ${plural(papers, "paper")} · ${covers} used as ${covers === 1 ? "cover" : "covers"}`;
}

function firstSentence(text: string): string {
  const trimmed = text.trim();
  const match = /^(.{1,120}?[.;:])(\s|$)/.exec(trimmed);
  return match ? match[1]! : trimmed.slice(0, 120);
}

// ---------------------------------------------------------------------------
// Ordering
// ---------------------------------------------------------------------------

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Main-paper figures before supplement ones, then by label (Fig 2 < Fig 10), unlabeled last. */
export function compareFigures(a: FigureItem, b: FigureItem): number {
  if (a.source !== b.source) return a.source === "main" ? -1 : 1;
  const la = a.label?.trim() ?? "";
  const lb = b.label?.trim() ?? "";
  if (la && lb) {
    const byLabel = collator.compare(la, lb);
    if (byLabel !== 0) return byLabel;
  } else if (la || lb) {
    return la ? -1 : 1;
  }
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

export type FindingFilter =
  { kind: "any" } | { kind: "linked" } | { kind: "unlinked" } | { kind: "finding"; id: string };

export type FigureFilters = {
  /** Words to find in the label, title, caption or interpretation. */
  query: string;
  paperId: string | null;
  /** A type id, "none" for figures without a type, or null for all. */
  typeId: string | null;
  finding: FindingFilter;
  source: FigureSource | null;
};

export const NO_FIGURE_FILTERS: FigureFilters = {
  query: "",
  paperId: null,
  typeId: null,
  finding: { kind: "any" },
  source: null,
};

const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word of the query appears somewhere in the figure's text (case- and accent-insensitive). */
export function matchesFigureQuery(
  figure: Pick<FigureItem, "label" | "title" | "caption" | "interpretation">,
  query: string,
): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold([figure.label ?? "", figure.title, figure.caption, figure.interpretation].join(" \n "));
  return words.every((word) => haystack.includes(word));
}

export function filterFigures(figures: FigureItem[], filters: FigureFilters): FigureItem[] {
  return figures.filter((f) => {
    if (filters.paperId && f.paperId !== filters.paperId) return false;
    if (filters.typeId === "none" ? f.typeId !== null : filters.typeId && f.typeId !== filters.typeId) return false;
    if (filters.source && f.source !== filters.source) return false;
    switch (filters.finding.kind) {
      case "linked":
        if (!f.findingId) return false;
        break;
      case "unlinked":
        if (f.findingId) return false;
        break;
      case "finding":
        if (f.findingId !== filters.finding.id) return false;
        break;
    }
    return matchesFigureQuery(f, filters.query);
  });
}

/**
 * Group figures by paper for the "By paper" view. Papers keep the given order (the page passes
 * them most recently modified first, like the Library); papers without matching figures are left
 * out. Figures within a paper follow `compareFigures`.
 */
export function groupFiguresByPaper(
  figures: FigureItem[],
  papers: FigurePaper[],
): { paper: FigurePaper; figures: FigureItem[] }[] {
  const byPaper = new Map<string, FigureItem[]>();
  for (const f of figures) {
    const list = byPaper.get(f.paperId);
    if (list) list.push(f);
    else byPaper.set(f.paperId, [f]);
  }
  return papers
    .filter((p) => byPaper.has(p.id))
    .map((paper) => ({ paper, figures: [...byPaper.get(paper.id)!].sort(compareFigures) }));
}

/** The "All figures" grid: the same order as the grouped view, flattened. */
export function sortFiguresFlat(figures: FigureItem[], papers: FigurePaper[]): FigureItem[] {
  return groupFiguresByPaper(figures, papers).flatMap((g) => g.figures);
}
