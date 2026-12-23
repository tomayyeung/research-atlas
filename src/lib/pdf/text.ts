/**
 * Pure helpers for PDF page text (no PDF.js imports, so they run in unit tests, on the server and in
 * the browser): joining PDF.js text items into lines and page text, finding section headings, and
 * picking the section a highlight belongs to.
 */

/** A section heading found on a page. x/y are the heading's top-left, normalized to 0..1. */
export type PageHeading = { label: string; x: number; y: number };

/** One line of a page: its text and where its first item starts (normalized 0..1, top-left). */
export type PageLine = { text: string; x: number; y: number };

/** Longest text stored per page (the database allows 200k; a real page is far shorter). */
export const MAX_PAGE_TEXT = 200_000;

/**
 * Common section names in research papers (lower case, without numbering or punctuation), mapped
 * to the label shown on highlight cards.
 */
const SECTION_NAMES: Record<string, string> = {
  abstract: "Abstract",
  summary: "Summary",
  highlights: "Highlights",
  "graphical abstract": "Graphical abstract",
  "in brief": "In brief",
  significance: "Significance",
  introduction: "Introduction",
  background: "Background",
  results: "Results",
  "results and discussion": "Results and discussion",
  discussion: "Discussion",
  conclusion: "Conclusion",
  conclusions: "Conclusions",
  "limitations of the study": "Limitations of the study",
  methods: "Methods",
  "materials and methods": "Materials and methods",
  "material and methods": "Materials and methods",
  "methods and materials": "Materials and methods",
  "method details": "Method details",
  "online methods": "Methods",
  "star methods": "STAR Methods",
  "experimental procedures": "Experimental procedures",
  "experimental section": "Experimental section",
  "key resources table": "Key resources table",
  "resource availability": "Resource availability",
  "quantification and statistical analysis": "Quantification and statistical analysis",
  "data availability": "Data availability",
  "data and code availability": "Data and code availability",
  "figure legends": "Figure legends",
  "supplementary information": "Supplementary information",
  "supplemental information": "Supplemental information",
  "supplementary materials": "Supplementary materials",
  acknowledgments: "Acknowledgments",
  acknowledgements: "Acknowledgments",
  "author contributions": "Author contributions",
  "declaration of interests": "Declaration of interests",
  "competing interests": "Competing interests",
  references: "References",
  bibliography: "References",
};

/** The section label for a line of text if it is a bare section heading ("2. Results", "METHODS"), else null. */
export function headingLabel(line: string): string | null {
  const text = line.replace(/\s+/g, " ").trim();
  if (text.length === 0 || text.length > 48) return null;
  const key = text
    // Leading numbering: "2.", "2.1", "II.", "A."
    .replace(/^(?:\d+(?:\.\d+)*\.?|[ivxlc]+\.|[a-h]\.)\s+/i, "")
    .replace(/[★*]/g, " ")
    .replace(/[.:]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return SECTION_NAMES[key] ?? null;
}

/** Collapse whitespace and undo end-of-line hyphenation ("stabil-\nization" → "stabilization"). */
export function joinLines(lines: string[]): string {
  return lines
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .reduce((text, line) => {
      if (!text) return line;
      // Only between lower-case letters, so "PINK1-\ndependent" and "Fig.-\n2" keep their hyphen.
      if (/[a-z]-$/.test(text) && /^[a-z]/.test(line)) return text.slice(0, -1) + line;
      return `${text} ${line}`;
    }, "")
    .slice(0, MAX_PAGE_TEXT);
}

/** Headings among a page's lines. */
export function findHeadings(lines: PageLine[]): PageHeading[] {
  const headings: PageHeading[] = [];
  for (const line of lines) {
    const label = headingLabel(line.text);
    if (label) headings.push({ label, x: round(line.x), y: round(line.y) });
  }
  return headings;
}

const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;

/**
 * Reading-order key of a point on a page. On two-column pages the left column is read first: points
 * in the left half sort before the right half, and within a column top to bottom. On single-column
 * pages it is simply top to bottom.
 */
function readingKey(x: number, y: number, twoColumn: boolean) {
  return twoColumn ? (x < 0.5 ? 0 : 1) + y : y;
}

/**
 * The section a point (page, x, y) falls in: the last heading before it, looking back across
 * earlier pages. `headings` maps page number → that page's headings. Pass `twoColumn` when the
 * page is laid out in two columns (the viewer can tell from the text layer).
 */
export function sectionAt(
  headings: ReadonlyMap<number, readonly PageHeading[]> | Record<number, readonly PageHeading[]>,
  page: number,
  x: number,
  y: number,
  options: { twoColumn?: boolean } = {},
): string | null {
  const twoColumn = options.twoColumn ?? false;
  const get = (p: number) =>
    (headings instanceof Map ? headings.get(p) : (headings as Record<number, readonly PageHeading[]>)[p]) ?? [];
  const key = (h: { x: number; y: number }) => readingKey(h.x, h.y, twoColumn);

  const here = key({ x, y });
  let best: PageHeading | null = null;
  for (const h of get(page)) {
    if (key(h) <= here + 0.005 && (!best || key(h) >= key(best))) best = h;
  }
  if (best) return best.label;

  const pages = (headings instanceof Map ? [...headings.keys()] : Object.keys(headings).map(Number))
    .filter((p) => p < page)
    .sort((a, b) => b - a);
  for (const p of pages) {
    const list = [...get(p)].sort((a, b) => key(a) - key(b));
    if (list.length) return list[list.length - 1].label;
  }
  return null;
}

/** Normalize text for matching a quote against page text: one space, straight quotes, no soft hyphens. */
export function normalizeForMatch(text: string): string {
  return text
    .replace(/\u00ad/g, "")
    .replace(/[\u2018\u2019\u201b]/g, "'")
    .replace(/[\u201c\u201d\u201f]/g, '"')
    .replace(/[\u2010\u2011\u2012\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** A search hit inside page text: the matched text with some context either side. */
export type TextSnippet = { before: string; match: string; after: string };

/** Up to `limit` snippets of `query` in `text` (case-insensitive), with ~`context` characters each side. */
export function snippets(
  text: string,
  query: string,
  limit = 3,
  context = 60,
): { count: number; items: TextSnippet[] } {
  const q = query.trim().toLowerCase();
  if (!q) return { count: 0, items: [] };
  const lower = text.toLowerCase();
  const items: TextSnippet[] = [];
  let count = 0;
  for (let at = lower.indexOf(q); at !== -1; at = lower.indexOf(q, at + q.length)) {
    count++;
    if (items.length < limit) {
      const start = Math.max(0, at - context);
      const end = Math.min(text.length, at + q.length + context);
      // Start and end on word boundaries where possible.
      const before = text.slice(start, at).replace(/^\S*\s/, start > 0 ? "" : "$&");
      const after = text.slice(at + q.length, end).replace(/\s\S*$/, end < text.length ? "" : "$&");
      items.push({
        before: (start > 0 ? "…" : "") + before,
        match: text.slice(at, at + q.length),
        after: after + (end < text.length ? "…" : ""),
      });
    }
  }
  return { count, items };
}
