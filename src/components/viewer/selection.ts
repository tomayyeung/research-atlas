"use client";

import { buildTextIndex, joinSelectedText, locateQuote, type TextPiece } from "@/lib/pdf/quote-index";
import { normalizeRects, type HighlightRect } from "@/lib/pdf/rects";

/**
 * Reading text selections from, and locating quotes in, PDF.js text layers. A text layer is a div
 * of absolutely positioned spans (one per text item) with <br> at line ends.
 */

/** A selection (or the part of it) on one page. */
export type PageSelection = { page: number; quote: string; rects: HighlightRect[] };

type Node$ = { node: Text; start: number; end: number } | { br: true };

/** Text nodes and <br>s of a text layer, in order, cut to `range` if given. */
function layerNodes(layer: Element, range?: Range): Node$[] {
  const out: Node$[] = [];
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) =>
      n.nodeType === Node.TEXT_NODE || (n as Element).tagName === "BR"
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP,
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (range && !range.intersectsNode(n)) continue;
    if (n.nodeType !== Node.TEXT_NODE) {
      out.push({ br: true });
      continue;
    }
    const text = n as Text;
    let start = 0;
    let end = text.length;
    if (range) {
      if (n === range.startContainer) start = range.startOffset;
      if (n === range.endContainer) end = range.endOffset;
    }
    if (end > start) out.push({ node: text, start, end });
  }
  return out;
}

function toPieces(nodes: Node$[]): TextPiece[] {
  return nodes.map((n) => ("br" in n ? { kind: "break" } : { kind: "text", text: n.node.data.slice(n.start, n.end) }));
}

/** Client rects of parts of text nodes, normalized to the page element. */
function rectsOf(parts: { node: Text; start: number; end: number }[], pageEl: HTMLElement): HighlightRect[] {
  const box = pageEl.getBoundingClientRect();
  const boxes: { left: number; top: number; right: number; bottom: number }[] = [];
  const r = document.createRange();
  for (const p of parts) {
    r.setStart(p.node, p.start);
    r.setEnd(p.node, p.end);
    for (const c of r.getClientRects()) {
      boxes.push({
        left: c.left - box.left,
        top: c.top - box.top,
        right: c.right - box.left,
        bottom: c.bottom - box.top,
      });
    }
  }
  return normalizeRects(boxes, box.width, box.height);
}

/** Pages of the PDF (in order) that the current selection touches, with their quote and rects. */
export function readSelection(container: HTMLElement): PageSelection[] {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return [];
  const range = selection.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return [];

  const result: PageSelection[] = [];
  for (const pageEl of container.querySelectorAll<HTMLElement>(".page[data-page-number]")) {
    if (!range.intersectsNode(pageEl)) continue;
    const layer = pageEl.querySelector(".textLayer");
    if (!layer) continue;
    const nodes = layerNodes(layer, range);
    const quote = joinSelectedText(toPieces(nodes));
    const parts = nodes.filter((n): n is { node: Text; start: number; end: number } => !("br" in n));
    const rects = rectsOf(parts, pageEl);
    if (quote && rects.length) result.push({ page: Number(pageEl.dataset.pageNumber), quote, rects });
  }
  return result;
}

/** Find `quote` in a rendered page's text layer; its rects, or null if it isn't there. */
export function locateInPage(pageEl: HTMLElement, quote: string): HighlightRect[] | null {
  const layer = pageEl.querySelector(".textLayer");
  if (!layer) return null;
  const nodes = layerNodes(layer);
  const spans = locateQuote(buildTextIndex(toPieces(nodes)), quote);
  if (!spans?.length) return null;
  const parts = spans.flatMap((s) => {
    const n = nodes[s.piece];
    return n && !("br" in n) ? [{ node: n.node, start: s.start, end: s.end }] : [];
  });
  const rects = rectsOf(parts, pageEl);
  return rects.length ? rects : null;
}

/** The page element under a client point and the point normalized to it. */
export function pageAtPoint(container: HTMLElement, clientX: number, clientY: number) {
  for (const pageEl of container.querySelectorAll<HTMLElement>(".page[data-page-number]")) {
    const box = pageEl.getBoundingClientRect();
    if (clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom) {
      return {
        page: Number(pageEl.dataset.pageNumber),
        x: (clientX - box.left) / box.width,
        y: (clientY - box.top) / box.height,
      };
    }
  }
  return null;
}

/**
 * Whether a rendered page is laid out in two columns: a good share of its longer text lines start
 * near the middle of the page.
 */
export function isTwoColumnPage(pageEl: HTMLElement): boolean {
  const box = pageEl.getBoundingClientRect();
  if (box.width <= 0) return false;
  let lines = 0;
  let middle = 0;
  for (const span of pageEl.querySelectorAll<HTMLElement>(".textLayer span")) {
    if ((span.textContent ?? "").trim().length < 15) continue;
    const rect = span.getBoundingClientRect();
    const left = (rect.left - box.left) / box.width;
    lines++;
    if (left > 0.4 && left < 0.65 && rect.width / box.width < 0.55) middle++;
  }
  return lines >= 8 && middle / lines >= 0.25;
}
