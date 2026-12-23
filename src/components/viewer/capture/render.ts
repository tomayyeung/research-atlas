"use client";

import type { PdfDocument } from "@/components/pdf/pdfjs";
import type { CaptureRect } from "@/lib/figures/model";
import { captureRenderSize } from "@/lib/pdf/capture";

/**
 * Render a captured region of a page as a PNG, sharper than it is on screen (see
 * `captureRenderSize`). Only the region is drawn: the canvas is the size of the crop, with the
 * page shifted under it, so small regions of large pages don't need huge canvases.
 */
export async function renderCaptureImage(
  doc: PdfDocument,
  pageNumber: number,
  rect: CaptureRect,
  shownWidth: number,
): Promise<Blob> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const size = captureRenderSize({
    rect,
    pageWidth: base.width,
    pageHeight: base.height,
    shownWidth,
    pixelRatio: window.devicePixelRatio || 1,
  });
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  try {
    await page.render({
      canvas,
      viewport: page.getViewport({ scale: size.scale }),
      // Applied before the viewport transform: moves the region to the canvas origin.
      transform: [1, 0, 0, 1, -size.x, -size.y],
      background: "#ffffff",
    }).promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("The figure image couldn’t be created.");
    return blob;
  } finally {
    // Free the bitmap now rather than whenever the canvas is collected.
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * The page's rendered canvas covering the whole page. PDF.js may briefly keep an old one while
 * re-rendering (take the last), and at high zoom adds a "detail view" canvas that covers only the
 * visible part of the page: skip canvases that don't span the whole wrapper.
 */
function pageCanvas(pageEl: HTMLElement): HTMLCanvasElement | null {
  const wrapper = pageEl.querySelector<HTMLElement>(".canvasWrapper");
  if (!wrapper) return null;
  const box = wrapper.getBoundingClientRect();
  const whole = [...wrapper.querySelectorAll<HTMLCanvasElement>("canvas")].filter((canvas) => {
    if (canvas.width === 0 || canvas.height === 0) return false;
    const r = canvas.getBoundingClientRect();
    return Math.abs(r.width - box.width) <= 2 && Math.abs(r.height - box.height) <= 2;
  });
  return whole[whole.length - 1] ?? null;
}

/**
 * Draw a quick preview of a region from the page as rendered on screen into `target`, fitting
 * `maxWidth` × `maxHeight` CSS pixels. Returns false when the page isn't rendered.
 */
export function drawCapturePreview(
  pageEl: HTMLElement,
  rect: CaptureRect,
  target: HTMLCanvasElement,
  maxWidth: number,
  maxHeight: number,
): boolean {
  const source = pageCanvas(pageEl);
  const ctx = target.getContext("2d");
  if (!source || !ctx) return false;
  const sx = rect.x * source.width;
  const sy = rect.y * source.height;
  const sw = Math.max(1, rect.width * source.width);
  const sh = Math.max(1, rect.height * source.height);
  const fit = Math.min(maxWidth / sw, maxHeight / sh);
  const ratio = window.devicePixelRatio || 1;
  const cssWidth = Math.max(1, Math.round(sw * fit));
  const cssHeight = Math.max(1, Math.round(sh * fit));
  target.style.width = `${cssWidth}px`;
  target.style.height = `${cssHeight}px`;
  target.width = Math.round(cssWidth * ratio);
  target.height = Math.round(cssHeight * ratio);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, target.width, target.height);
  return true;
}
