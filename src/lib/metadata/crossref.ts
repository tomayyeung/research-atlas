import type { Author } from "@/lib/format";
import { cleanText, dateFromParts, nullable, type PaperMetadata } from "./types";

type CrossrefDate = { "date-parts"?: (number | null)[][] };

export type CrossrefWork = {
  DOI?: string;
  URL?: string;
  title?: string[];
  author?: { given?: string; family?: string; name?: string }[];
  "container-title"?: string[];
  "short-container-title"?: string[];
  volume?: string;
  issue?: string;
  page?: string;
  published?: CrossrefDate;
  "published-print"?: CrossrefDate;
  "published-online"?: CrossrefDate;
  issued?: CrossrefDate;
  resource?: { primary?: { URL?: string } };
};

/** Map a Crossref /works/{doi} `message` to PaperMetadata. */
export function parseCrossrefWork(work: CrossrefWork): PaperMetadata {
  const authors: Author[] = (work.author ?? [])
    .map((a) =>
      a.family || a.given ? { given: nullable(a.given), family: nullable(a.family) } : { literal: nullable(a.name) },
    )
    .filter((a) => a.family || a.given || a.literal);

  const date =
    work.published?.["date-parts"]?.[0] ??
    work["published-print"]?.["date-parts"]?.[0] ??
    work["published-online"]?.["date-parts"]?.[0] ??
    work.issued?.["date-parts"]?.[0];

  return {
    title: cleanText(work.title?.[0]),
    authors,
    journal: nullable(work["container-title"]?.[0]) ?? nullable(work["short-container-title"]?.[0]),
    volume: nullable(work.volume),
    issue: nullable(work.issue),
    pages: nullable(work.page)?.replace(/-/g, "–") ?? null,
    ...dateFromParts(date ?? undefined),
    doi: work.DOI ? work.DOI.toLowerCase() : null,
    pmid: null,
    arxivId: null,
    sourceUrl: work.resource?.primary?.URL ?? work.URL ?? null,
  };
}

export async function fetchCrossref(doi: string, contactEmail?: string): Promise<PaperMetadata | null> {
  const url = new URL(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
  if (contactEmail) url.searchParams.set("mailto", contactEmail);

  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "ResearchAtlas/0.1 (metadata lookup)" },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Crossref responded ${res.status}`);
  const body = (await res.json()) as { message?: CrossrefWork };
  return body.message ? parseCrossrefWork(body.message) : null;
}
