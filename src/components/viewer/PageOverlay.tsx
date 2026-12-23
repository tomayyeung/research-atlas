"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { CapturedRegion } from "@/lib/data/figures";
import type { HighlightInfo } from "@/lib/data/papers";
import type { HighlightRect } from "@/lib/pdf/rects";
import { CapturedRegionOutline } from "./capture/CaptureOverlay";

const pct = (n: number) => `${n * 100}%`;

/**
 * A popup anchored to a spot on the page (normalized rect), above it, or below it near the top of
 * the page. Kept inside the page horizontally. Lives in the page overlay, so it scrolls with the page.
 */
function PagePopup({ anchor, label, children }: { anchor: HighlightRect; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState<number | null>(null);
  const below = anchor.y < 0.07;

  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const width = el.offsetWidth;
    const hostWidth = host.clientWidth;
    const wanted = anchor.x * hostWidth;
    setLeft(Math.max(8, Math.min(wanted, hostWidth - width - 8)));
  }, [anchor.x, anchor.y, children]);

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={label}
      data-viewer-popup
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      // Keep the text selection while clicking the popup's buttons.
      onMouseDown={(e) => e.preventDefault()}
      className="pointer-events-auto absolute z-10 flex items-center gap-0.5 border border-line-strong bg-surface p-1 whitespace-nowrap shadow-popover"
      style={{
        left: left ?? pct(anchor.x),
        top: below ? `calc(${pct(anchor.y + anchor.height)} + 8px)` : `calc(${pct(anchor.y)} - 8px)`,
        transform: below ? undefined : "translateY(-100%)",
        visibility: left === null ? "hidden" : undefined,
      }}
    >
      {children}
    </div>
  );
}

/**
 * What's drawn on top of one rendered PDF page: saved highlights, the "Saved" marker, a popup,
 * and for Capture figure the page's captured figures and the capture rectangle.
 */
export function PageOverlay({
  highlights,
  activeId,
  savedMarkerId,
  popup,
  regions = [],
  showRegions = false,
  emphasizedRegionId = null,
  capture,
}: {
  /** This page's highlights. */
  highlights: HighlightInfo[];
  activeId: string | null;
  /** The highlight just saved: gets a "Saved" tag in the margin. */
  savedMarkerId: string | null;
  popup: { anchor: HighlightRect; label: string; content: ReactNode } | null;
  /** Figures captured from this page. */
  regions?: CapturedRegion[];
  /** Outline them all (Capture figure mode); otherwise only the emphasized one shows. */
  showRegions?: boolean;
  emphasizedRegionId?: string | null;
  /** The capture rectangle, when it's on this page. */
  capture?: ReactNode;
}) {
  const marked = savedMarkerId ? highlights.find((h) => h.id === savedMarkerId && h.rects.length) : undefined;
  const markerTop = marked ? Math.min(...marked.rects.map((r) => r.y)) : 0;
  return (
    <>
      {regions.map((r) =>
        showRegions || r.id === emphasizedRegionId ? (
          <CapturedRegionOutline key={r.id} region={r} emphasized={r.id === emphasizedRegionId} />
        ) : null,
      )}
      {highlights.map((h) =>
        h.rects.map((r, i) => (
          <div
            key={`${h.id}-${i}`}
            className="ra-hl-rect"
            data-highlight-id={h.id}
            data-active={h.id === activeId ? "true" : undefined}
            style={{ left: pct(r.x), top: pct(r.y), width: pct(r.width), height: pct(r.height) }}
          />
        )),
      )}
      {marked && (
        <span
          className="absolute left-0.5 bg-hl-bar px-1 py-px text-[11px] leading-[14px] font-medium text-on-accent"
          style={{ top: pct(markerTop) }}
        >
          Saved
        </span>
      )}
      {capture}
      {popup && (
        <PagePopup anchor={popup.anchor} label={popup.label}>
          {popup.content}
        </PagePopup>
      )}
    </>
  );
}
