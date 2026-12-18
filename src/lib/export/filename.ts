import { yearOf, type Author } from "@/lib/format";

/** Letters NFKD doesn't decompose into a base letter plus accents. */
const LATIN_FOLDS: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ð: "d",
  þ: "th",
  ł: "l",
  ı: "i",
};

const TITLE_WORDS = 6;
const TITLE_CHARS = 48;
const AUTHOR_CHARS = 24;
const MAX_BASE_CHARS = 80;

/** ASCII slug: "Génome-wide CRISPR screens!" → "genome-wide-crispr-screens". */
export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[ßæœøđðþłı]/g, (ch) => LATIN_FOLDS[ch] ?? "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Cut a slug to at most `maxChars`, at a hyphen when there is one to cut at. */
function cutSlug(slug: string, maxChars: number): string {
  if (slug.length <= maxChars) return slug;
  const cut = slug.slice(0, maxChars + 1);
  const at = cut.lastIndexOf("-");
  return (at > 0 ? cut.slice(0, at) : slug.slice(0, maxChars)).replace(/-+$/, "");
}

function shortTitle(title: string): string {
  const words = slugify(title).split("-").filter(Boolean).slice(0, TITLE_WORDS);
  return cutSlug(words.join("-"), TITLE_CHARS);
}

function firstAuthor(authors: Author[]): string {
  const a = authors[0];
  if (!a) return "";
  return cutSlug(slugify(a.family || a.literal || a.given || ""), AUTHOR_CHARS);
}

/**
 * Download name "first-author-year-short-title.ext", e.g. "lee-2023-genome-wide-crispr-screens.md".
 * ASCII letters, digits and hyphens only, so it's safe in any file system and header.
 */
export function exportFilename(
  paper: { title: string; authors: Author[]; publishedOn: string | null },
  extension: string,
): string {
  const year = yearOf(paper.publishedOn);
  const parts = [firstAuthor(paper.authors), year ? String(year) : "", shortTitle(paper.title)].filter(Boolean);
  const base = cutSlug(parts.join("-"), MAX_BASE_CHARS) || "notes";
  const ext = slugify(extension);
  return ext ? `${base}.${ext}` : base;
}

/**
 * Content-Disposition for a download. The plain `filename` is ASCII with quotes and backslashes
 * removed; `filename*` (RFC 6266/5987) carries the exact name when it has other characters.
 */
export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "");
  const header = `attachment; filename="${ascii}"`;
  if (ascii === filename) return header;
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${header}; filename*=UTF-8''${encoded}`;
}
