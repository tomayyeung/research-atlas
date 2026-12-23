import type { Identifier } from "./types";

const DOI_PATTERN = /\b(10\.\d{4,9}\/[^\s"'<>]+)/i;
const ARXIV_NEW = /^(\d{4}\.\d{4,5})(v\d+)?$/i;
const ARXIV_OLD = /^([a-z-]+(?:\.[a-z]{2})?\/\d{7})(v\d+)?$/i;
/** arXiv's own DOIs ("10.48550/arXiv.2401.01234") are registered with DataCite, not Crossref. */
const ARXIV_DOI = /^10\.48550\/arxiv\.(.+)$/i;
/** bioRxiv / medRxiv DOIs: dated ("10.1101/2020.03.22.002386") or the older numeric form. */
const PREPRINT_DOI = /^(10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d{5,}|\d{5,}))(?:v\d+)?(?:[.+/].*)?$/i;
/** Elsevier PII, written "S0092-8674(23)00412-3" or "S0092867423004123". */
const PII_FORMATTED = /S\d{4}-\d{3}[\dX]\(\d{2}\)\d{5}-[\dX]/i;
const PII_COMPACT = /(?:(?<=PII)|(?<![A-Z\d]))S\d{7}[\dX]\d{7}[\dX](?![A-Z\d])/i;

/** Format suffixes publisher sites append to a DOI in their article URLs. */
const URL_DOI_EXTENSION =
  /(?:\.full(?:\.pdf)?|\.pdf|\.abstract|\.short|\.long|\.full-text|\.article-info|\.article-metrics|\.supplementary-material|\.figures-only|\.html?|\.xml|\.epub|\+html|;jsessionid=.*)$/i;
const URL_DOI_SEGMENT =
  /\/(?:abstract|full|fulltext|full-text|pdf|epdf|pdfdirect|pdfplus|references|citedby|suppinfo|figures|tables|metrics|summary|meta|html|xml|epub|(?:figures|tables)\/\d+)\/?$/i;

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Trim trailing punctuation that is almost never part of a DOI when pasted from text. */
export function normalizeDoi(raw: string): string {
  let doi = safeDecode(raw.trim());
  doi = doi.replace(/^doi:\s*/i, "");
  doi = doi.replace(/[.,;:]+$/, "");
  // Drop a trailing ")" only when unbalanced, e.g. "(see 10.1000/xyz)".
  while (doi.endsWith(")") && (doi.match(/\(/g)?.length ?? 0) < (doi.match(/\)/g)?.length ?? 0)) {
    doi = doi.slice(0, -1);
  }
  return doi.toLowerCase();
}

/**
 * Normalize a DOI and drop what is never part of one: bioRxiv/medRxiv version and format
 * suffixes ("…002386v3.full"), and, for DOIs taken out of a publisher URL (`fromUrl`), trailing
 * format extensions and path segments ("….pdf", "…/abstract").
 */
export function cleanDoi(raw: string, fromUrl = false): string {
  let doi = normalizeDoi(raw);
  if (fromUrl) {
    let previous = "";
    while (previous !== doi) {
      previous = doi;
      doi = doi.replace(/\/+$/, "").replace(URL_DOI_EXTENSION, "").replace(URL_DOI_SEGMENT, "");
    }
  }
  return doi.replace(PREPRINT_DOI, "$1");
}

/** The first DOI in a piece of text ("doi:10.…", "https://doi.org/10.…"), normalized; or null. */
export function extractDoi(text: string, fromUrl = false): string | null {
  const match = text.match(DOI_PATTERN);
  return match ? cleanDoi(match[1]!, fromUrl) : null;
}

/** arXiv ID ("2401.01234", "q-bio.GN/0601001") without its version, or null. */
export function parseArxivId(value: string): string | null {
  const candidate = value.trim().replace(/^arxiv:\s*/i, "");
  const match = candidate.match(ARXIV_NEW) ?? candidate.match(ARXIV_OLD);
  return match ? match[1]! : null;
}

/** A DOI as an identifier: arXiv's DataCite DOIs are looked up as arXiv IDs. */
function doiIdentifier(doi: string): Identifier {
  const arxiv = doi.match(ARXIV_DOI);
  const arxivId = arxiv ? parseArxivId(arxiv[1]!) : null;
  return arxivId ? { kind: "arxiv", value: arxivId } : { kind: "doi", value: doi };
}

function piiIdentifier(text: string): Identifier | null {
  const match = text.match(PII_FORMATTED) ?? text.match(PII_COMPACT);
  return match ? { kind: "pii", value: match[0].replace(/[-()]/g, "").toUpperCase() } : null;
}

/** A compact PII ("S0092867420302294") in its printed form ("S0092-8674(20)30229-4"). */
export function formatPii(pii: string): string {
  const m = pii.toUpperCase().match(/^S(\d{4})(\d{3}[\dX])(\d{2})(\d{5})([\dX])$/);
  return m ? `S${m[1]}-${m[2]}(${m[3]})${m[4]}-${m[5]}` : pii;
}

/** Identifiers that a link's host and path give away, without fetching the page. */
function identifierFromUrl(url: URL): Identifier | null {
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  const path = safeDecode(url.pathname);

  if (host === "doi.org" || host === "dx.doi.org") {
    const doi = extractDoi(path.replace(/^\//, ""));
    if (doi) return doiIdentifier(doi);
  }
  if (host === "pubmed.ncbi.nlm.nih.gov") {
    const m = path.match(/^\/(\d{1,9})\/?$/);
    if (m) return { kind: "pmid", value: m[1]! };
  }
  if (host === "ncbi.nlm.nih.gov" || host.endsWith(".ncbi.nlm.nih.gov")) {
    const pmc = path.match(/^\/(?:pmc\/)?articles\/(PMC\d{1,9})\b/i);
    if (pmc) return { kind: "pmcid", value: pmc[1]!.toUpperCase() };
    const m = path.match(/\/pubmed\/(\d{1,9})/);
    if (m) return { kind: "pmid", value: m[1]! };
  }
  if (host === "europepmc.org") {
    const pmc = path.match(/\/(PMC\d{1,9})\b/i);
    if (pmc) return { kind: "pmcid", value: pmc[1]!.toUpperCase() };
    const med = path.match(/^\/(?:article|abstract)\/MED\/(\d{1,9})\b/i);
    if (med) return { kind: "pmid", value: med[1]! };
  }
  if (host === "arxiv.org" || host === "export.arxiv.org") {
    const m = path.match(/^\/(?:abs|pdf|html)\/(.+?)(?:\.pdf)?\/?$/);
    const id = m ? parseArxivId(m[1]!) : null;
    if (id) return { kind: "arxiv", value: id };
  }
  // Nature Portfolio article IDs are the DOI suffix: nature.com/articles/s41586-020-2649-2.
  if (host === "nature.com") {
    const m = path.match(/^\/articles\/([a-z0-9][a-z0-9.-]*?)(?:\.pdf|\/(?:figures|tables)\/\d+)?\/?$/i);
    if (m) return { kind: "doi", value: `10.1038/${m[1]!.toLowerCase()}` };
  }
  // eLife: elifesciences.org/articles/83442 is 10.7554/eLife.83442.
  if (host === "elifesciences.org") {
    const m = path.match(/^\/articles\/(\d{4,6})(?:v\d+)?(?:[/.].*)?$/);
    if (m) return { kind: "doi", value: `10.7554/elife.${m[1]}` };
  }
  // bioRxiv / medRxiv PDF links that carry only the dated ID: …/2020.03.22.002386v3.full.pdf
  if (host === "biorxiv.org" || host === "medrxiv.org") {
    const m = path.match(/(?<![\d.])(\d{4}\.\d{2}\.\d{2}\.\d{6,})(?:v\d+)?/);
    if (m && !DOI_PATTERN.test(path)) return { kind: "doi", value: `10.1101/${m[1]}` };
  }

  // Many publisher URLs contain the DOI (…/doi/10.1002/…, …/doi/full/10.1016/…, ?id=10.1371/…).
  const inPath = extractDoi(path, true);
  if (inPath) return doiIdentifier(inPath);
  for (const value of url.searchParams.values()) {
    const inQuery = extractDoi(value, true);
    if (inQuery) return doiIdentifier(inQuery);
  }
  // Elsevier article pages (cell.com, sciencedirect.com, thelancet.com …) carry a PII instead.
  return piiIdentifier(path);
}

/**
 * Work out what kind of identifier the user pasted: DOI, PMID, PMCID, arXiv ID, Elsevier PII or
 * URL. URLs that embed one of those are resolved to it; other URLs stay URLs (their page is read
 * at lookup time). Returns null for empty or unrecognized input.
 */
export function parseIdentifier(input: string): Identifier | null {
  const value = input.trim();
  if (!value) return null;

  // Bare PubMed ID, optionally prefixed.
  const pmid = value.match(/^(?:pmid:?\s*)?(\d{1,9})$/i);
  if (pmid) return { kind: "pmid", value: pmid[1]! };

  // PubMed Central ID: "PMC7759461", "PMCID: PMC7759461".
  const pmcid = value.match(/^(?:pmcid:?\s*)?(PMC\d{1,9})$/i);
  if (pmcid) return { kind: "pmcid", value: pmcid[1]!.toUpperCase() };

  // arXiv: "arXiv:2401.12345v2", "2401.12345", "q-bio.GN/0601001"
  const arxiv = parseArxivId(value);
  if (arxiv) return { kind: "arxiv", value: arxiv };

  if (/^https?:\/\//i.test(value)) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    return identifierFromUrl(url) ?? { kind: "url", value: url.toString() };
  }

  const doi = extractDoi(value);
  if (doi) return doiIdentifier(doi);

  // Elsevier PII on its own: "S0092-8674(23)00412-3".
  const bare = value.replace(/^pii:?\s*/i, "");
  const pii = piiIdentifier(bare);
  if (pii && bare.replace(/[-()]/g, "").toUpperCase() === pii.value) return pii;

  return null;
}
