/**
 * Every length / number limit a stored notes document must respect. The save validator
 * (./validate.ts) enforces them; normalize, the Markdown parser and the editor's inputs
 * (maxLength, clamps) import the same constants so ordinary input can never produce a document
 * the server refuses.
 *
 * Pure constants: safe to import anywhere (browser, Node, server actions).
 */

/** Serialized size limit (UTF-8 bytes of JSON.stringify). */
export const MAX_DOC_BYTES = 1_000_000;
/** Limit on JSON nesting (objects and arrays). */
export const MAX_DOC_DEPTH = 100;
/** Children of any one node (blocks in a container, inline nodes in a paragraph, rows, cells). */
export const MAX_CHILDREN = 10_000;
/** One text node. */
export const MAX_TEXT = 100_000;
/** Marks on one text node. */
export const MAX_MARKS = 12;

/** Ids of headings, findings, figures, footnotes, comments, highlights (`[A-Za-z0-9_-]`). */
export const MAX_ID = 64;

/** Page numbers (page chips, footnote / figure / quote pages). */
export const MIN_PAGE = 1;
export const MAX_PAGE = 100_000;

/** Link target (href). */
export const MAX_HREF = 2048;

/** Footnote text. */
export const MAX_FOOTNOTE_TEXT = 5000;
/** Figure caption. */
export const MAX_CAPTION = 2000;
/** Finding title. */
export const MAX_FINDING_TITLE = 500;
/** Finding label ("F1"). */
export const MAX_FINDING_LABEL = 20;
/** Figures linked from one finding. */
export const MAX_FINDING_FIGURES = 50;
/** Code block language. */
export const MAX_CODE_LANGUAGE = 50;
/** Paper quote section caption. */
export const MAX_QUOTE_SECTION = 200;

/** Ordered list start number. */
export const MIN_LIST_START = 0;
export const MAX_LIST_START = 1_000_000;

/** Table cell colspan / rowspan. */
export const MIN_SPAN = 1;
export const MAX_SPAN = 1000;

/** Clamp a number into [min, max]; non-integers and NaN fall back to `fallback`. */
export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const n = Math.trunc(value);
  return n < min ? min : n > max ? max : n;
}

/**
 * Cut a string to at most `max` UTF-16 units without splitting a surrogate pair, and replace any
 * lone surrogate (which Postgres jsonb refuses) with U+FFFD.
 */
export function clampText(value: string, max: number): string {
  let text = wellFormed(value);
  if (text.length <= max) return text;
  let end = max;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  text = text.slice(0, end);
  return text;
}

/** Replace lone UTF-16 surrogates with U+FFFD. */
export function wellFormed(value: string): string {
  return value.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�");
}
