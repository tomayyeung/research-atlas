/**
 * Inline content → Markdown.
 *
 * ProseMirror stores marks flat on each text node; Markdown needs properly nested spans. Marks
 * are opened outermost-first by how far they extend, so a mark that outlives its neighbours wraps
 * them instead of being closed and reopened. Inline atoms (page chips, footnotes, hard breaks)
 * don't interrupt formatting around them where the syntax allows nesting.
 *
 * After the pieces are laid out, delimiters are checked against CommonMark's flanking rules and,
 * where a delimiter couldn't open or close, the neighbouring character is written as a character
 * reference (`**"x"**&#98;`), which keeps the text identical when parsed back.
 */
import type { FootnoteNode, InlineNode, Mark } from "../schema";
import { markKey } from "../normalize";
import { formatAttributes } from "./attributes";
import { TEXT_DIRECTIVES } from "./dialect";
import {
  CharClass,
  charRef,
  classify,
  codeSpan,
  codeSpanFits,
  escapeText,
  guardDirectiveNames,
  guardUnderscores,
  linkDestination,
  type Unit,
} from "./escape";

type AttentionType = "bold" | "italic" | "underline" | "strike" | "highlight";

const DELIMITERS: Record<AttentionType, string> = {
  bold: "**",
  italic: "*",
  underline: "++",
  strike: "~~",
  highlight: "==",
};

const MARK_PRIORITY: Mark["type"][] = ["link", "comment", "bold", "italic", "underline", "strike", "highlight"];

export type InlineContext = {
  /** A hard break can't end the line here (heading, table cell, label): write `:br`. */
  singleLine: boolean;
  inTable: boolean;
  /** Inside a directive label, whose bracket matching ignores code spans. */
  inLabel: boolean;
  heading: boolean;
  /** The content starts a line, so block syntax at its start must be escaped. */
  lineStart: boolean;
  /** The parser strips whitespace at the edges of this content. */
  trim: boolean;
  /** Label for a footnote reference (`[^1]`). */
  footnote: (attrs: FootnoteNode["attrs"]) => string;
};

type Piece =
  | { kind: "text"; text: string; units: Unit[] }
  | { kind: "delim"; type: AttentionType; open: boolean; span: number; value: string }
  | { kind: "raw"; value: string; lineBreak?: boolean }
  | { kind: "br"; value: string };

function isAttention(mark: Mark): mark is Mark & { type: AttentionType } {
  return mark.type in DELIMITERS;
}

/** Whether an inline atom can sit inside a span of this mark without closing it. */
function transparent(node: InlineNode, mark: Mark): boolean {
  if (node.type === "text") return false;
  if (node.type === "footnote") return mark.type !== "link";
  return true;
}

function hasMark(node: InlineNode, mark: Mark): boolean {
  return node.type === "text" && (node.marks ?? []).some((m) => markKey(m) === markKey(mark));
}

/** The next text node after `index`, skipping atoms that `mark` can span, carries `mark`. */
function continuesTo(nodes: InlineNode[], index: number, mark: Mark): boolean {
  for (let j = index + 1; j < nodes.length; j++) {
    const node = nodes[j]!;
    if (node.type === "text") return hasMark(node, mark);
    if (!transparent(node, mark)) return false;
  }
  return false;
}

function extent(nodes: InlineNode[], index: number, mark: Mark): number {
  let j = index;
  while (j < nodes.length) {
    const node = nodes[j]!;
    const keeps = node.type === "text" ? hasMark(node, mark) : transparent(node, mark) && continuesTo(nodes, j, mark);
    if (!keeps) break;
    j++;
  }
  return j - index;
}

