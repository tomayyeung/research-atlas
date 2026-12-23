"use client";

import type { CapturedRegion } from "@/lib/data/figures";
import type { CaptureRect } from "@/lib/figures/model";
import { CAPTURE_GRIPS, type CaptureGrip } from "@/lib/pdf/capture";
import { useCaptureDraft, type CaptureStore } from "./store";

const pct = (n: number) => `${n * 100}%`;
const box = (r: CaptureRect) => ({ left: pct(r.x), top: pct(r.y), width: pct(r.width), height: pct(r.height) });

const GRIP_CURSOR: Record<CaptureGrip, string> = {
  move: "move",
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  nw: "nwse-resize",
  se: "nwse-resize",
};

/** Grip centers, as fractions of the rectangle. */
const GRIP_AT: Record<Exclude<CaptureGrip, "move">, [number, number]> = {
  nw: [0, 0],
  n: [0.5, 0],
  ne: [1, 0],
  e: [1, 0.5],
  se: [1, 1],
  s: [0.5, 1],
  sw: [0, 1],
  w: [0, 0.5],
};

/**
 * A figure already captured from this page: a subtle dashed outline with its label (shown in
 * Capture figure mode), or emphasized when the viewer was opened to show it (Show in PDF).
 */
export function CapturedRegionOutline({ region, emphasized }: { region: CapturedRegion; emphasized: boolean }) {
  const label = region.label?.trim() || "Figure";
  return (
    <div
      className="ra-capture-region"
      data-figure-id={region.id}
      data-emphasis={emphasized ? "true" : undefined}
      style={box(region.rect)}
    >
      <span className="ra-capture-region-label">{label}</span>
    </div>
  );
}

/**
 * The capture rectangle on its page: dashed outline, the rest of the page dimmed, and (once drawn)
 * grips to resize it and its body to move it. Drags are handled by the viewer (useCaptureTool),
 * which finds the grip from `data-capture-grip`.
 */
export function CaptureDraftRect({ page, store }: { page: number; store: CaptureStore }) {
  const draft = useCaptureDraft(store);
  if (!draft || draft.page !== page) return null;
  const { rect, drawing } = draft;
  return (
    <>
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="ra-capture-dim" style={box(rect)} />
      </div>
      <div
        className="ra-capture-draft"
        data-drawing={drawing ? "true" : undefined}
        data-capture-grip={drawing ? undefined : "move"}
        style={{ ...box(rect), cursor: drawing ? undefined : GRIP_CURSOR.move }}
      >
        {!drawing &&
          CAPTURE_GRIPS.map((grip) => {
            const [gx, gy] = GRIP_AT[grip];
            return (
              <span
                key={grip}
                aria-hidden
                data-capture-grip={grip}
                className="ra-capture-grip"
                style={{ left: pct(gx), top: pct(gy), cursor: GRIP_CURSOR[grip] }}
              />
            );
          })}
      </div>
    </>
  );
}
