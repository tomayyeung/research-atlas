import type { Author } from "@/lib/format";
import { cleanText, dateFromParts, nullable, type PaperMetadata } from "./types";

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

export type PubmedSummary = {
  uid?: string;
  title?: string;
  authors?: { name?: string; authtype?: string }[];
  source?: string;
  fulljournalname?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  pubdate?: string;
  sortpubdate?: string;
  articleids?: { idtype?: string; value?: string }[];
};

/** PubMed dates look like "2023 Jun 8", "2023 Jun", "2023", or "2023 Spring". */
export function parsePubmedDate(value: string | undefined) {
  if (!value) return dateFromParts(undefined);
  const [y, mon, d] = value.trim().split(/\s+/);
  const year = Number.parseInt(y ?? "", 10);
  const month = mon ? MONTHS[mon.slice(0, 3).toLowerCase()] : undefined;
  const day = d ? Number.parseInt(d, 10) : undefined;
  return dateFromParts([year, month, Number.isFinite(day) ? day : undefined]);
}

/** PubMed author names are "Family Initials" (e.g. "Lee J", "van der Berg AB"). */
export function parsePubmedAuthor(name: string): Author {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return { family: name.trim(), given: null };
  const last = parts[parts.length - 1]!;
  if (/^[A-Z]{1,4}$/.test(last)) {
    return { family: parts.slice(0, -1).join(" "), given: last.split("").join(" ") };
  }
  return { literal: name.trim() };
}

/** Map an E-utilities esummary (JSON) record to PaperMetadata. */
export function parsePubmedSummary(summary: PubmedSummary): PaperMetadata {
  const ids = summary.articleids ?? [];
  const doi = ids.find((id) => id.idtype === "doi")?.value ?? null;
  const pmid = summary.uid ?? ids.find((id) => id.idtype === "pubmed")?.value ?? null;

  return {
    title: cleanText(summary.title).replace(/\.$/, ""),
    authors: (summary.authors ?? [])
      .filter((a) => a.name && (a.authtype ?? "Author") === "Author")
      .map((a) => parsePubmedAuthor(a.name!)),
    journal: nullable(summary.source) ?? nullable(summary.fulljournalname),
    volume: nullable(summary.volume),
    issue: nullable(summary.issue),
    pages: nullable(summary.pages)?.replace(/-/g, "–") ?? null,
    ...parsePubmedDate(summary.pubdate),
    doi: doi ? doi.toLowerCase() : null,
    pmid,
    arxivId: null,
    sourceUrl: pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : null,
  };
}

export async function fetchPubmed(pmid: string): Promise<PaperMetadata | null> {
  const url = new URL("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi");
  url.searchParams.set("db", "pubmed");
  url.searchParams.set("id", pmid);
  url.searchParams.set("retmode", "json");
  url.searchParams.set("tool", "research-atlas");

  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`PubMed responded ${res.status}`);
  const body = (await res.json()) as { result?: Record<string, PubmedSummary & { error?: string }> };
  const record = body.result?.[pmid];
  if (!record || record.error) return null;
  return parsePubmedSummary(record);
}
