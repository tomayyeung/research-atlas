import type { Author } from "@/lib/format";
import { splitName } from "./arxiv";
import { extractDoi, parseArxivId } from "./identify";
import { dateFromParts, type Identifier, type PaperMetadata } from "./types";

/**
 * Reading an article's details from its landing page: the citation meta tags publishers add for
 * Google Scholar (citation_*), plus Dublin Core (dc.*) and PRISM (prism.*) equivalents. Pure
 * functions over HTML text; fetching lives in ./fetch-page.
 */

export type MetaTags = Map<string, string[]>;

// Latin-1 letters (U+00C0–U+00FF) in order, then other entities common in names and titles.
const LATIN1 =
  "Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml".split(
    " ",
  );
const ENTITIES: Record<string, string> = {
  ...Object.fromEntries(LATIN1.map((name, i) => [name, String.fromCodePoint(0xc0 + i)])),
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  middot: "·",
  shy: "",
  Scaron: "Š",
  scaron: "š",
  Zcaron: "Ž",
  zcaron: "ž",
  OElig: "Œ",
  oelig: "œ",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z\d]*);/gi, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? Number.parseInt(ref.slice(2), 16) : Number(ref.slice(1));
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[ref] ?? whole;
  });
}

/**
 * Page bytes to text, in the charset the Content-Type header or a <meta charset> declares
 * (UTF-8 otherwise).
 */
