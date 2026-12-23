import { z } from "zod";
import { authorsToText, textToAuthors } from "@/lib/authors-text";
import { doiUrl, type Author, type DatePrecision } from "@/lib/format";
import { normalizeDoi, parseArxivId } from "@/lib/metadata/identify";
import type { LookupResult } from "@/lib/metadata/types";

/**
 * A paper's bibliographic details as Add paper and Edit details enter them: the form's text fields,
 * and the validation and normalization shared by createPaper and updatePaperDetails (also run in
 * the browser first, so mistakes show next to their field without a round trip).
 */

export const DETAIL_FIELDS = [
  "title",
  "authors",
  "journal",
  "volume",
  "issue",
  "pages",
  "publishedOn",
  "doi",
  "pmid",
  "arxivId",
  "sourceUrl",
] as const;

export type DetailField = (typeof DETAIL_FIELDS)[number];
export type DetailErrors = Partial<Record<DetailField, string>>;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const DATE_SHAPE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;
/** "10." + registrant code + "/" + suffix (https://www.doi.org/the-identifier/resources/handbook). */
const DOI_SHAPE = /^10\.\d{4,9}(?:\.\d+)*\/\S+$/;
const DOI_RESOLVER = /^(?:https?:\/\/)?(?:(?:dx|www)\.)?doi\.org\//i;

/** Trimmed text, or null when empty. */
const optionalText = (label: string, max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || v.length <= max, `${label} is limited to ${max} characters.`);

/** False for dates that match the shape but don't exist (2023-02-30, month 13). */
function isRealDate(value: string): boolean {
  const [, y, m, d] = value.match(DATE_SHAPE) ?? [];
  if (!y) return false;
  const month = m ? Number(m) : 1;
  const day = d ? Number(d) : 1;
  if (Number(y) < 1 || month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(Number(y), month, 0)).getUTCDate();
}

/** The stored date and its precision: "2023" is 2023-01-01 (year), "2023-06" is 2023-06-01 (month). */
export function parsePublished(value: string): { on: string | null; precision: DatePrecision } {
  const [, y, m, d] = value.match(DATE_SHAPE) ?? [];
  if (!y) return { on: null, precision: "day" };
  if (!m) return { on: `${y}-01-01`, precision: "year" };
  if (!d) return { on: `${y}-${m}-01`, precision: "month" };
  return { on: value, precision: "day" };
}

const authorName = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || v.length <= max, `Author names are limited to ${max} characters.`);

export const paperDetailsSchema = z.object({
  title: z
    .string("A title is required.")
    .trim()
    .min(1, "A title is required.")
    .max(1000, "Titles are limited to 1000 characters."),
  authors: z
    .array(z.object({ given: authorName(200), family: authorName(200), literal: authorName(400) }))
    .max(500, "Up to 500 authors can be listed.")
    .transform((list): Author[] => list.filter((a) => a.family || a.given || a.literal)),
  journal: optionalText("The journal", 500),
  volume: optionalText("The volume", 50),
  issue: optionalText("The issue", 50),
  pages: optionalText("Pages", 50),
  publishedOn: z
    .string()
    .nullish()
    .transform((v) => v?.trim() ?? "")
    .refine((v) => v === "" || DATE_SHAPE.test(v), "Use YYYY, YYYY-MM or YYYY-MM-DD for the published date.")
    .refine((v) => v === "" || !DATE_SHAPE.test(v) || isRealDate(v), "That date doesn’t exist.")
    .transform(parsePublished),
  doi: z
    .string()
    .nullish()
    // Accept a pasted doi.org link or "doi:" prefix; stored lower case like every DOI in the app.
    .transform((v) => (v?.trim() ? normalizeDoi(v.trim().replace(DOI_RESOLVER, "")) : null))
    .refine((v) => v === null || DOI_SHAPE.test(v), "Enter a DOI like 10.1016/j.cell.2023.04.112.")
    .refine((v) => v === null || v.length <= 300, "DOIs are limited to 300 characters."),
  pmid: z
    .string()
    .nullish()
    .transform((v) => v?.trim().replace(/^pmid:\s*/i, "") || null)
    .refine((v) => v === null || /^\d{1,10}$/.test(v), "A PMID is a number of up to 10 digits."),
  arxivId: z
    .string()
    .nullish()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || parseArxivId(v) !== null, "Enter an arXiv ID like 2401.01234.")
    // Without "arXiv:" or a version suffix, as lookups store it.
    .transform((v) => (v === null ? null : parseArxivId(v))),
  sourceUrl: z
    .string()
    .nullish()
    .transform((v) => v?.trim() || null)
    .refine(
      (v) => v === null || (/^https?:\/\//i.test(v) && URL.canParse(v)),
      "The source link must start with http:// or https://",
    )
    .refine((v) => v === null || v.length <= 2000, "Links are limited to 2000 characters."),
});

