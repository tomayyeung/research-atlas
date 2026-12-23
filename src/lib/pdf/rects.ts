import { z } from "zod";

/** A highlight rectangle, normalized to 0..1 of the page's width and height (top-left origin). */
export type HighlightRect = { x: number; y: number; width: number; height: number };

/** Most rects stored per highlight (a long multi-line quote has one per line). */
export const MAX_RECTS = 200;
/** Longest quote saved (matches the database check). */
export const MAX_QUOTE = 5000;
/** Longest note on a highlight. */
export const MAX_HIGHLIGHT_NOTE = 2000;
/** Largest PDF accepted (brief §8: 50 MB; matches the storage bucket limit). */
export const MAX_PDF_BYTES = 50 * 1024 * 1024;

const unit = z.number().finite().min(0).max(1);

export const rectSchema = z
  .object({ x: unit, y: unit, width: unit, height: unit })
  .refine((r) => r.x + r.width <= 1.0001 && r.y + r.height <= 1.0001, "Rect lies outside the page");

export const rectsSchema = z.array(rectSchema).max(MAX_RECTS);

/** Parse stored rects, dropping anything malformed (old or hand-edited rows). */
export function parseRects(value: unknown): HighlightRect[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((r) => {
    const parsed = rectSchema.safeParse(r);
    return parsed.success ? [parsed.data] : [];
  });
}

type Box = { left: number; top: number; right: number; bottom: number };

/**
 * Turn client rects of a text selection (in page pixels) into normalized highlight rects: drop
 * slivers, merge pieces on the same line, clamp to the page.
 */
export function normalizeRects(boxes: Box[], pageWidth: number, pageHeight: number): HighlightRect[] {
  if (pageWidth <= 0 || pageHeight <= 0) return [];
  const sorted = boxes
    .map((b) => ({
      left: Math.max(0, Math.min(pageWidth, b.left)),
      right: Math.max(0, Math.min(pageWidth, b.right)),
      top: Math.max(0, Math.min(pageHeight, b.top)),
      bottom: Math.max(0, Math.min(pageHeight, b.bottom)),
    }))
    .filter((b) => b.right - b.left >= 1 && b.bottom - b.top >= 2)
    .sort((a, b) => a.top - b.top || a.left - b.left);

  const lines: Box[] = [];
  for (const b of sorted) {
    const last = lines[lines.length - 1];
    const height = Math.min(b.bottom - b.top, last ? last.bottom - last.top : Infinity);
    const sameLine =
      last &&
      Math.abs((last.top + last.bottom) / 2 - (b.top + b.bottom) / 2) < height * 0.5 &&
      b.left <= last.right + height; // a gap of up to ~one character height joins
    if (sameLine) {
      last.left = Math.min(last.left, b.left);
      last.right = Math.max(last.right, b.right);
      last.top = Math.min(last.top, b.top);
      last.bottom = Math.max(last.bottom, b.bottom);
    } else {
      lines.push({ ...b });
    }
  }

  // Drop boxes fully inside another (nested spans report both); of two identical boxes keep the first.
  const contains = (o: Box, b: Box) => o.left <= b.left && o.right >= b.right && o.top <= b.top && o.bottom >= b.bottom;
  const kept = lines.filter((b, i) => !lines.some((o, j) => j !== i && contains(o, b) && (!contains(b, o) || j < i)));

  const r = (n: number) => Math.round(n * 10000) / 10000;
  return kept.slice(0, MAX_RECTS).map((b) => ({
    x: r(b.left / pageWidth),
    y: r(b.top / pageHeight),
    width: r((b.right - b.left) / pageWidth),
    height: r((b.bottom - b.top) / pageHeight),
  }));
}

/** Top-left of the first rect (reading position of a highlight), or the page top. */
export function rectsOrigin(rects: HighlightRect[]): { x: number; y: number } {
  if (rects.length === 0) return { x: 0, y: 0 };
  const first = [...rects].sort((a, b) => a.y - b.y || a.x - b.x)[0];
  return { x: first.x, y: first.y };
}

/** Whether a normalized point lies in any of the rects (with a little slack). */
export function hitRects(rects: HighlightRect[], x: number, y: number, slack = 0.002): boolean {
  return rects.some(
    (r) => x >= r.x - slack && x <= r.x + r.width + slack && y >= r.y - slack && y <= r.y + r.height + slack,
  );
}
