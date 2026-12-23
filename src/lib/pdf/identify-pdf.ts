import { normalizeDoi } from "@/lib/metadata/identify";

/**
 * Working out which paper a PDF is from what is inside it (brief §6.3: add a paper from a PDF).
 * Pure, with no PDF.js import, so it runs in unit tests: the Add paper dialog reads the chosen PDF's
 * document info, XMP metadata and the text of its first two pages in the browser and passes them
 * here. A DOI or arXiv ID found there fills the Identifier box; otherwise the info Title, when it
 * looks like a real title, prefills the Title.
 */

/** What the dialog read from a PDF. */
export type PdfFacts = {
  /** The document info dictionary (Title, Subject, Keywords, Custom…) as PDF.js returns it. */
  info?: unknown;
  /** The raw XMP metadata packet, if the PDF has one. */
  xmp?: string | null;
  /** Text of the first pages in order, lines separated by "\n" (see textFromItems). */
  pages?: readonly string[];
  /** The file's name, so a Title that is only the filename isn't used. */
  filename?: string;
};

/** A DOI or arXiv ID (without version) and where it was found. */
export type PdfIdentifier = { kind: "doi" | "arxiv"; value: string; from: "metadata" | "text" };

export type PdfIdentity = {
  identifier: PdfIdentifier | null;
  /** The PDF's own title when it looks real: prefills Title if there's no identifier or its lookup fails. */
  title: string | null;
};

/** The pages of a PDF read for an identifier: the DOI is almost always on the first page. */
export const IDENTIFY_PAGES = 2;

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/**
 * A page's text from PDF.js text items: items on a line are joined as they are (PDF.js already puts
 * spaces where there are gaps), lines end with "\n".
 */
export function textFromItems(items: Iterable<unknown>): string {
  let text = "";
  for (const item of items) {
    if (!item || typeof item !== "object" || !("str" in item) || typeof item.str !== "string") continue;
    text += item.str;
    if ("hasEOL" in item && item.hasEOL) text += "\n";
  }
  return text;
}

/** Undo what typesetting does to identifiers: ligatures and full-width forms, hyphen look-alikes, invisible characters. */
export function cleanText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/[\u2010-\u2012\u2212]/g, "-");
}

// ---------------------------------------------------------------------------
// DOIs
// ---------------------------------------------------------------------------

/** A DOI in running text (Crossref's recommended character set), not preceded by a digit or dot. */
const DOI_IN_TEXT = /(?<![\d.])10\.\d{4,9}\/[-._;()/:a-z0-9]+/gi;
const DOI_CHARS = /^[-._;()/:a-z0-9]+/i;
/** Text just before a DOI that says it is one: "doi:", "DOI ", "https://doi.org/", "Digital Object Identifier". */
const DOI_LABEL = /(?:\bdoi(?:\.org)?|digital object identifier)\s*[:/=]?\s*$/i;

export type FoundDoi = { doi: string; labelled: boolean };

/** A plausible, normalized DOI or null. */
function cleanDoi(raw: string): string | null {
  const doi = normalizeDoi(raw);
  return /^10\.\d{4,9}\/[-._;()/:a-z0-9]*[a-z0-9]/.test(doi) ? doi : null;
}

/**
 * The rest of a DOI broken across lines. Only after a character URL line-breaking breaks at ("/",
 * "-", "_", "."), and only when the next line starts with something that looks like more of a DOI
 * (a digit in it; after a ".", digits first and no capitals, so "2023 The Authors" or a footnote
 * marker doesn't join on).
 */
function continuation(doi: string, rest: string): string {
  if (!rest.startsWith("\n")) return "";
  const token = rest.slice(1).match(DOI_CHARS)?.[0] ?? "";
  if (token.length < 2 || !/\d/.test(token)) return "";
  if (/[/_-]$/.test(doi)) return token;
  if (doi.endsWith(".") && /^\d[\d./_a-z-]*$/.test(token) && !/^(?:19|20)\d\d\W?$/.test(token)) return token;
  return "";
}

