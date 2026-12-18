import "server-only";

import { cacheLife } from "next/cache";
import { fetchArxiv } from "./arxiv";
import { fetchCrossref } from "./crossref";
import { parseIdentifier } from "./identify";
import { fetchPubmed } from "./pubmed";
import type { Identifier, LookupResult, PaperMetadata } from "./types";

export type { LookupResult, PaperMetadata } from "./types";

const contactEmail = () => process.env.METADATA_CONTACT_EMAIL?.trim() || undefined;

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

/**
 * Cached per identifier for a day: lookups are public bibliographic data, identical for every
 * user, so the cache key (the identifier) contains nothing personal. Network failures throw, and
 * thrown errors are not cached, so a timeout doesn't stick.
 */
async function lookupIdentifier(identifier: Identifier): Promise<LookupResult> {
  "use cache";
  cacheLife("days");

  switch (identifier.kind) {
    case "doi": {
      const metadata = await fetchCrossref(identifier.value, contactEmail());
      return metadata
        ? { ok: true, metadata, source: "crossref" }
        : { ok: false, error: "No record found for this DOI.", identifier };
    }
    case "pmid": {
      const pubmed = await fetchPubmed(identifier.value);
      if (!pubmed) return { ok: false, error: "No PubMed record found for this PMID.", identifier };
      // PubMed only gives initials; Crossref usually has full author names.
      if (pubmed.doi) {
        const crossref = await fetchCrossref(pubmed.doi, contactEmail()).catch(() => null);
        if (crossref)
          return { ok: true, metadata: merge({ ...crossref, pmid: pubmed.pmid }, pubmed), source: "pubmed" };
      }
      return { ok: true, metadata: pubmed, source: "pubmed" };
    }
    case "arxiv": {
      const metadata = await fetchArxiv(identifier.value);
      return metadata
        ? { ok: true, metadata, source: "arxiv" }
        : { ok: false, error: "No arXiv record found for this ID.", identifier };
    }
    case "url":
      return {
        ok: false,
        error:
          "This link doesn't contain a DOI, PMID or arXiv ID. Fill in the details by hand; the link is kept as the source.",
        identifier,
      };
  }
}

export async function lookupMetadata(input: string): Promise<LookupResult> {
  const identifier = parseIdentifier(input);
  if (!identifier) {
    return { ok: false, error: "Enter a DOI (10.…), PubMed ID, arXiv ID or article URL.", identifier: null };
  }
  try {
    return await lookupIdentifier(identifier);
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    const message = timedOut ? "The lookup timed out." : "The lookup service is unavailable.";
    return { ok: false, error: `${message} Try again, or fill in the details by hand.`, identifier };
  }
}