function layOut(nodes: InlineNode[], ctx: InlineContext): Piece[] {
  const pieces: Piece[] = [];
  const stack: { mark: Mark; span: number }[] = [];
  let spans = 0;
  // `[` + code containing `]` + `:` at the start of a paragraph reads as a link definition.
  let linkStartsParagraph = false;

  const open = (mark: Mark) => {
    const span = spans++;
    stack.push({ mark, span });
    if (isAttention(mark))
      pieces.push({ kind: "delim", type: mark.type, open: true, span, value: DELIMITERS[mark.type] });
    else if (mark.type === "link") {
      linkStartsParagraph = pieces.length === 0 && ctx.lineStart;
      pieces.push({ kind: "raw", value: "[" });
    } else if (mark.type === "comment") pieces.push({ kind: "raw", value: `:${TEXT_DIRECTIVES.comment}[` });
  };

  const close = () => {
    const { mark, span } = stack.pop()!;
    if (isAttention(mark))
      pieces.push({ kind: "delim", type: mark.type, open: false, span, value: DELIMITERS[mark.type] });
    else if (mark.type === "link") {
      linkStartsParagraph = false;
      pieces.push({ kind: "raw", value: `](${linkDestination(mark.attrs.href, ctx.inTable)})` });
    } else if (mark.type === "comment") pieces.push({ kind: "raw", value: `]${formatAttributes(mark.attrs.id, [])}` });
  };

  for (let i = 0; i <= nodes.length; i++) {
    const node = nodes[i];
    let target: Mark[] = [];
    if (node?.type === "text") target = (node.marks ?? []).filter((m) => m.type !== "code");
    else if (node) target = stack.map((s) => s.mark).filter((m) => transparent(node, m) && continuesTo(nodes, i, m));

    const wanted = new Set(target.map(markKey));
    let keep = 0;
    while (keep < stack.length && wanted.has(markKey(stack[keep]!.mark))) keep++;
    while (stack.length > keep) close();

    const isOpen = new Set(stack.map((s) => markKey(s.mark)));
    target
      .filter((m) => !isOpen.has(markKey(m)))
      .sort(
        (a, b) =>
          extent(nodes, i, b) - extent(nodes, i, a) || MARK_PRIORITY.indexOf(a.type) - MARK_PRIORITY.indexOf(b.type),
      )
      .forEach(open);

    if (!node) break;
    const inLabel = ctx.inLabel || stack.some((s) => s.mark.type === "comment");
    switch (node.type) {
      case "text":
        if (node.marks?.some((m) => m.type === "code")) {
          const avoidSpan = linkStartsParagraph && node.text.includes("]");
          pieces.push({ kind: "raw", value: code(node.text, ctx.inTable, inLabel, avoidSpan) });
        } else pieces.push({ kind: "text", text: node.text, units: [] });
        break;
      case "hardBreak":
        if (ctx.singleLine || i === nodes.length - 1) pieces.push({ kind: "br", value: "" });
        else pieces.push({ kind: "raw", value: "\\\n", lineBreak: true });
        break;
      case "footnote":
        pieces.push({ kind: "raw", value: `[^${ctx.footnote(node.attrs)}]` });
        break;
      case "pageChip":
        pieces.push({ kind: "raw", value: `:${TEXT_DIRECTIVES.page}[${node.attrs.page}]` });
        break;
    }
  }
  return pieces;
}

/** A code span, or `:code[…]` (whose content can be escaped) where a span would break. */
function code(text: string, inTable: boolean, inLabel: boolean, avoidSpan: boolean): string {
  if (!avoidSpan && codeSpanFits(text, inTable, inLabel)) return codeSpan(text, inTable);
  const options = {
    blockStart: false,
    trimStart: false,
    trimEnd: false,
    inTable,
    headingEnd: false,
    before: "[",
    after: "]",
  };
  const label = escapeText(text, options)
    .map((u) => u.out)
    .join("");
  return `:${TEXT_DIRECTIVES.code}[${label}]`;
}

/**
 * `[^1]:` at the start of a line reads as a footnote definition. Where a reference starts a line
 * and the next construct starts with a colon (`:page[…]`, `:comment[…]`), an empty link `[]()`
 * (which produces nothing) keeps them apart.
 */
function separateFootnotesFromColons(pieces: Piece[], ctx: InlineContext) {
  pieces.forEach((piece, i) => {
    // Text isn't escaped yet here; a text piece starting with `:` gets `\:` anyway.
    if (
      piece.kind === "raw" &&
      piece.value.startsWith("[^") &&
      startsLine(pieces, i, ctx) &&
      firstChar(pieces[i + 1]) === ":"
    )
      piece.value += "[]()";
  });
}

/** Italic switches to `_` next to a bold `**`, so the two never merge into one `***` run. */
function chooseItalicDelimiters(pieces: Piece[]) {
  const nextToBold = (i: number) => {
    const isBold = (p: Piece | undefined) => p?.kind === "delim" && p.type === "bold";
    return isBold(pieces[i - 1]) || isBold(pieces[i + 1]);
  };
  const underscored = new Set<number>();
  pieces.forEach((p, i) => {
    if (p.kind === "delim" && p.type === "italic" && nextToBold(i)) underscored.add(p.span);
  });
  for (const p of pieces) if (p.kind === "delim" && underscored.has(p.span)) p.value = "_";
}

