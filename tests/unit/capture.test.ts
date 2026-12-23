import { describe, expect, it } from "vitest";
import {
  adjustRect,
  captureRenderSize,
  isTinyRect,
  MAX_CAPTURE_PIXELS,
  MAX_CAPTURE_SIDE,
  MIN_CAPTURE_WIDTH,
  rectFromPoints,
  roundRect,
} from "@/lib/pdf/capture";

const close = (rect: { x: number; y: number; width: number; height: number }) => ({
  x: Number(rect.x.toFixed(6)),
  y: Number(rect.y.toFixed(6)),
  width: Number(rect.width.toFixed(6)),
  height: Number(rect.height.toFixed(6)),
});

describe("rectFromPoints", () => {
  it("spans two points in any order", () => {
    expect(close(rectFromPoints({ x: 0.6, y: 0.5 }, { x: 0.2, y: 0.1 }))).toEqual({
      x: 0.2,
      y: 0.1,
      width: 0.4,
      height: 0.4,
    });
  });

  it("clamps to the page", () => {
    expect(close(rectFromPoints({ x: -0.2, y: 0.9 }, { x: 0.5, y: 1.4 }))).toEqual({
      x: 0,
      y: 0.9,
      width: 0.5,
      height: 0.1,
    });
  });
});

describe("adjustRect", () => {
  const start = { x: 0.2, y: 0.2, width: 0.4, height: 0.3 };

  it("moves without resizing and stays on the page", () => {
    expect(close(adjustRect(start, "move", 0.1, -0.1))).toEqual({ x: 0.3, y: 0.1, width: 0.4, height: 0.3 });
    expect(close(adjustRect(start, "move", 0.9, 0.9))).toEqual({ x: 0.6, y: 0.7, width: 0.4, height: 0.3 });
    expect(close(adjustRect(start, "move", -1, -1))).toEqual({ x: 0, y: 0, width: 0.4, height: 0.3 });
  });

  it("drags an edge or a corner", () => {
    expect(close(adjustRect(start, "e", 0.1, 0.5))).toEqual({ x: 0.2, y: 0.2, width: 0.5, height: 0.3 });
    expect(close(adjustRect(start, "nw", -0.1, -0.1))).toEqual({ x: 0.1, y: 0.1, width: 0.5, height: 0.4 });
    expect(close(adjustRect(start, "s", 0, 0.9))).toEqual({ x: 0.2, y: 0.2, width: 0.4, height: 0.8 });
  });

  it("flips when an edge passes the opposite one", () => {
    expect(close(adjustRect(start, "w", 0.6, 0))).toEqual({ x: 0.6, y: 0.2, width: 0.2, height: 0.3 });
  });
});

describe("isTinyRect", () => {
  it("is tiny when either side is under 12 px on screen", () => {
    expect(isTinyRect({ x: 0, y: 0, width: 0.01, height: 0.5 }, 800, 1000)).toBe(true);
    expect(isTinyRect({ x: 0, y: 0, width: 0.5, height: 0.011 }, 800, 1000)).toBe(true);
    expect(isTinyRect({ x: 0, y: 0, width: 0.02, height: 0.02 }, 800, 1000)).toBe(false);
  });
});

describe("roundRect", () => {
  it("rounds to 5 decimals and stays within the page", () => {
    expect(roundRect({ x: 0.123456789, y: 0.5, width: 0.876543219, height: 0.5000001 })).toEqual({
      x: 0.12346,
      y: 0.5,
      width: 0.87654,
      height: 0.5,
    });
  });
});

describe("captureRenderSize", () => {
  // A US letter page at scale 1 (PDF points).
  const page = { pageWidth: 612, pageHeight: 792 };

  it("renders at twice the device pixels shown", () => {
    const rect = { x: 0.1, y: 0.2, width: 0.5, height: 0.25 };
    const size = captureRenderSize({ rect, ...page, shownWidth: 700, pixelRatio: 1 });
    expect(size.width).toBe(1400);
    expect(size.scale).toBeCloseTo(1400 / 306);
    expect(size.height).toBe(Math.round(0.25 * 792 * size.scale));
    expect(size.x).toBe(Math.round(0.1 * 612 * size.scale));
    expect(size.y).toBe(Math.round(0.2 * 792 * size.scale));
  });

  it("is at least MIN_CAPTURE_WIDTH wide", () => {
    const rect = { x: 0, y: 0, width: 0.3, height: 0.2 };
    expect(captureRenderSize({ rect, ...page, shownWidth: 100, pixelRatio: 1 }).width).toBe(MIN_CAPTURE_WIDTH);
  });

  it("uses the device pixel ratio", () => {
    const rect = { x: 0, y: 0, width: 0.5, height: 0.2 };
    expect(captureRenderSize({ rect, ...page, shownWidth: 400, pixelRatio: 2 }).width).toBe(1600);
  });

  it("caps the longest side and the area", () => {
    const tall = captureRenderSize({
      rect: { x: 0, y: 0, width: 0.2, height: 1 },
      ...page,
      shownWidth: 200,
      pixelRatio: 2,
    });
    expect(tall.height).toBeLessThanOrEqual(MAX_CAPTURE_SIDE);
    const whole = captureRenderSize({
      rect: { x: 0, y: 0, width: 1, height: 1 },
      ...page,
      shownWidth: 3000,
      pixelRatio: 3,
    });
    expect(Math.max(whole.width, whole.height)).toBeLessThanOrEqual(MAX_CAPTURE_SIDE);
    expect(whole.width * whole.height).toBeLessThanOrEqual(MAX_CAPTURE_PIXELS);
  });
});
