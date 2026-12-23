/**
 * Matching quote text against a PDF page's text layer, independent of the DOM (unit-tested). The
 * text layer is a sequence of text pieces (one per PDF.js text item) and line breaks; we build one
 * normalized string from them, remembering where each character came from, then find the quote in it.
 */

export type TextPiece = { kind: "text"; text: string } | { kind: "break" };

/** Position of a normalized character: piece index and offset within that piece's text. */
type Source = { piece: number; offset: number };

export type TextIndex = {
  /** Normalized, lower-cased text: single spaces, straight quotes, plain hyphens. */
  text: string;
  /** For each character of `text`, where it came from (null for inserted spaces). */
  sources: (Source | null)[];
};

const QUOTES: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201b": "'",
  "\u201c": '"',
  "\u201d": '"',
  "\u201f": '"',
  "\u2010": "-",
  "\u2011": "-",
  "\u2012": "-",
  "\u2013": "-",
  "\u2014": "-",
  "\u00a0": " ",
};

function normalizeChar(ch: string): string {
  if (ch === "\u00ad") return "";
  const mapped = QUOTES[ch] ?? ch;
  return /\s/.test(mapped) ? " " : mapped.toLowerCase();
}

/**
 * Build the normalized text of a page. Line breaks become spaces, except after a word broken with a
 * hyphen ("stabil-" + break + "ization"), where the hyphen is dropped and the halves joined.
 */
export function buildTextIndex(pieces: TextPiece[]): TextIndex {
  let text = "";
  const sources: (Source | null)[] = [];
  let pendingBreak = false;
  /** The last two original (un-lowercased) characters, for the hyphenation test. */
  let tail = "";

  const push = (ch: string, source: Source | null) => {
    if (ch === " ") {
      if (text.length === 0 || text.endsWith(" ")) return;
    }
    text += ch;
    sources.push(source);
  };

  pieces.forEach((piece, index) => {
    if (piece.kind === "break") {
      pendingBreak = true;
      return;
    }
    for (let offset = 0; offset < piece.text.length; offset++) {
      const original = piece.text[offset];
      const ch = normalizeChar(original);
      if (!ch) continue;
      if (pendingBreak) {
        pendingBreak = false;
        // Hyphenated line break between lower-case letters (as written, like joinSelectedText):
        // drop the hyphen, no space. "ABC-" + "dependent" keeps both.
        if (/[a-z][-\u2010\u2011]$/.test(tail) && /^[a-z]$/.test(original) && text.endsWith("-")) {
          text = text.slice(0, -1);
          sources.pop();
        } else {
          push(" ", null);
        }
      }
      for (const c of ch) push(c, { piece: index, offset });
      tail = (tail + original).slice(-2);
    }
  });
  return { text, sources };
}

/** Same normalization for the quote being looked for. */
export function normalizeQuote(quote: string): string {
  return buildTextIndex([{ kind: "text", text: quote }]).text.trim();
}

/** A matched stretch of one piece: characters [start, end) of piece `piece`'s text. */
export type PieceSpan = { piece: number; start: number; end: number };

function spansFor(index: TextIndex, from: number, to: number): PieceSpan[] {
  const spans: PieceSpan[] = [];
  for (let i = from; i < to; i++) {
    const src = index.sources[i];
    if (!src) continue;
    const last = spans[spans.length - 1];
    if (last && last.piece === src.piece && src.offset >= last.end - 1) {
      last.end = Math.max(last.end, src.offset + 1);
    } else {
      spans.push({ piece: src.piece, start: src.offset, end: src.offset + 1 });
    }
  }
  return spans;
}

/**
 * Where `quote` occurs in the page text, as spans of text pieces, or null. Tries an exact
 * (normalized) match first, then one that ignores spaces (some PDFs have no space items between words).
 */
export function locateQuote(index: TextIndex, quote: string): PieceSpan[] | null {
  const q = normalizeQuote(quote);
  if (q.length < 2) return null;

  const at = index.text.indexOf(q);
  if (at !== -1) return spansFor(index, at, at + q.length);

  // Space-insensitive fallback.
  const compact: number[] = [];
  let compactText = "";
  for (let i = 0; i < index.text.length; i++) {
    if (index.text[i] !== " ") {
      compactText += index.text[i];
      compact.push(i);
    }
  }
  const cq = q.replace(/ /g, "");
  const cAt = compactText.indexOf(cq);
  if (cAt === -1 || cq.length === 0) return null;
  return spansFor(index, compact[cAt], compact[cAt + cq.length - 1] + 1);
}

/**
 * The quote text of a selection: pieces (already cut to the selected part) joined like the index
 * (breaks → spaces, hyphenated breaks joined), but keeping the original characters and case.
 */
export function joinSelectedText(pieces: TextPiece[]): string {
  let text = "";
  let pendingBreak = false;
  for (const piece of pieces) {
    if (piece.kind === "break") {
      pendingBreak = true;
      continue;
    }
    const t = piece.text.replace(/\u00ad/g, "");
    if (!t) continue;
    if (pendingBreak) {
      pendingBreak = false;
      if (/[a-z]-$/.test(text) && /^[a-z]/.test(t)) text = text.slice(0, -1);
      else text += " ";
    }
    text += t;
  }
  return text.replace(/\s+/g, " ").trim();
}
