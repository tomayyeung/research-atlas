import "server-only";

import { cacheLife } from "next/cache";
import { fetchArxiv } from "./arxiv";
import { fetchCrossref, fetchCrossrefByPii } from "./crossref";
import { fetchArticlePage } from "./fetch-page";
import { parseIdentifier } from "./identify";
import { parseArticlePage } from "./page";
import { convertPmcid, fetchPubmed, searchPmidByDoi, searchPmidByPii } from "./pubmed";
import type { Identifier, LookupResult, PaperMetadata } from "./types";

export type { LookupResult, PaperMetadata } from "./types";

type Found = Extract<LookupResult, { ok: true }>;
type NotFound = Extract<LookupResult, { ok: false }>;

const contactEmail = () => process.env.METADATA_CONTACT_EMAIL?.trim() || undefined;

const LINK_FALLBACK =
  "This link doesn't contain a DOI, PMID or arXiv ID. Fill in the details by hand; the link is kept as the source.";

/** Merge two records, preferring non-empty values from `primary`. */
function merge(primary: PaperMetadata, secondary: PaperMetadata): PaperMetadata {
  return {
    title: primary.title || secondary.title,
    authors: primary.authors.length >= secondary.authors.length ? primary.authors : secondary.authors,
    journal: primary.journal ?? secondary.journal,
    volume: primary.volume ?? secondary.volume,
    issue: primary.issue ?? secondary.issue,
    pages: primary.pages ?? secondary.pages,
    publishedOn: primary.publishedOn ?? secondary.publishedOn,
    publishedPrecision: primary.publishedOn ? primary.publishedPrecision : secondary.publishedPrecision,
    doi: primary.doi ?? secondary.doi,
    pmid: primary.pmid ?? secondary.pmid,
    arxivId: primary.arxivId ?? secondary.arxivId,
    sourceUrl: primary.sourceUrl ?? secondary.sourceUrl,
  };
}

async function byPmid(pmid: string): Promise<Found | null> {
  const pubmed = await fetchPubmed(pmid, contactEmail());
  if (!pubmed) return null;
  // PubMed only gives initials; Crossref usually has full author names.
  if (pubmed.doi) {
    const crossref = await fetchCrossref(pubmed.doi, contactEmail()).catch(() => null);
    if (crossref) return { ok: true, metadata: merge({ ...crossref, pmid: pubmed.pmid }, pubmed), source: "pubmed" };
  }
  return { ok: true, metadata: pubmed, source: "pubmed" };
}

async function resolveIdentifier(identifier: Identifier): Promise<LookupResult> {
  const notFound = (error: string): NotFound => ({ ok: false, error, identifier });
  switch (identifier.kind) {
    case "doi": {
      const metadata = await fetchCrossref(identifier.value, contactEmail());
      return metadata ? { ok: true, metadata, source: "crossref" } : notFound("No record found for this DOI.");
    }
    case "pmid":
      return (await byPmid(identifier.value)) ?? notFound("No PubMed record found for this PMID.");
    case "pmcid": {
      const ids = await convertPmcid(identifier.value, contactEmail());
      const viaPmid = ids?.pmid ? await byPmid(ids.pmid) : null;
      if (viaPmid) return viaPmid;
      const crossref = ids?.doi ? await fetchCrossref(ids.doi, contactEmail()) : null;
      if (crossref) return { ok: true, metadata: { ...crossref, pmid: ids?.pmid ?? null }, source: "crossref" };
      return notFound("No PubMed Central record found for this ID.");
    }
    case "arxiv": {
      const metadata = await fetchArxiv(identifier.value);
      return metadata ? { ok: true, metadata, source: "arxiv" } : notFound("No arXiv record found for this ID.");
    }
    case "pii": {
      // PubMed answers in well under a second; Crossref's alternative-ID search often takes 5–15 s,
      // so it is only the fallback (for Elsevier journals PubMed doesn't index).
      const pmid = await searchPmidByPii(identifier.value, contactEmail()).catch(() => null);
      const viaPmid = pmid ? await byPmid(pmid).catch(() => null) : null;
      if (viaPmid) return viaPmid;
      const metadata = await fetchCrossrefByPii(identifier.value, contactEmail());
      return metadata
        ? { ok: true, metadata, source: "crossref" }
        : notFound("No record found for this Elsevier article ID (PII).");
    }
    case "url":
      return notFound(LINK_FALLBACK);
  }
}