/** Every DOI in a piece of text, in order, each marked if a "doi:"-style label comes right before it. */
export function findDois(text: string): FoundDoi[] {
  const clean = cleanText(text);
  const found: FoundDoi[] = [];
  for (const match of clean.matchAll(DOI_IN_TEXT)) {
    const at = match.index;
    let raw = match[0];
    raw += continuation(raw, clean.slice(at + raw.length));
    const doi = cleanDoi(raw);
    if (!doi) continue;
    found.push({ doi, labelled: DOI_LABEL.test(clean.slice(Math.max(0, at - 40), at)) });
  }
  return found;
}

// ---------------------------------------------------------------------------
// arXiv IDs
// ---------------------------------------------------------------------------

/** An arXiv ID without its version, captured: "2101.01234" (not followed by more digits), "hep-th/9901001". */
const ARXIV_ID_CORE = String.raw`(\d{4}\.\d{4,5}(?!\d)|[a-z-]+(?:\.[a-z]{2})?\/\d{7}(?!\d))`;
const ARXIV_ID = String.raw`${ARXIV_ID_CORE}(?:v\d+)?`;
/** "arXiv:2101.01234v2", "arXiv: hep-th/9901001", "arxiv.org/abs/2101.01234". */
const ARXIV_IN_TEXT = new RegExp(String.raw`(?:\barxiv\s*:\s*|\barxiv\.org\/(?:abs|pdf)\/)${ARXIV_ID}`, "gi");
/**
 * arXiv's margin stamp on page 1: "arXiv:2101.01234v2 [cs.LG] 5 Feb 2021", or without the category
 * for old IDs ("arXiv:hep-th/9711200v3 22 Jan 1998"). The version and date are always there, which
 * tells it apart from a reference such as "arXiv:1706.03762 [cs.CL]" on the same page.
 */
const ARXIV_STAMP = new RegExp(
  String.raw`\barxiv\s*:\s*${ARXIV_ID_CORE}v\d+\s*(?:\[[a-z-]+(?:\.[a-z-]+)?\]\s*)?\d{1,2}\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(?:19|20)\d\d`,
  "i",
);

/** A new-style ID must have a real month (YYMM.NNNNN); old-style IDs pass. */
function validArxivId(id: string): boolean {
  const m = id.match(/^\d\d(\d\d)\.\d+$/);
  if (!m) return true;
  const month = Number(m[1]);
  return month >= 1 && month <= 12;
}

/** Every arXiv ID (without its version) written as "arXiv:…" or an arxiv.org link, in order. */
export function findArxivIds(text: string): string[] {
  const ids: string[] = [];
  for (const match of cleanText(text).matchAll(ARXIV_IN_TEXT)) {
    if (validArxivId(match[1]!)) ids.push(match[1]!);
  }
  return ids;
}

/** The arXiv ID in arXiv's own margin stamp ("arXiv:2101.01234v2 [cs.LG] …"), if the text has one. */
export function findArxivStamp(text: string): string | null {
  const id = cleanText(text).match(ARXIV_STAMP)?.[1];
  return id && validArxivId(id) ? id : null;
}

/** arXiv's own DOIs are registered with DataCite, not Crossref: look those papers up on arXiv. */
const ARXIV_DOI = new RegExp(String.raw`^10\.48550\/arxiv\.${ARXIV_ID}$`, "i");

/** A DOI as an identity: arXiv's DataCite DOIs (10.48550/arXiv.…) become arXiv IDs. */
function doiIdentity(doi: string, from: "metadata" | "text"): PdfIdentifier {
  const arxiv = doi.match(ARXIV_DOI)?.[1];
  if (arxiv && validArxivId(arxiv)) return { kind: "arxiv", value: arxiv, from };
  return { kind: "doi", value: doi, from };
}