/** The piece is the first thing on its line (start of the content or after a hard break). */
function startsLine(pieces: Piece[], i: number, ctx: InlineContext): boolean {
  const previous = pieces[i - 1];
  return i === 0 ? ctx.lineStart : previous?.kind === "raw" && Boolean(previous.lineBreak);
}

function firstChar(piece: Piece | undefined): string | undefined {
  if (!piece) return undefined;
  if (piece.kind === "text") return piece.units[0]?.out[0];
  if (piece.kind === "br") return ":";
  return piece.value[0];
}

function lastChar(piece: Piece | undefined): string | undefined {
  if (!piece) return undefined;
  if (piece.kind === "text") return piece.units[piece.units.length - 1]?.out.slice(-1);
  // `:br` is decided last; assume the `{}` form, which ends in punctuation.
  if (piece.kind === "br") return "}";
  return piece.value.slice(-1);
}

function escapePieces(pieces: Piece[], ctx: InlineContext) {
  pieces.forEach((piece, i) => {
    if (piece.kind !== "text") return;
    const lineStart = startsLine(pieces, i, ctx);
    const last = i === pieces.length - 1;
    piece.units = escapeText(piece.text, {
      blockStart: lineStart,
      trimStart: lineStart || (i === 0 && ctx.trim),
      trimEnd: last && ctx.trim,
      inTable: ctx.inTable,
      headingEnd: last && ctx.heading,
      before: lastChar(pieces[i - 1]),
      after: firstChar(pieces[i + 1]),
    });
  });
}

function encodeEdge(piece: Piece | undefined, edge: "first" | "last"): boolean {
  if (piece?.kind !== "text" || !piece.units.length) return false;
  const unit = piece.units[edge === "first" ? 0 : piece.units.length - 1]!;
  const encoded = charRef(unit.source);
  if (unit.out === encoded) return false;
  unit.out = encoded;
  return true;
}

/** Make every delimiter able to open/close where it stands (see module comment). */
function fixFlanking(pieces: Piece[]) {
  for (let round = 0; round <= pieces.length * 2; round++) {
    let changed = false;
    pieces.forEach((piece, k) => {
      if (piece.kind !== "delim") return;
      const innerPiece = pieces[piece.open ? k + 1 : k - 1];
      const outerPiece = pieces[piece.open ? k - 1 : k + 1];
      const inner = classify(piece.open ? firstChar(innerPiece) : lastChar(innerPiece));
      const outer = classify(piece.open ? lastChar(outerPiece) : firstChar(outerPiece));
      if (inner === CharClass.Whitespace) {
        changed = encodeEdge(innerPiece, piece.open ? "first" : "last") || changed;
      } else if (outer === CharClass.Other && (piece.value === "_" || inner === CharClass.Punctuation)) {
        changed = encodeEdge(outerPiece, piece.open ? "last" : "first") || changed;
      }
    });
    if (!changed) return;
  }
}

function render(pieces: Piece[]): string {
  pieces.forEach((piece, i) => {
    if (piece.kind !== "br") return;
    const next = firstChar(pieces[i + 1]);
    // Only a space or the end cleanly ends the name (a tab would continue it).
    piece.value = `:${TEXT_DIRECTIVES.br}${next === undefined || next === " " ? "" : "{}"}`;
  });
  return pieces.map((p) => (p.kind === "text" ? p.units.map((u) => u.out).join("") : p.value)).join("");
}

export function inlineToMarkdown(nodes: InlineNode[] | undefined, ctx: InlineContext): string {
  if (!nodes?.length) return "";
  const pieces = layOut(nodes, ctx);
  chooseItalicDelimiters(pieces);
  separateFootnotesFromColons(pieces, ctx);
  escapePieces(pieces, ctx);
  fixFlanking(pieces);
  pieces.forEach((piece, i) => {
    if (piece.kind !== "text") return;
    guardUnderscores(piece.units);
    guardDirectiveNames(piece.units, firstChar(pieces[i + 1]));
  });
  return render(pieces);
}

/** A plain string (caption, title, footnote text): line feeds are hard breaks. */
export function plainToInline(value: string): InlineNode[] {
  const out: InlineNode[] = [];
  value.split("\n").forEach((part, i) => {
    if (i > 0) out.push({ type: "hardBreak" });
    if (part) out.push({ type: "text", text: part });
  });
  return out;
}