export type PaperDetailsInput = z.input<typeof paperDetailsSchema>;
export type PaperDetails = z.output<typeof paperDetailsSchema>;

export type DetailsCheck =
  { ok: true; details: PaperDetails } | { ok: false; error: string; field: DetailField | null; errors: DetailErrors };

const isDetailField = (key: unknown): key is DetailField => DETAIL_FIELDS.includes(key as DetailField);

/** Map validation issues to their fields (the first message per field). */
export function detailErrors(error: z.ZodError): { field: DetailField | null; errors: DetailErrors } {
  const errors: DetailErrors = {};
  let field: DetailField | null = null;
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (!isDetailField(key)) continue;
    field ??= key;
    errors[key] ??= issue.message;
  }
  return { field, errors };
}

/** Validate and normalize details: trimmed, empty → null, DOI lower case, the date's precision. */
export function checkPaperDetails(input: unknown): DetailsCheck {
  const parsed = paperDetailsSchema.safeParse(input);
  if (parsed.success) return { ok: true, details: parsed.data };
  const { field, errors } = detailErrors(parsed.error);
  return { ok: false, error: parsed.error.issues[0]?.message ?? "Some fields are invalid.", field, errors };
}

/**
 * The papers columns for validated details. Without a source link, a DOI's doi.org link is used.
 */
export function detailsColumns(d: PaperDetails) {
  return {
    title: d.title,
    authors: d.authors,
    journal: d.journal,
    volume: d.volume,
    issue: d.issue,
    pages: d.pages,
    published_on: d.publishedOn.on,
    published_precision: d.publishedOn.precision,
    doi: d.doi,
    pmid: d.pmid,
    arxiv_id: d.arxivId,
    source_url: d.sourceUrl ?? (d.doi ? doiUrl(d.doi) : null),
  };
}

/** "This DOI is already in your library: “Title”." */
export function duplicateMessage(field: "doi" | "pmid", title: string): string {
  const name = title.length > 120 ? `${title.slice(0, 119).trimEnd()}…` : title;
  return `This ${field === "doi" ? "DOI" : "PMID"} is already in your library: “${name}”.`;
}

// ---------------------------------------------------------------------------
// The form (every field as text)
// ---------------------------------------------------------------------------

export type DetailsForm = {
  title: string;
  /** One author per line, "Family, Given" (see authors-text). */
  authorsText: string;
  journal: string;
  volume: string;
  issue: string;
  pages: string;
  /** YYYY, YYYY-MM or YYYY-MM-DD: the precision is how much of the date is given. */
  publishedOn: string;
  doi: string;
  pmid: string;
  arxivId: string;
  sourceUrl: string;
};

export const EMPTY_DETAILS: DetailsForm = {
  title: "",
  authorsText: "",
  journal: "",
  volume: "",
  issue: "",
  pages: "",
  publishedOn: "",
  doi: "",
  pmid: "",
  arxivId: "",
  sourceUrl: "",
};

/** The form's field for each validated field (authors are edited as text). */
export const FORM_KEY: Record<DetailField, keyof DetailsForm> = {
  title: "title",
  authors: "authorsText",
  journal: "journal",
  volume: "volume",
  issue: "issue",
  pages: "pages",
  publishedOn: "publishedOn",
  doi: "doi",
  pmid: "pmid",
  arxivId: "arxivId",
  sourceUrl: "sourceUrl",
};

/** A stored date as the form writes it: "2023" (year), "2023-06" (month) or "2023-06-08". */
export function publishedText(on: string | null, precision: DatePrecision): string {
  if (!on) return "";
  if (precision === "year") return on.slice(0, 4);
  if (precision === "month") return on.slice(0, 7);
  return on;
}

