import type { Author } from "@/lib/format";
import { formatPii } from "./identify";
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

/** NCBI asks API clients to name themselves; the contact email is sent only when configured. */
function ncbiUrl(base: string, params: Record<string, string>, contactEmail?: string): URL {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set("tool", "research-atlas");
  if (contactEmail) url.searchParams.set("email", contactEmail);
  return url;
}

export async function fetchPubmed(pmid: string, contactEmail?: string): Promise<PaperMetadata | null> {
  const url = ncbiUrl(
    "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi",
    { db: "pubmed", id: pmid, retmode: "json" },
    contactEmail,
  );

  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`PubMed responded ${res.status}`);
  const body = (await res.json()) as { result?: Record<string, PubmedSummary & { error?: string }> };
  const record = body.result?.[pmid];
  if (!record || record.error) return null;
  return parsePubmedSummary(record);
}

/** The PMID from an esearch (JSON) response, only when exactly one record matched. */
export function parseEsearchPmid(body: unknown): string | null {
  const result = (body as { esearchresult?: { count?: string; idlist?: unknown[] } } | null)?.esearchresult;
  const ids = result?.idlist ?? [];
  if (Number(result?.count ?? ids.length) !== 1 || ids.length !== 1) return null;
  const id = String(ids[0]);
  return /^\d{1,9}$/.test(id) ? id : null;
}

/** The one PubMed record an esearch term matches (null for none or several). Short timeout. */
async function searchPmid(term: string, contactEmail?: string): Promise<string | null> {
  const url = ncbiUrl(
    "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi",
    { db: "pubmed", term, retmode: "json", retmax: "2" },
    contactEmail,
  );
  const res = await fetch(url, { signal: AbortSignal.timeout(4_000) });
  if (!res.ok) throw new Error(`PubMed search responded ${res.status}`);
  return parseEsearchPmid(await res.json());
}

/**
 * Find the PubMed record for a DOI (Crossref and arXiv don't carry PMIDs). Short timeout: this
 * only adds a detail to an otherwise complete record.
 */
export function searchPmidByDoi(doi: string, contactEmail?: string): Promise<string | null> {
  return searchPmid(`"${doi.replace(/"/g, "")}"[doi]`, contactEmail);
}

/** Find the PubMed record for an Elsevier PII; PubMed matches it only in its printed form. */
export function searchPmidByPii(pii: string, contactEmail?: string): Promise<string | null> {
  return searchPmid(`"${formatPii(pii)}"[aid]`, contactEmail);
}

export type PmcIds = { pmid: string | null; doi: string | null };

/** The PMID and DOI from a PMC ID Converter (JSON) response, or null when the ID is unknown. */
export function parseIdconv(body: unknown, pmcid: string): PmcIds | null {
  const records =
    (body as { records?: { pmcid?: string; pmid?: string | number; doi?: string; status?: string }[] } | null)
      ?.records ?? [];
  const record = records.find((r) => r.pmcid?.toUpperCase() === pmcid.toUpperCase()) ?? records[0];
  if (!record || record.status === "error") return null;
  const pmid = record.pmid === undefined || record.pmid === null ? null : String(record.pmid);
  const ids = {
    pmid: pmid && /^\d{1,9}$/.test(pmid) ? pmid : null,
    doi: record.doi ? record.doi.toLowerCase() : null,
  };
  return ids.pmid || ids.doi ? ids : null;
}

/** Resolve a PubMed Central ID ("PMC7759461") to its PMID and DOI with the PMC ID Converter. */
export async function convertPmcid(pmcid: string, contactEmail?: string): Promise<PmcIds | null> {
  const url = ncbiUrl(
    "https://pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/",
    { ids: pmcid, format: "json" },
    contactEmail,
  );
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`PMC ID Converter responded ${res.status}`);
  return parseIdconv(await res.json(), pmcid);
}
