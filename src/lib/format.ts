/** Formatting helpers shared by server and client components. */

export type Author = { given?: string | null; family?: string | null; literal?: string | null };

export type DatePrecision = "year" | "month" | "day";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function asAuthors(value: unknown): Author[] {
  if (!Array.isArray(value)) return [];
  return value.filter((a): a is Author => Boolean(a) && typeof a === "object");
}

function initials(given: string): string {
  return given
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

/** "Jae-min Lee" */
export function authorFullName(a: Author): string {
  if (a.literal) return a.literal;
  return [a.given, a.family].filter(Boolean).join(" ");
}

/** "Lee J." */
export function authorShortName(a: Author): string {
  if (a.literal) return a.literal;
  if (!a.given) return a.family ?? "";
  return `${a.family ?? ""} ${initials(a.given)}.`.trim();
}

/** "Lee J., Okafor N., Brandt M., Castillo R., et al." */
export function formatAuthorsShort(authors: Author[], max = 4): string {
  if (authors.length === 0) return "Unknown authors";
  const names = authors.slice(0, max).map(authorShortName);
  return authors.length > max ? `${names.join(", ")}, et al.` : names.join(", ");
}

/** "Lee et al. 2023", "Lee & Okafor 2023", "Lee 2023" */
export function shortCitation(authors: Author[], year: number | null): string {
  const family = (a: Author | undefined) => a?.family || a?.literal || "Unknown";
  let who: string;
  if (authors.length === 0) who = "Unknown";
  else if (authors.length === 1) who = family(authors[0]);
  else if (authors.length === 2) who = `${family(authors[0])} & ${family(authors[1])}`;
  else who = `${family(authors[0])} et al.`;
  return year ? `${who} ${year}` : who;
}

export function yearOf(date: string | null | undefined): number | null {
  if (!date) return null;
  const y = Number.parseInt(date.slice(0, 4), 10);
  return Number.isFinite(y) ? y : null;
}

/** Dates stored as "YYYY-MM-DD" (Postgres date). Formatted without time-zone conversion. */
export function formatPublished(date: string | null | undefined, precision: DatePrecision = "day"): string {
  if (!date) return "—";
  const [y, m, d] = date.split("-").map((n) => Number.parseInt(n, 10));
  if (!y) return "—";
  if (precision === "year" || !m) return String(y);
  if (precision === "month" || !d) return `${MONTHS[m - 1]} ${y}`;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function hhmm(date: Date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** "10 Dec 2026, 10:42" (local time) */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${hhmm(date)}`;
}

/** "30 Oct 2026" (local time) */
export function formatDay(iso: string): string {
  const date = new Date(iso);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** Library tile: "Today 10:42", "2 Dec", "2 Dec 2025". */
export function formatModifiedShort(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (sameDay(date, now)) return `Today ${hhmm(date)}`;
  if (date.getFullYear() === now.getFullYear()) return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** Detail panel footer: "today, 10:42", "yesterday, 09:10", "2 Dec 2026, 10:42". */
export function formatModifiedLong(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (sameDay(date, now)) return `today, ${hhmm(date)}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return `yesterday, ${hhmm(date)}`;
  return formatDateTime(iso);
}

/** "2h ago", "3 days ago", "just now" */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return days === 1 ? "yesterday" : `${days} days ago`;
  return formatDay(iso);
}

/** "Cell · 186(12)" */
export function formatJournalVolume(journal: string | null, volume: string | null, issue: string | null): string {
  const vol = volume ? `${volume}${issue ? `(${issue})` : ""}` : issue ? `(${issue})` : "";
  return [journal, vol].filter(Boolean).join(" · ") || "—";
}

/** "2541–2558" */
export function formatPages(pages: string | null): string {
  if (!pages) return "—";
  return pages.replace(/\s*-+\s*/g, "–");
}

export function sourceHost(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function doiUrl(doi: string): string {
  return `https://doi.org/${doi}`;
}

export type CitationInput = {
  title: string;
  authors: Author[];
  journal: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  publishedOn: string | null;
  doi: string | null;
  pmid: string | null;
};

/**
 * Plain-text citation (AMA-like), e.g.
 * Lee J, Okafor N, Brandt M, et al. Genome-wide CRISPR screens… Cell. 2023;186(12):2541-2558. doi:10.1016/…
 */
export function formatCitation(c: CitationInput): string {
  const names = c.authors.map((a) =>
    a.literal ? a.literal : `${a.family ?? ""} ${a.given ? initials(a.given) : ""}`.trim(),
  );
  const authorPart =
    names.length > 6 ? `${names.slice(0, 3).join(", ")}, et al.` : names.length ? `${names.join(", ")}.` : "";
  const title = c.title.replace(/\.*$/, ".");
  const year = yearOf(c.publishedOn);
  let source = c.journal ? `${c.journal}.` : "";
  if (year) {
    source += ` ${year}`;
    if (c.volume) source += `;${c.volume}`;
    if (c.issue) source += `(${c.issue})`;
    if (c.pages) source += `:${c.pages.replace(/–/g, "-")}`;
    source += ".";
  }
  const ids = [c.doi ? `doi:${c.doi}` : null, c.pmid ? `PMID: ${c.pmid}` : null].filter(Boolean).join(". ");
  return [authorPart, title, source.trim(), ids ? `${ids}` : ""].filter(Boolean).join(" ").trim();
}

export function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}
