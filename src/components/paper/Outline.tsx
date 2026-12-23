"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { currentEntryIndex, readingLine, SCROLL_KEYS } from "./scrollSpy";

export type OutlineEntry = { id: string; title: string; filled: boolean };

/**
 * How long an outline click's own scroll may take to start (a busy page, say while the PDF
 * renders, can hold back its first frame), and, in browsers without `scrollend`, how long the
 * page has to stop moving before that scroll counts as done.
 */
const START_MS = 1000;
const SETTLE_MS = 200;

/** The rendered element with `id`: pages Next keeps hidden can hold one with the same id ("footnotes"). */
function findTarget(id: string): HTMLElement | null {
  const matches = document.querySelectorAll<HTMLElement>(`[id="${CSS.escape(id)}"]`);
  return [...matches].find((el) => el.getClientRects().length > 0) ?? null;
}

/** An outline click's hold on the current entry; `moving` while the page scrolls to it. */
type Hold = { moving: boolean; timer: number };

/**
 * "On this page" outline with scroll-spy (design 52:807). The current section is the last one
 * whose heading has reached the reading line (see scrollSpy.ts). A clicked entry stays current
 * while the page scrolls to it and afterwards, until the user scrolls again: sections near the
 * end can't scroll their heading up to the line, so the scroll-spy alone would pick another.
 */
export function Outline({ entries, emptyMessage }: { entries: OutlineEntry[]; emptyMessage?: string }) {
  const [current, setCurrent] = useState<string | null>(entries[0]?.id ?? null);
  const hold = useRef<Hold | null>(null);
  const key = entries.map((e) => e.id).join(" ");

  useEffect(() => {
    const ids = key ? key.split(" ") : [];
    if (ids.length === 0) return;
    let frame = 0;
    const scrollEnds = "onscrollend" in document;
    const measure = () => {
      frame = 0;
      if (hold.current) return;
      const line = readingLine({
        viewportHeight: window.innerHeight,
        scrollY: window.scrollY,
        maxScroll: document.documentElement.scrollHeight - window.innerHeight,
      });
      const tops = ids.map((id) => findTarget(id)?.getBoundingClientRect().top ?? null);
      setCurrent(ids[currentEntryIndex(tops, line)]!);
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(measure);
    };
    const release = () => {
      if (!hold.current) return;
      window.clearTimeout(hold.current.timer);
      hold.current = null;
      schedule();
    };
    // The click's own scroll is over: the page's next scroll is the user's and hands back to the
    // scroll-spy. A wheel, touch or scroll key ends it too, but doesn't release the hold by itself:
    // one over the paper panel or the outline, or at the end of the page, doesn't move the page.
    const endOwnScroll = () => {
      const h = hold.current;
      if (!h) return;
      window.clearTimeout(h.timer);
      h.moving = false;
    };
    const onScroll = () => {
      const h = hold.current;
      if (!h) return schedule();
      if (!h.moving) return release();
      // Still the click's own scroll: it ends at `scrollend` or, without that, once the page stops.
      window.clearTimeout(h.timer);
      if (!scrollEnds) h.timer = window.setTimeout(endOwnScroll, SETTLE_MS);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (SCROLL_KEYS.has(e.key)) endOwnScroll();
    };

    schedule();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scrollend", endOwnScroll);
    window.addEventListener("wheel", endOwnScroll, { passive: true });
    window.addEventListener("touchstart", endOwnScroll, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      if (hold.current) window.clearTimeout(hold.current.timer);
      hold.current = null;
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("scrollend", endOwnScroll);
      window.removeEventListener("wheel", endOwnScroll);
      window.removeEventListener("touchstart", endOwnScroll);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", schedule);
    };
  }, [key]);

  if (entries.length === 0) {
    return <p className="text-caption text-fg-3">{emptyMessage}</p>;
  }

  return (
    <ol className="flex flex-col gap-0.5">
      {entries.map((entry) => {
        const isCurrent = entry.id === current;
        return (
          <li key={entry.id}>
            <a
              href={`#${entry.id}`}
              aria-current={isCurrent ? "location" : undefined}
              onClick={(e) => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                const el = findTarget(entry.id);
                if (!el) return;
                e.preventDefault();
                if (hold.current) window.clearTimeout(hold.current.timer);
                const h: Hold = { moving: true, timer: 0 };
                // If the page doesn't need to move, the hold just stays until the user scrolls.
                h.timer = window.setTimeout(() => {
                  h.moving = false;
                }, START_MS);
                hold.current = h;
                setCurrent(entry.id);
                const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
                el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
                history.replaceState(null, "", `#${entry.id}`);
              }}
              className={clsx(
                "flex h-[26px] items-center gap-2 py-1 pr-2 pl-2.5",
                isCurrent
                  ? "border-l-2 border-neutral-strong bg-selected pl-2 text-label text-fg"
                  : "text-body-sm hover:bg-selected/60",
                !isCurrent && (entry.filled ? "text-fg" : "text-fg-3"),
              )}
            >
              <span
                aria-hidden
                className={clsx("size-[7px] shrink-0", entry.filled ? "bg-ok" : "border border-draft")}
              />
              <span className="min-w-0 flex-1 truncate">{entry.title}</span>
              <span className="sr-only">{entry.filled ? "(has notes)" : "(empty)"}</span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