// ---------------------------------------------------------------------------
// Metadata (document info and XMP)
// ---------------------------------------------------------------------------

function infoString(info: unknown, key: string): string | null {
  if (!info || typeof info !== "object") return null;
  const value = (info as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

/** Values of info entries whose key mentions a DOI, including PDF.js's Custom entries ("doi", "prism:doi"). */
function infoDoiEntries(info: unknown): string[] {
  if (!info || typeof info !== "object") return [];
  const entries = Object.entries(info as Record<string, unknown>);
  const custom = (info as { Custom?: unknown }).Custom;
  if (custom && typeof custom === "object") entries.push(...Object.entries(custom as Record<string, unknown>));
  return entries.filter(([key, value]) => /doi/i.test(key) && typeof value === "string").map(([, v]) => v as string);
}

/** A character reference's character; one out of Unicode's range (malformed XMP) is left as it was. */
function codePoint(ref: string, code: number): string {
  return code <= 0x10ffff ? String.fromCodePoint(code) : ref;
}

function decodeXml(text: string): string {
  return text
    .replace(/&#x([0-9a-f]{1,6});/gi, (ref, hex: string) => codePoint(ref, parseInt(hex, 16)))
    .replace(/&#(\d{1,7});/g, (ref, dec: string) => codePoint(ref, Number(dec)))
    .replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) =>
      name === "lt" ? "<" : name === "gt" ? ">" : name === "quot" ? '"' : name === "apos" ? "'" : "&",
    );
}

/** Text content of an XMP property, element or attribute form (namespace prefix and case ignored). */
function xmpValues(xmp: string, name: string): string[] {
  const values: string[] = [];
  const element = new RegExp(String.raw`<([\w-]+:${name})\b[^>]*>([\s\S]*?)<\/\1\s*>`, "gi");
  for (const m of xmp.matchAll(element)) values.push(decodeXml(m[2]!.replace(/<[^>]*>/g, " ")));
  const attribute = new RegExp(String.raw`\s[\w-]+:${name}\s*=\s*(["'])([^"']*)\1`, "gi");
  for (const m of xmp.matchAll(attribute)) values.push(decodeXml(m[2]!));
  return values.map((v) => v.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** A DOI or arXiv ID from the metadata: DOI fields first, then anywhere in Subject, Keywords or XMP. */
function metadataIdentity(info: unknown, xmp: string | null | undefined): PdfIdentifier | null {
  // A field named for a DOI (prism:doi, crossmark:DOI, a "doi" info entry): any DOI in it.
  for (const field of [...(xmp ? xmpValues(xmp, "doi") : []), ...infoDoiEntries(info)]) {
    const doi = findDois(field)[0];
    if (doi) return doiIdentity(doi.doi, "metadata");
  }
  // dc:identifier, prism:url: a labelled DOI ("doi:…", doi.org link) or a bare one as the whole value.
  for (const field of xmp ? [...xmpValues(xmp, "identifier"), ...xmpValues(xmp, "url")] : []) {
    const doi = findDois(field).find((d) => d.labelled || /^10\./.test(field));
    if (doi) return doiIdentity(doi.doi, "metadata");
  }
  const loose = [infoString(info, "Subject"), infoString(info, "Keywords"), xmp ? decodeXml(xmp) : null].filter(
    (v): v is string => !!v,
  );
  for (const text of loose) {
    const doi = findDois(text)[0];
    if (doi) return doiIdentity(doi.doi, "metadata");
  }
  for (const text of loose) {
    const arxiv = findArxivIds(text)[0];
    if (arxiv) return { kind: "arxiv", value: arxiv, from: "metadata" };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Title
// ---------------------------------------------------------------------------

/** Placeholder titles that tools write when the author set none. */
const PLACEHOLDER_TITLE =
  /^(?:untitled(?: document)?|no title|title|document|doc|paper|article|manuscript|main|draft|template|slide|presentation|powerpoint presentation|outline|layout|print|output|pdf|(?:accepted|author|submitted|revised) manuscript|(?:research|original|review) article|full paper)[\s\d-]*$/i;
const FILE_EXTENSION = /\.(?:pdf|docx?|dotx?|rtf|odt|tex|dvi|ps|eps|indd|qxd|qxp|txt|html?|xml|wpd|pptx?)\b/i;

/**
 * The title cleaned up if it reads like a paper's title, else null: not empty or a placeholder
 * ("Untitled", "Microsoft Word - …"), not a filename, file code or identifier.
 */
export function usableTitle(raw: unknown, filename?: string): string | null {
  if (typeof raw !== "string") return null;
  const title = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (title.length < 8 || title.length > 500) return null;
  if (title.split(" ").length < 2 || !/\p{L}{3}/u.test(title)) return null;
  if (PLACEHOLDER_TITLE.test(title)) return null;
  if (/^(?:microsoft\s+)?(?:word|powerpoint|excel)\s+-\s/i.test(title)) return null;
  if (/^latex with hyperref/i.test(title)) return null;
  if (FILE_EXTENSION.test(title) || /\w_\w/.test(title)) return null;
  // Page-range codes ("pone.0123456 1..12") and leading file or manuscript codes ("nature12345 1..8").
  if (/\d\.\.\d/.test(title) || /^[a-z]{1,12}[-_.]?\d{4,}\b/i.test(title)) return null;
  if (/^(?:doi\s*:|10\.\d{4,9}\/|pii\s*:?\s*s?\d|arxiv\s*:|https?:\/\/)/i.test(title)) return null;
  if (filename) {
    const plain = (s: string) =>
      s
        .replace(/\.[a-z0-9]{1,5}$/i, "")
        .replace(/[\s_-]+/g, " ")
        .trim()
        .toLowerCase();
    if (plain(title) === plain(filename)) return null;
  }
  return title;
}

/** The PDF's own title if usable: the info Title, else the XMP dc:title. */
export function pdfTitle(facts: Pick<PdfFacts, "info" | "xmp" | "filename">): string | null {
  const candidates = [infoString(facts.info, "Title"), ...(facts.xmp ? xmpValues(facts.xmp, "title") : [])];
  for (const candidate of candidates) {
    const title = usableTitle(candidate, facts.filename);
    if (title) return title;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Putting it together
// ---------------------------------------------------------------------------

/** Which paper a PDF is: its identifier (see findIdentifier) and its own title if usable. */
export function identifyPdf(facts: PdfFacts): PdfIdentity {
  return { identifier: findIdentifier(facts), title: pdfTitle(facts) };
}

/**
 * The PDF's DOI or arXiv ID, in order of trust: one in its metadata; arXiv's margin stamp on page 1;
 * a labelled DOI ("doi:…", "https://doi.org/…") on page 1, then page 2; an "arXiv:…" ID; any DOI.
 */
function findIdentifier(facts: PdfFacts): PdfIdentifier | null {
  const fromMetadata = metadataIdentity(facts.info, facts.xmp);
  if (fromMetadata) return fromMetadata;

  const pages = (facts.pages ?? []).slice(0, IDENTIFY_PAGES);
  const stamp = pages[0] ? findArxivStamp(pages[0]) : null;
  if (stamp) return { kind: "arxiv", value: stamp, from: "text" };

  const dois = pages.map(findDois);
  const labelled = dois.flat().find((d) => d.labelled);
  if (labelled) return doiIdentity(labelled.doi, "text");

  const arxiv = pages.flatMap(findArxivIds)[0];
  if (arxiv) return { kind: "arxiv", value: arxiv, from: "text" };

  const any = dois.flat()[0];
  return any ? doiIdentity(any.doi, "text") : null;
}

/** How the identifier goes into the Identifier box. */
export function identifierText(identity: PdfIdentifier): string {
  return identity.kind === "arxiv" ? `arXiv:${identity.value}` : identity.value;
}