/** Details as stored (and as metadata lookups return them). */
export type StoredDetails = {
  title: string;
  authors: Author[];
  journal: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  publishedOn: string | null;
  publishedPrecision: DatePrecision;
  doi: string | null;
  pmid: string | null;
  arxivId: string | null;
  sourceUrl: string | null;
};

/** The form for a paper's (or a lookup's) details; `fallbackUrl` fills a missing source link. */
export function detailsToForm(d: StoredDetails, fallbackUrl = ""): DetailsForm {
  return {
    title: d.title,
    authorsText: authorsToText(d.authors),
    journal: d.journal ?? "",
    volume: d.volume ?? "",
    issue: d.issue ?? "",
    pages: d.pages ?? "",
    publishedOn: publishedText(d.publishedOn, d.publishedPrecision),
    doi: d.doi ?? "",
    pmid: d.pmid ?? "",
    arxivId: d.arxivId ?? "",
    sourceUrl: d.sourceUrl ?? fallbackUrl,
  };
}

/**
 * What the form sends to createPaper / updatePaperDetails. `knownAuthors`: the authors the text was
 * written from (see textToAuthors), so unchanged lines keep them exactly.
 */
export function formToDetails(form: DetailsForm, knownAuthors: Author[] = []): PaperDetailsInput {
  return {
    title: form.title,
    authors: textToAuthors(form.authorsText, knownAuthors),
    journal: form.journal,
    volume: form.volume,
    issue: form.issue,
    pages: form.pages,
    publishedOn: form.publishedOn,
    doi: form.doi,
    pmid: form.pmid,
    arxivId: form.arxivId,
    sourceUrl: form.sourceUrl,
  };
}

/**
 * Edit details: a source link that is just the saved DOI's doi.org link (as Add paper fills it in)
 * follows a change of DOI, rather than go on pointing at the old one. A link typed by hand stays.
 */
export function followDoiLink(form: DetailsForm, savedDoi: string | null): DetailsForm {
  const link = form.sourceUrl.trim();
  if (!savedDoi || !DOI_RESOLVER.test(link) || normalizeDoi(link.replace(DOI_RESOLVER, "")) !== savedDoi) return form;
  const doi = paperDetailsSchema.shape.doi.safeParse(form.doi);
  if (!doi.success || !doi.data || doi.data === savedDoi) return form;
  return { ...form, sourceUrl: doiUrl(doi.data) };
}

const IDENTIFIER_KEYS = ["doi", "pmid", "arxivId"] as const;

/**
 * Edit details: fetched details over the current ones. A field the record leaves empty keeps what
 * was there, unless the record is another paper (a DOI, PMID or arXiv ID that differs from the one
 * entered): then it replaces everything.
 */
export function mergeFetched(current: DetailsForm, fetched: DetailsForm): DetailsForm {
  const otherPaper = IDENTIFIER_KEYS.some((k) => {
    const [a, b] = [current[k].trim().toLowerCase(), fetched[k].trim().toLowerCase()];
    return a && b && a !== b;
  });
  if (otherPaper) return fetched;
  const merged = { ...current };
  for (const key of Object.keys(fetched) as (keyof DetailsForm)[]) {
    if (fetched[key].trim()) merged[key] = fetched[key];
  }
  return merged;
}

// ---------------------------------------------------------------------------
// Filling the form from an identifier (lookupPaperMetadata)
// ---------------------------------------------------------------------------

/** The line under the Identifier box after a lookup. */
export type LookupNote = { tone: "ok" | "warn" | "error"; message: string };

const LOOKUP_SOURCES = { crossref: "Crossref", pubmed: "PubMed", arxiv: "arXiv" } as const;

export function filledNote(source: keyof typeof LOOKUP_SOURCES): LookupNote {
  return { tone: "ok", message: `Details filled from ${LOOKUP_SOURCES[source]}. Check them before saving.` };
}

/** No bibliographic record, but the article page carried its own citation details. */
export const PARTIAL_NOTE: LookupNote = {
  tone: "warn",
  message:
    "No bibliographic record was found, so the details were read from the article page. Check them before saving.",
};

/** The lookup action itself failed (network). */
export const LOOKUP_UNREACHABLE: LookupResult = {
  ok: false,
  error: "The lookup couldn't be reached. Check your connection and try again.",
  identifier: null,
};

/** A looked-up link becomes the source link when the record has none. */
export const lookupFallbackUrl = (input: string) => (/^https?:/i.test(input) ? input : "");
