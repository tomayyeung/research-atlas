/**
 * Escaping for the serializer. Text is escaped per character ("units") so the inline serializer can
 * later re-encode a unit at the edge of a run as a character reference when a neighbouring
 * delimiter needs a punctuation character to open or close (CommonMark flanking rules).
 *
 * Character classes mirror micromark exactly (it classifies UTF-16 code units).
 */
import { KNOWN_TEXT_NAMES } from "./dialect";

export const CharClass = { Other: 0, Whitespace: 1, Punctuation: 2 } as const;
export type CharClass = (typeof CharClass)[keyof typeof CharClass];

const PUNCTUATION = /\p{P}|\p{S}/u;

/** Class of the code unit at the edge of a string; `undefined` (start/end of input) is whitespace. */
export function classify(unit: string | undefined): CharClass {
  if (unit === undefined || unit === "" || /\s/.test(unit)) return CharClass.Whitespace;
  return PUNCTUATION.test(unit) ? CharClass.Punctuation : CharClass.Other;
}

export function charRef(char: string): string {
  return `&#${char.codePointAt(0)};`;
}

/** One source character and the Markdown it is written as. */
export type Unit = { source: string; out: string };

export type TextEscapeOptions = {
  /** The text starts a line: block syntax (`#`, `>`, `-`, `1.`, …) must not trigger. */
  blockStart: boolean;
  /** Leading spaces/tabs would be stripped by the parser (line start, heading, table cell). */
  trimStart: boolean;
  /** Trailing spaces/tabs would be stripped by the parser (end of paragraph, heading, cell). */
  trimEnd: boolean;
  /** Inside a GFM table row: `|` splits cells. */
  inTable: boolean;
  /** End of an ATX heading: a trailing `#` would read as a closing sequence. */
  headingEnd: boolean;
  /** Last character of the preceding syntax (delimiter or construct), if any. */
  before?: string;
  /** First character of the following syntax, if any. */
  after?: string;
};

const ALWAYS = new Set(["\\", "`", "*", "[", "]", "{"]);
export const CHAR_REFERENCE = /^&(?:#\d{1,7};|#[xX][\da-fA-F]{1,6};|[A-Za-z\d]+;)/;
const ORDERED_MARKER = /^\d{1,9}[.)]/;
const AUTOLINK_START = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]/;

function isNameChar(unit: string, first: boolean): boolean {
  // micromark reads a tab as virtual spaces, which don't end a directive name.
  if (unit === "\t") return true;
  return classify(unit) === CharClass.Other || (!first && (unit === "-" || unit === "_"));
}

/**
 * An `_` between two letters/digits is left unescaped (`snake_case`), but once a neighbour has been
 * re-encoded as a character reference (`&#120;`) it would sit next to punctuation and could open or
 * close emphasis. Re-checks every unescaped `_` against its final neighbours.
 */
export function guardUnderscores(units: Unit[]) {
  units.forEach((unit, k) => {
    if (unit.out !== "_") return;
    const before = units[k - 1]?.out.slice(-1);
    const after = units[k + 1]?.out[0];
    if (classify(before) !== CharClass.Other || classify(after) !== CharClass.Other) unit.out = "\\_";
  });
}

/**
 * Escapes each `:` that would start a known text directive (`:page`, `:br`, …) or whose name would
 * run on into the following syntax. Works on the final output of the units, because escaping or
 * encoding a later character can end a name early.
 */
export function guardDirectiveNames(units: Unit[], after: string | undefined) {
  units.forEach((unit, k) => {
    if (unit.out !== ":") return;
    // Read the name the way micromark does: code unit by code unit through the following output.
    let name = "";
    let ended = false;
    for (let j = k + 1; j < units.length && !ended; j++) {
      const out = units[j]!.out;
      for (let c = 0; c < out.length; c++) {
        if (!isNameChar(out[c]!, name === "")) {
          ended = true;
          break;
        }
        name += out[c];
      }
    }
    // A name reaching the end continues into a following `_` delimiter, or takes `[…]` as its label.
    const runsOn = !ended && name !== "" && (after === "[" || after === "{" || after === "_");
    if (KNOWN_TEXT_NAMES.has(name) || runsOn) unit.out = "\\:";
  });
}

