import type { CaptureRect } from "@/lib/figures/model";

/*
 * Capture figure in the PDF viewer (brief §6.7): drawing and adjusting the capture rectangle, and
 * sizing the high-resolution render of the captured region. Rects are normalized to the page
 * (0..1, top-left origin), like highlight rects.
 */

export type CapturePoint = { x: number; y: number };

/** What a drag on the capture rectangle changes: the whole rect ("move") or an edge / corner. */
export type CaptureGrip = "move" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

/** The resize grips, clockwise from the top-left corner. */
export const CAPTURE_GRIPS = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const satisfies CaptureGrip[];

/** Smaller drags (in CSS pixels on screen, either side) are taken as clicks, not captures. */
export const MIN_CAPTURE_PX = 12;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** The rectangle spanned by two points, clamped to the page. */
export function rectFromPoints(a: CapturePoint, b: CapturePoint): CaptureRect {
  const left = clamp01(Math.min(a.x, b.x));
  const right = clamp01(Math.max(a.x, b.x));
  const top = clamp01(Math.min(a.y, b.y));
  const bottom = clamp01(Math.max(a.y, b.y));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * `start` after dragging `grip` by (dx, dy) (page fractions). Moving keeps the size and stays on
 * the page; an edge dragged past the opposite one flips the rectangle.
 */
export function adjustRect(start: CaptureRect, grip: CaptureGrip, dx: number, dy: number): CaptureRect {
  if (grip === "move") {
    return {
      x: Math.min(Math.max(0, start.x + dx), 1 - start.width),
      y: Math.min(Math.max(0, start.y + dy), 1 - start.height),
      width: start.width,
      height: start.height,
    };
  }
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;
  if (grip.includes("w")) left += dx;
  if (grip.includes("e")) right += dx;
  if (grip.includes("n")) top += dy;
  if (grip.includes("s")) bottom += dy;
  return rectFromPoints({ x: left, y: top }, { x: right, y: bottom });
}

/** Whether a rect is too small to be a capture on a page shown `pageWidth` × `pageHeight` CSS px. */
export function isTinyRect(rect: CaptureRect, pageWidth: number, pageHeight: number, min = MIN_CAPTURE_PX): boolean {
  return rect.width * pageWidth < min || rect.height * pageHeight < min;
}

/** Rounded for storage: 5 decimals is well under a point on any page. */
export function roundRect(rect: CaptureRect): CaptureRect {
  const r = (n: number) => Math.round(n * 1e5) / 1e5;
  const x = r(rect.x);
  const y = r(rect.y);
  return { x, y, width: Math.min(r(rect.width), r(1 - x)), height: Math.min(r(rect.height), r(1 - y)) };
}

/** A captured image is at least this wide (unless the caps below get in the way). */
export const MIN_CAPTURE_WIDTH = 1200;
/** Longest side of a captured image (uploads are scaled down to 4000 px anyway). */
export const MAX_CAPTURE_SIDE = 4000;
/** Canvas area cap: browsers refuse (Safari) or struggle with larger canvases. */
export const MAX_CAPTURE_PIXELS = 16_000_000;

export type CaptureRenderSize = {
  /** PDF.js viewport scale to render the page at. */
  scale: number;
  /** The region in that viewport, in pixels: where to crop and the output image size. */
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * How to render a captured region sharply: at about twice the device pixels it takes on screen,
 * at least MIN_CAPTURE_WIDTH wide, within MAX_CAPTURE_SIDE and MAX_CAPTURE_PIXELS.
 *
 * `pageWidth` / `pageHeight` are the page's size at scale 1 (PDF.js viewport units); `shownWidth`
 * is the region's current width on screen in CSS pixels.
 */
export function captureRenderSize({
  rect,
  pageWidth,
  pageHeight,
  shownWidth,
  pixelRatio,
}: {
  rect: CaptureRect;
  pageWidth: number;
  pageHeight: number;
  shownWidth: number;
  pixelRatio: number;
}): CaptureRenderSize {
  const w1 = Math.max(rect.width * pageWidth, 1e-3);
  const h1 = Math.max(rect.height * pageHeight, 1e-3);
  const wanted = Math.max(MIN_CAPTURE_WIDTH, 2 * Math.max(1, pixelRatio) * Math.max(0, shownWidth));
  const scale = Math.min(
    wanted / w1,
    MAX_CAPTURE_SIDE / w1,
    MAX_CAPTURE_SIDE / h1,
    Math.sqrt(MAX_CAPTURE_PIXELS / (w1 * h1)),
  );
  return {
    scale,
    x: Math.round(rect.x * pageWidth * scale),
    y: Math.round(rect.y * pageHeight * scale),
    width: Math.max(1, Math.min(MAX_CAPTURE_SIDE, Math.round(w1 * scale))),
    height: Math.max(1, Math.min(MAX_CAPTURE_SIDE, Math.round(h1 * scale))),
  };
}
