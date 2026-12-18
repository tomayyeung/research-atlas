import type { Identifier } from "./types";

const DOI_PATTERN = /\b(10\.\d{4,9}\/[^\s"'<>]+)/i;
const ARXIV_NEW = /^(\d{4}\.\d{4,5})(v\d+)?$/i;
const ARXIV_OLD = /^([a-z-]+(?:\.[a-z]{2})?\/\d{7})(v\d+)?$/i;

/** Trim trailing punctuation that is almost never part of a DOI when pasted from text. */
export function normalizeDoi(raw: string): string {
  let doi = decodeURIComponent(raw.trim());
  doi = doi.replace(/^doi:\s*/i, "");
  doi = doi.replace(/[.,;:]+$/, "");
  // Drop a trailing ")" only when unbalanced, e.g. "(see 10.1000/xyz)".
  while (doi.endsWith(")") && (doi.match(/\(/g)?.length ?? 0) < (doi.match(/\)/g)?.length ?? 0)) {
    doi = doi.slice(0, -1);
  }
  return doi.toLowerCase();
}

/**
 * Work out what kind of identifier the user pasted: DOI, PMID, arXiv ID or URL.
 * URLs that embed a DOI, PubMed ID or arXiv ID are resolved to that identifier.
 * Returns null for empty or unrecognized input.
 */
export function parseIdentifier(input: string): Identifier | null {
  const value = input.trim();
  if (!value) return null;

  // Bare PubMed ID, optionally prefixed.
  const pmid = value.match(/^(?:pmid:?\s*)?(\d{1,9})$/i);
  if (pmid) return { kind: "pmid", value: pmid[1]! };

  // arXiv: "arXiv:2401.12345v2", "2401.12345", "q-bio.GN/0601001"
  const arxivCandidate = value.replace(/^arxiv:\s*/i, "");
  const arxiv = arxivCandidate.match(ARXIV_NEW) ?? arxivCandidate.match(ARXIV_OLD);
  if (arxiv) return { kind: "arxiv", value: arxiv[1]! };

  if (/^https?:\/\//i.test(value)) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    const host = url.hostname.replace(/^www\./, "").toLowerCase();

    if (host === "doi.org" || host === "dx.doi.org") {
      const doi = url.pathname.replace(/^\//, "");
      if (DOI_PATTERN.test(doi)) return { kind: "doi", value: normalizeDoi(doi) };
    }
    if (host === "pubmed.ncbi.nlm.nih.gov") {
      const m = url.pathname.match(/^\/(\d{1,9})\/?$/);
      if (m) return { kind: "pmid", value: m[1]! };
    }
    if (host.endsWith("ncbi.nlm.nih.gov")) {
      const m = url.pathname.match(/\/pubmed\/(\d{1,9})/);
      if (m) return { kind: "pmid", value: m[1]! };
    }
    if (host === "arxiv.org" || host === "export.arxiv.org") {
      const m = url.pathname.match(/^\/(?:abs|pdf)\/(.+?)(?:\.pdf)?\/?$/);
      if (m) {
        const id = m[1]!.match(ARXIV_NEW) ?? m[1]!.match(ARXIV_OLD);
        if (id) return { kind: "arxiv", value: id[1]! };
      }
    }
    // Many publisher URLs contain the DOI (…/doi/10.1002/…, …/doi/full/10.1016/…).
    const embedded = decodeURIComponent(url.pathname + url.search).match(DOI_PATTERN);
    if (embedded) return { kind: "doi", value: normalizeDoi(embedded[1]!) };

    return { kind: "url", value: url.toString() };
  }

  const doi = value.match(DOI_PATTERN);
  if (doi) return { kind: "doi", value: normalizeDoi(doi[1]!) };

  return null;
}