export function decodeHtml(bytes: Uint8Array, contentType?: string | null): string {
  const fromHeader = contentType?.match(/charset\s*=\s*["']?([\w.:-]+)/i)?.[1];
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  const fromMeta = head.match(/<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i)?.[1];
  for (const label of [fromHeader, fromMeta]) {
    if (!label) continue;
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      // Unknown label: try the next one.
    }
  }
  return new TextDecoder().decode(bytes);
}

/** Decode entities, strip inline markup and collapse whitespace. */
function tidy(value: string): string {
  return decodeEntities(value)
    .replace(/<\/?[a-z][a-z\d]*(?:\s[^<>]*)?\/?>/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Attribute values may not contain "<": every scan then stops at the next tag, which keeps
// malformed pages (unterminated quotes, comments, scripts) linear rather than quadratic.
const META_TAG = /<meta\b((?:[^<>"']|"[^<"]*"|'[^<']*')*)>/gi;
const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
const SCRIPT = /<script\b[^<>]*(?:>[\s\S]*?(?:<\/script\s*>|$)|$)/gi;
const ATTRIBUTE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** Every <meta name|property="…" content="…"> in the page, keyed by lower-cased name, in order. */
export function readMetaTags(html: string): MetaTags {
  const tags: MetaTags = new Map();
  const source = html.replace(COMMENT, "").replace(SCRIPT, "");
  for (const [, attributes] of source.matchAll(META_TAG)) {
    const attrs = new Map<string, string>();
    for (const [, name, dq, sq, bare] of attributes!.matchAll(ATTRIBUTE)) {
      attrs.set(name!.toLowerCase(), dq ?? sq ?? bare ?? "");
    }
    const key = (attrs.get("name") ?? attrs.get("property"))?.trim().toLowerCase();
    const content = attrs.get("content");
    if (!key || content === undefined) continue;
    const value = tidy(content);
    if (!value) continue;
    tags.set(key, [...(tags.get(key) ?? []), value]);
  }
  return tags;
}

/** The first value of the first of `names` that the page has. */
function first(tags: MetaTags, ...names: string[]): string | null {
  for (const name of names) {
    const value = tags.get(name)?.[0];
    if (value) return value;
  }
  return null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1 || undefined;

/**
 * Citation dates come as "2020/09/16", "2020-09-16T…", "2020/9", "2020", "16 September 2020",
 * "September 16, 2020" or "Sep 2020".
 */
export function parseCitationDate(value: string | null) {
  const text = value?.trim() ?? "";
  let m = text.match(/^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?(?:$|[T\s])/);
  if (m) return dateFromParts([Number(m[1]), m[2] ? Number(m[2]) : undefined, m[3] ? Number(m[3]) : undefined]);
  m = text.match(/^(\d{1,2})\s+([a-z]+)\.?,?\s+(\d{4})$/i);
  if (m) return dateFromParts([Number(m[3]), month(m[2]!), Number(m[1])]);
  m = text.match(/^([a-z]+)\.?\s+(?:(\d{1,2}),?\s+)?(\d{4})$/i);
  if (m) return dateFromParts([Number(m[3]), month(m[1]!), m[2] ? Number(m[2]) : undefined]);
  return dateFromParts(undefined);
}

const GROUP_NAME =
  /\b(consortium|collaboration|group|network|team|initiative|committee|society|association|investigators|project|alliance|organi[sz]ation|council|working)\b/i;

/** "Doe, Jane Q." or "Jane Q. Doe"; group authors stay whole. */
export function parseCitationAuthor(name: string): Author {
  const value = name.trim();
  if (GROUP_NAME.test(value)) return { literal: value };
  const comma = value.indexOf(",");
  if (comma > 0) {
    const family = value.slice(0, comma).trim();
    const given = value.slice(comma + 1).trim();
    return given ? { family, given } : { family, given: null };
  }
  return splitName(value);
}

function authorsFrom(tags: MetaTags): Author[] {
  const names = tags.get("citation_author") ?? first(tags, "citation_authors")?.split(";") ?? tags.get("dc.creator");
  return (names ?? []).filter((n) => n.trim()).map(parseCitationAuthor);
}

function pagesFrom(tags: MetaTags): string | null {
  const start = first(tags, "citation_firstpage", "prism.startingpage");
  const end = first(tags, "citation_lastpage", "prism.endingpage");
  if (start && end && end !== start) return `${start}–${end}`;
  return start ?? null;
}

function doiFrom(tags: MetaTags): string | null {
  for (const name of ["citation_doi", "prism.doi", "bepress_citation_doi", "dc.identifier.doi", "dc.identifier"]) {
    for (const value of tags.get(name) ?? []) {
      const doi = extractDoi(value);
      if (doi) return doi;
    }
  }
  return null;
}

export type ArticlePage = {
  /** The best identifier the page lists, to look the record up properly. */
  identifier: Identifier | null;
  /** Details from the page's own tags (null when it names no title). */
  metadata: PaperMetadata | null;
};

/** Read the identifiers and citation details from an article landing page. */
export function parseArticlePage(html: string, pageUrl: string): ArticlePage {
  const tags = readMetaTags(html);

  let doi = doiFrom(tags);
  const pmidTag = first(tags, "citation_pmid", "dc.identifier.pmid");
  const pmid = pmidTag && /^\d{1,9}$/.test(pmidTag) ? pmidTag : null;
  const arxivTag = first(tags, "citation_arxiv_id");
  let arxivId = arxivTag ? parseArxivId(arxivTag) : null;
  // arXiv's own DOIs are looked up on arXiv.
  const arxivDoi = doi?.match(/^10\.48550\/arxiv\.(.+)$/);
  if (arxivDoi) {
    arxivId ??= parseArxivId(arxivDoi[1]!);
    doi = null;
  }

  const identifier: Identifier | null = doi
    ? { kind: "doi", value: doi }
    : pmid
      ? { kind: "pmid", value: pmid }
      : arxivId
        ? { kind: "arxiv", value: arxivId }
        : null;

  const title = first(tags, "citation_title", "dc.title", "prism.title", "og:title");
  if (!title) return { identifier, metadata: null };

  return {
    identifier,
    metadata: {
      title,
      authors: authorsFrom(tags),
      journal: first(
        tags,
        "citation_journal_title",
        "prism.publicationname",
        "citation_conference_title",
        "citation_inbook_title",
        "citation_book_title",
        "citation_series_title",
      ),
      volume: first(tags, "citation_volume", "prism.volume"),
      issue: first(tags, "citation_issue", "prism.number", "prism.issueidentifier"),
      pages: pagesFrom(tags),
      ...parseCitationDate(
        first(
          tags,
          "citation_publication_date",
          "citation_date",
          "citation_online_date",
          "citation_cover_date",
          "prism.publicationdate",
          "prism.coverdate",
          "dc.date",
          "dc.date.issued",
          "article:published_time",
          "citation_year",
        ),
      ),
      doi,
      pmid,
      arxivId,
      sourceUrl: pageUrl,
    },
  };
}
