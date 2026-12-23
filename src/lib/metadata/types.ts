import type { Author, DatePrecision } from "@/lib/format";

/** Normalized bibliographic metadata, whatever the source. */
export type PaperMetadata = {
  title: string;
  authors: Author[];
  journal: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  publishedOn: string | null; // YYYY-MM-DD (missing parts filled with 01)
  publishedPrecision: DatePrecision;
  doi: string | null;
  pmid: string | null;
  arxivId: string | null;
  sourceUrl: string | null;
};

export type Identifier =
  | { kind: "doi"; value: string }
  | { kind: "pmid"; value: string }
  /** PubMed Central ID, "PMC7759461". */
  | { kind: "pmcid"; value: string }
  | { kind: "arxiv"; value: string }
  /** Elsevier publisher item identifier, compact form ("S0092867423004123"). */
  | { kind: "pii"; value: string }
  | { kind: "url"; value: string };

export type LookupResult =
  | { ok: true; metadata: PaperMetadata; source: "crossref" | "pubmed" | "arxiv" }
  | {
      ok: false;
      error: string;
      /** What was looked up; a pasted link is reported as `url` so it can be kept as the source. */
      identifier: Identifier | null;
      /**
       * Details read from the article page's own citation tags when no bibliographic record was
       * found (unverified; may be incomplete).
       */
      partial?: PaperMetadata;
    };

export function emptyMetadata(): PaperMetadata {
  return {
    title: "",
    authors: [],
    journal: null,
    volume: null,
    issue: null,
    pages: null,
    publishedOn: null,
    publishedPrecision: "day",
    doi: null,
    pmid: null,
    arxivId: null,
    sourceUrl: null,
  };
}

/** Build a date string from [year, month?, day?] parts. */
export function dateFromParts(parts: (number | undefined | null)[] | undefined): {
  publishedOn: string | null;
  publishedPrecision: DatePrecision;
} {
  const [y, m, d] = parts ?? [];
  if (!y || y < 1000 || y > 9999) return { publishedOn: null, publishedPrecision: "day" };
  const pad = (n: number) => String(n).padStart(2, "0");
  if (!m || m < 1 || m > 12) return { publishedOn: `${y}-01-01`, publishedPrecision: "year" };
  if (!d || d < 1 || d > 31) return { publishedOn: `${y}-${pad(m)}-01`, publishedPrecision: "month" };
  return { publishedOn: `${y}-${pad(m)}-${pad(d)}`, publishedPrecision: "day" };
}

/** Collapse whitespace and strip simple markup (Crossref titles may contain <i>, <sub> …). */
export function cleanText(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function nullable(value: string | null | undefined): string | null {
  const cleaned = cleanText(value);
  return cleaned === "" ? null : cleaned;
}
