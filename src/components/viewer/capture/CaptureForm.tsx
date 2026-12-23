"use client";

import { Popover as RPopover } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { FigureDetailsFields, type FigureDetailsValue } from "@/components/figures/FigureDetailsFields";
import { Icon } from "@/components/icons/Icon";
import { Button } from "@/components/ui/Button";
import { Popover, PopoverAnchor } from "@/components/ui/overlays";
import type { FigureType } from "@/lib/figures/model";
import { drawCapturePreview } from "./render";
import type { CaptureStore } from "./store";

const ID_PREFIX = "capture-figure";
const PREVIEW_WIDTH = 330;
const PREVIEW_HEIGHT = 150;

/** The region as it looks on screen, redrawn as the rectangle is adjusted. */
function CapturePreview({
  store,
  pageElement,
}: {
  store: CaptureStore;
  pageElement: (page: number) => HTMLElement | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const draft = store.get();
      const canvas = canvasRef.current;
      const pageEl = draft ? pageElement(draft.page) : null;
      if (!draft || !canvas || !pageEl) return;
      setMissing(!drawCapturePreview(pageEl, draft.rect, canvas, PREVIEW_WIDTH, PREVIEW_HEIGHT));
    };
    draw();
    const unsubscribe = store.subscribe(() => {
      if (!frame) frame = requestAnimationFrame(draw);
    });
    return () => {
      unsubscribe();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [store, pageElement]);

  return (
    <div className="flex h-[166px] items-center justify-center border border-line bg-subtle p-2">
      <canvas ref={canvasRef} aria-label="Preview of the captured region" role="img" hidden={missing} />
      {missing && <span className="text-caption text-fg-3">Preview not available</span>}
    </div>
  );
}

/**
 * Capture figure's form (brief §6.7): anchored beside the capture rectangle (following it as it's
 * adjusted or the PDF scrolls, and kept on screen), with a preview, the figure's details and
 * Save / Cancel. Clicks on the PDF don't close it: they adjust or redraw the rectangle.
 */
export function CaptureForm({
  page,
  store,
  container,
  pageElement,
  details,
  onDetails,
  types,
  onTypesChange,
  saving,
  onSave,
  onCancel,
  onRedraw,
}: {
  /** The page of the rectangle; null closes the form. */
  page: number | null;
  store: CaptureStore;
  /** The PDF's scrolling element (the anchor follows its scrolling). */
  container: HTMLElement | null;
  pageElement: (page: number) => HTMLElement | null;
  details: FigureDetailsValue;
  onDetails: (value: FigureDetailsValue) => void;
  types: FigureType[];
  onTypesChange: (types: FigureType[]) => void;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
  onRedraw: () => void;
}) {
  // A virtual anchor: the rectangle's box on screen, measured whenever the popover repositions.
  // One stable object (Radix reads the ref once); it reads the latest props through `latest`.
  const latest = useRef({ store, pageElement, container });
  useEffect(() => {
    latest.current = { store, pageElement, container };
  });
  const [virtualAnchor] = useState(() => ({
    /** Floating UI listens for scrolling in this element's scroll parents. */
    get contextElement(): Element | undefined {
      return latest.current.container ?? undefined;
    },
    getBoundingClientRect(): DOMRect {
      const { store, pageElement } = latest.current;
      const draft = store.get();
      const pageEl = draft ? pageElement(draft.page) : null;
      if (!draft || !pageEl) return new DOMRect();
      const box = pageEl.getBoundingClientRect();
      return new DOMRect(
        box.left + draft.rect.x * box.width,
        box.top + draft.rect.y * box.height,
        draft.rect.width * box.width,
        draft.rect.height * box.height,
      );
    },
  }));
  const anchor = useRef(virtualAnchor);

  return (
    <Popover open={page !== null}>
      <PopoverAnchor virtualRef={anchor} />
      <RPopover.Portal>
        <RPopover.Content
          aria-label="Capture figure"
          side="right"
          align="start"
          sideOffset={12}
          collisionPadding={12}
          updatePositionStrategy="always"
          // Clicks on the PDF adjust or redraw the rectangle; only Cancel / Esc / Save close.
          onInteractOutside={(e) => e.preventDefault()}
          onFocusOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={() => onCancel()}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            requestAnimationFrame(() => document.getElementById(`${ID_PREFIX}-label`)?.focus());
          }}
          onCloseAutoFocus={(e) => e.preventDefault()}
          className="z-50 flex max-h-[var(--radix-popover-content-available-height)] w-[360px] flex-col border border-line-strong bg-surface shadow-popover"
        >
          {page !== null && (
            <form
              className="flex min-h-0 flex-1 flex-col"
              onSubmit={(e) => {
                e.preventDefault();
                if (!saving) onSave();
              }}
            >
              <div className="flex items-center gap-2 border-b border-line py-2 pr-2 pl-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-title">Capture figure</h2>
                  <p className="text-caption text-fg-3">From page {page} · saved to Figures</p>
                </div>
                <button
                  type="button"
                  aria-label="Cancel capture"
                  title="Cancel (Esc)"
                  onClick={onCancel}
                  className="inline-flex size-7 items-center justify-center text-fg-2 hover:bg-subtle hover:text-fg"
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
                <div className="flex flex-col gap-1.5">
                  <CapturePreview store={store} pageElement={pageElement} />
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 text-caption text-fg-3">Drag the edges to adjust.</p>
                    <button
                      type="button"
                      onClick={onRedraw}
                      disabled={saving}
                      className="text-body-sm whitespace-nowrap text-link hover:underline disabled:cursor-not-allowed disabled:text-fg-3 disabled:no-underline"
                    >
                      Redraw
                    </button>
                  </div>
                </div>
                <FigureDetailsFields
                  value={details}
                  onChange={onDetails}
                  types={types}
                  onTypesChange={onTypesChange}
                  idPrefix={ID_PREFIX}
                  fixedSource={{ source: "main", page }}
                  disabled={saving}
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-line bg-subtle px-3 py-2.5">
                <Button onClick={onCancel} disabled={saving}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" icon="check" disabled={saving}>
                  {saving ? "Saving…" : "Save figure"}
                </Button>
              </div>
            </form>
          )}
        </RPopover.Content>
      </RPopover.Portal>
    </Popover>
  );
}