export function escapeText(text: string, options: TextEscapeOptions): Unit[] {
  const chars = Array.from(text);
  const units: Unit[] = [];
  const orderedMarkerAt = options.blockStart ? (ORDERED_MARKER.exec(text)?.[0].length ?? 0) - 1 : -1;
  let offset = 0; // UTF-16 offset of the current character, for lookahead on the raw string

  chars.forEach((c, i) => {
    const prev = chars[i - 1];
    const next = chars[i + 1];
    const first = i === 0;
    const last = i === chars.length - 1;
    let escape = false;
    let reference = false;

    if (ALWAYS.has(c)) escape = true;
    else if (c === "_")
      escape = !(prev && next && classify(prev) === CharClass.Other && classify(next) === CharClass.Other);
    // `<` could start an autolink (`<https://…>`, `<name@host>`), whose local part may hold most ASCII.
    else if (c === "<") escape = AUTOLINK_START.test(next ?? options.after ?? " ");
    else if (c === "&") escape = CHAR_REFERENCE.test(text.slice(offset));
    else if (c === "~" || c === "=" || c === "+")
      escape =
        prev === c ||
        next === c ||
        (first && options.before === c) ||
        (last && options.after === c) ||
        (first && options.blockStart && c !== "~");
    else if (c === "|") escape = options.inTable || (first && options.blockStart);
    else if (c === ":")
      escape = (first && (options.blockStart || options.before === "]")) || (last && options.after === ":");
    else if (c === "!") escape = last && options.after === "[";
    // `[^` right after a link's (or label's) opening bracket would read as a footnote reference.
    // (A literal `[` in text is always escaped, so that is the only place `[^` can form.)
    else if (c === "^") escape = first && options.before === "[";
    else if (c === "(") escape = first && options.before === "]";
    else if (c === "#") escape = (first && options.blockStart) || (last && options.headingEnd);
    else if (c === ">" || c === "-") escape = first && options.blockStart;
    else if (i === orderedMarkerAt) escape = true;
    else if (c === " " || c === "\t") reference = (first && options.trimStart) || (last && options.trimEnd);

    units.push({ source: c, out: reference ? charRef(c) : escape ? `\\${c}` : c });
    offset += c.length;
  });
  guardDirectiveNames(units, options.after);
  return units;
}

/** Inline code as a backtick code span (the caller checks `codeSpanFits` first). */
export function codeSpan(text: string, inTable: boolean): string {
  const longest = Math.max(0, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  const pad = /^`|`$/.test(text) || (text.startsWith(" ") && text.endsWith(" ") && /[^ ]/.test(text)) ? " " : "";
  const body = inTable ? text.replace(/\|/g, "\\|") : text;
  return `${fence}${pad}${body}${pad}${fence}`;
}

/**
 * Whether a code span survives where it is written. In a GFM table `\|` can't be expressed inside
 * code (the backslash itself can't be escaped there); in a directive label the label's bracket
 * matching doesn't know about code spans, so brackets inside must balance.
 */
export function codeSpanFits(text: string, inTable: boolean, inLabel: boolean): boolean {
  if (inTable && text.includes("\\|")) return false;
  return !inLabel || labelBalanced(codeSpan(text, inTable));
}

/** Mirrors micromark-extension-directive's label scanner: escaped brackets don't count. */
export function labelBalanced(raw: string): boolean {
  let balance = 0;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === "\\" && (raw[i + 1] === "[" || raw[i + 1] === "]" || raw[i + 1] === "\\")) {
      i++;
    } else if (c === "[") {
      if (++balance > 16) return false;
    } else if (c === "]") {
      if (balance === 0) return false;
      balance--;
    }
  }
  return balance === 0;
}

const DESTINATION_ESCAPES = new Set(["\\", "(", ")", "<", ">", "[", "]"]);

/** A link destination: plain when possible, `<…>` when it contains spaces or control characters. */
export function linkDestination(href: string, inTable: boolean): string {
  const angle = /[\s\p{Cc}]/u.test(href);
  let out = "";
  let offset = 0;
  for (const c of href) {
    if (DESTINATION_ESCAPES.has(c) || (inTable && c === "|")) out += `\\${c}`;
    else if (c === "&" && CHAR_REFERENCE.test(href.slice(offset))) out += "\\&";
    else if (angle && /\p{Cc}/u.test(c)) out += charRef(c);
    else out += c;
    offset += c.length;
  }
  return angle ? `<${out}>` : out;
}

/** A code fence that no line of `text` can close. */
export function codeFence(text: string, language: string | null): string {
  const char = language?.includes("`") ? "~" : "`";
  const runs = Array.from(text.matchAll(char === "`" ? /`+/g : /~+/g), (m) => m[0].length);
  return char.repeat(Math.max(3, ...runs.map((n) => n + 1)));
}

/** A fenced code block's info string: backslash escapes and references are decoded there. */
export function infoString(language: string): string {
  let out = "";
  let offset = 0;
  for (const c of language) {
    if (c === "\\") out += "\\\\";
    else if (c === "&" && CHAR_REFERENCE.test(language.slice(offset))) out += "\\&";
    else out += c;
    offset += c.length;
  }
  return out;
}
