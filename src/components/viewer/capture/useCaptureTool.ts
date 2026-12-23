"use client";

import { useEffect, useSyncExternalStore } from "react";
import { adjustRect, isTinyRect, rectFromPoints, type CaptureGrip, type CapturePoint } from "@/lib/pdf/capture";
import { pageAtPoint } from "../selection";
import type { CaptureDraft, CaptureStore } from "./store";

/** Pointer travel (CSS px) before a press becomes a drag. */
const DRAG_START_PX = 3;

type Drag = {
  pointerId: number;
  page: number;
  pageEl: HTMLElement;
  /** null: drawing a new rectangle. */
  grip: CaptureGrip | null;
  /** Where the press started, normalized to the page. */
  origin: CapturePoint;
  client: { x: number; y: number };
  /** The rectangle before this drag (restored if it's cancelled or too small). */
  previous: CaptureDraft | null;
  moved: boolean;
};

function pointOn(pageEl: HTMLElement, clientX: number, clientY: number) {
  const box = pageEl.getBoundingClientRect();
  return {
    point: { x: (clientX - box.left) / box.width, y: (clientY - box.top) / box.height },
    width: box.width,
    height: box.height,
  };
}

/**
 * Capture figure's pointer handling on the PDF: press and drag on a page draws a rectangle
 * (clamped to that page; tiny drags are ignored), dragging its grips or body adjusts it, and a new
 * drag replaces it. Escape cancels a drag in progress. Returns the page whose rectangle is ready
 * for the form (null while there's none or one is being drawn).
 */
export function useCaptureTool({
  container,
  active,
  store,
  pageElement,
}: {
  container: HTMLElement | null;
  active: boolean;
  store: CaptureStore;
  pageElement: (page: number) => HTMLElement | null;
}): number | null {
  const readyPage = useSyncExternalStore(
    store.subscribe,
    () => {
      const draft = store.get();
      return draft && !draft.drawing ? draft.page : null;
    },
    () => null,
  );

  useEffect(() => {
    if (!container || !active) return;
    let drag: Drag | null = null;

    const release = (pointerId: number) => {
      try {
        if (container.hasPointerCapture(pointerId)) container.releasePointerCapture(pointerId);
      } catch {
        // Already released.
      }
    };

    const end = (cancelled: boolean) => {
      const d = drag;
      if (!d) return;
      drag = null;
      release(d.pointerId);
      const current = store.get();
      const page = d.pageEl.getBoundingClientRect();
      if (cancelled || !d.moved || !current || isTinyRect(current.rect, page.width, page.height)) {
        store.set(d.previous);
        return;
      }
      store.set({ ...current, drawing: false });
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || drag) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("[data-viewer-popup], a")) return;
      const current = store.get();
      const gripEl = target?.closest<HTMLElement>("[data-capture-grip]");
      let page: number;
      let grip: CaptureGrip | null = null;
      if (gripEl && current && !current.drawing) {
        page = current.page;
        grip = gripEl.dataset.captureGrip as CaptureGrip;
      } else {
        const at = pageAtPoint(container, e.clientX, e.clientY);
        if (!at) return;
        page = at.page;
      }
      const pageEl = pageElement(page);
      if (!pageEl) return;
      // No text selection, focus change or native image drag: this press draws.
      e.preventDefault();
      try {
        container.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is gone already; moves still arrive while it's over the PDF.
      }
      drag = {
        pointerId: e.pointerId,
        page,
        pageEl,
        grip,
        origin: pointOn(pageEl, e.clientX, e.clientY).point,
        client: { x: e.clientX, y: e.clientY },
        previous: current && !current.drawing ? current : null,
        moved: false,
      };
    };

    const onPointerMove = (e: PointerEvent) => {
      const d = drag;
      if (!d || e.pointerId !== d.pointerId) return;
      if (!d.moved) {
        if (Math.abs(e.clientX - d.client.x) < DRAG_START_PX && Math.abs(e.clientY - d.client.y) < DRAG_START_PX) {
          return;
        }
        d.moved = true;
      }
      // Measured on every move: the PDF may scroll (wheel) during the drag.
      const { point } = pointOn(d.pageEl, e.clientX, e.clientY);
      if (d.grip && d.previous) {
        const rect = adjustRect(d.previous.rect, d.grip, point.x - d.origin.x, point.y - d.origin.y);
        store.set({ page: d.page, rect, drawing: false });
      } else {
        store.set({ page: d.page, rect: rectFromPoints(d.origin, point), drawing: true });
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (drag && e.pointerId === drag.pointerId) end(false);
    };
    const onPointerCancel = (e: PointerEvent) => {
      if (drag && e.pointerId === drag.pointerId) end(true);
    };
    // Before Radix's Escape handling (document, capture phase): Esc during a drag only cancels the drag.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !drag) return;
      e.preventDefault();
      e.stopPropagation();
      end(true);
    };

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onKeyDown, true);
      if (drag) {
        release(drag.pointerId);
        drag = null;
      }
      // Leaving the tool drops the rectangle.
      store.set(null);
    };
  }, [container, active, store, pageElement]);

  return readyPage;
}