/**
 * Cached per identifier: lookups are public bibliographic data, identical for every user, so the
 * cache key (the identifier) contains nothing personal. Records keep for days; misses for hours
 * (a new paper may not be registered yet). Network failures throw, and thrown errors are not
 * cached, so a timeout doesn't stick.
 */
async function lookupIdentifier(identifier: Identifier): Promise<LookupResult> {
  "use cache";
  const result = await resolveIdentifier(identifier);
  if (result.ok) cacheLife("days");
  else cacheLife("hours");
  return result;
}

/** The PubMed ID for a DOI, cached like the lookups (failures throw and aren't cached). */
async function findPmid(doi: string): Promise<string | null> {
  "use cache";
  const pmid = await searchPmidByDoi(doi, contactEmail());
  if (pmid) cacheLife("days");
  else cacheLife("hours");
  return pmid;
}

/** Fill in the PMID that Crossref and arXiv records lack. Best-effort: never fails the lookup. */
async function withPmid(result: Found): Promise<Found> {
  const { doi, pmid } = result.metadata;
  if (pmid || !doi) return result;
  const found = await findPmid(doi).catch(() => null);
  return found ? { ...result, metadata: { ...result.metadata, pmid: found } } : result;
}

/** Links worth reading when the identifier in (or behind) them found nothing. */
function pageToRead(identifier: Identifier, link: string | null): string | null {
  // PubMed, PMC and arXiv are the registries themselves: their pages add nothing.
  if (identifier.kind === "pmid" || identifier.kind === "pmcid" || identifier.kind === "arxiv") return null;
  if (link) return link;
  // A DOI Crossref doesn't know (DataCite, mEDRA …): its landing page may still carry the details.
  if (identifier.kind === "doi")
    return `https://doi.org/${identifier.value.split("/").map(encodeURIComponent).join("/")}`;
  return null;
}

/**
 * Read an article page for the identifiers it lists (citation_doi, citation_pmid …) and look
 * those up; failing that, keep the page's own citation details as a partial record. Not cached:
 * the link is whatever the user pasted.
 */
async function lookupFromPage(
  link: string,
  tried: Identifier,
): Promise<{ found: Found | null; failure: NotFound | null; partial: PaperMetadata | null }> {
  const page = await fetchArticlePage(link);
  if (!page) return { found: null, failure: null, partial: null };
  const { identifier, metadata } = parseArticlePage(page.html, link);
  let failure: NotFound | null = null;
  if (identifier && !(identifier.kind === tried.kind && identifier.value === tried.value)) {
    // With the page's own details in hand, a lookup service being down isn't fatal.
    const result = await lookupIdentifier(identifier).catch((err: unknown) => {
      if (metadata) return null;
      throw err;
    });
    if (result?.ok) return { found: result, failure: null, partial: null };
    failure = result;
  }
  return { found: null, failure, partial: metadata };
}

export async function lookupMetadata(input: string): Promise<LookupResult> {
  const identifier = parseIdentifier(input);
  if (!identifier) {
    return { ok: false, error: "Enter a DOI (10.…), PubMed ID, arXiv ID or article URL.", identifier: null };
  }
  const value = input.trim();
  const link = identifier.kind === "url" ? identifier.value : /^https?:\/\//i.test(value) ? new URL(value).href : null;
  // A pasted link is reported back as a URL so the form keeps it as the source.
  const reportAs: Identifier = link ? { kind: "url", value: link } : identifier;

  try {
    const direct = identifier.kind === "url" ? null : await lookupIdentifier(identifier);
    if (direct?.ok) return await withPmid(direct);

    const page = pageToRead(identifier, link);
    const fromPage = page ? await lookupFromPage(page, identifier) : null;
    if (fromPage?.found) return await withPmid(fromPage.found);

    return {
      ok: false,
      error: (fromPage?.failure ?? direct)?.error ?? LINK_FALLBACK,
      identifier: reportAs,
      ...(fromPage?.partial ? { partial: fromPage.partial } : {}),
    };
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    const message = timedOut ? "The lookup timed out." : "The lookup service is unavailable.";
    return { ok: false, error: `${message} Try again, or fill in the details by hand.`, identifier: reportAs };
  }
}
