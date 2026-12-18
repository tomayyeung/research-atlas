/**
 * Word breaking for the PDF's line breaker (react-pdf's hyphenation callback).
 *
 * react-pdf hyphenates every word with English patterns by default, which splits short words
 * and gene or protein names in odd places ("ev-ery", "Mus-culus"). Here ordinary words are never
 * hyphenated. A word may break after a hyphen, dash or slash it already contains, as browsers do.
 * Only tokens too long to sit comfortably on a line get extra break points: long plain words are
 * hyphenated with the built-in patterns, and URLs, DOIs and sequences break after punctuation (or
 * every few characters) without a hyphen.
 */

export type WordPart = string | { string: string; hyphen: "-" | null };

type Part = { string: string; hyphen: "-" | null };

/** Longer parts get extra break points. */
const LONG = 18;
/** Size of the pieces a long token without punctuation is cut into. */
const CHUNK = 12;

const SEPARATOR = "-/\u2010\u2013\u2014";
/** After a run of separators, between other characters: "CRISPR-|Cas9", "and/|or". */
const NATURAL_BREAK = new RegExp(`(?<=[^${SEPARATOR}][${SEPARATOR}]+)(?=[^${SEPARATOR}])`, "u");
/** After URL-style punctuation: "doi.|org/|10.|1016". */
const PUNCTUATION_BREAK = /(?<=[.?&=_:#,;~+@|)\]])(?=[^.?&=_:#,;~+@|)\]])/u;
const LETTERS_ONLY = /^[\p{L}\p{M}'’]+$/u;

const length = (value: string) => [...value].length;

function chunks(value: string, hyphen: "-" | null): Part[] {
  const chars = [...value];
  const out: Part[] = [];
  for (let i = 0; i < chars.length; i += CHUNK) out.push({ string: chars.slice(i, i + CHUNK).join(""), hyphen });
  return out;
}

/** A long token: break after punctuation, then cut what is still long, never adding a hyphen. */
function breakToken(token: string): Part[] {
  return token
    .split(PUNCTUATION_BREAK)
    .flatMap((piece) => (length(piece) > LONG ? chunks(piece, null) : [{ string: piece, hyphen: null }]));
}

function breakLongPart(part: string, fallback?: (word: string) => string[]): Part[] {
  if (!LETTERS_ONLY.test(part)) return breakToken(part);
  const syllables = fallback?.(part);
  if (syllables && syllables.length > 1 && syllables.join("") === part)
    return syllables.map((s) => ({ string: s, hyphen: "-" }));
  return chunks(part, "-");
}

/** The hyphenation callback for prose. `fallback` is react-pdf's built-in English hyphenation. */
export function hyphenate(word: string, fallback?: (word: string) => string[]): WordPart[] {
  if (word.trim() === "" || word.length <= 2) return [word];
  const parts = word
    .split(NATURAL_BREAK)
    .flatMap((part): Part[] =>
      length(part) > LONG ? breakLongPart(part, fallback) : [{ string: part, hyphen: null }],
    );
  return parts.length === 1 ? [word] : parts;
}

/** The hyphenation callback for code: only long tokens break, and never with a hyphen. */
export function hyphenateCode(word: string): WordPart[] {
  if (length(word) <= LONG) return [word];
  const parts = breakToken(word);
  return parts.length === 1 ? [word] : parts;
}
