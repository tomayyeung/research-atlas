"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** How far below the top of the scroll container a heading counts as "being read". */
const READING_LINE = 96;

/** The rendered (not display:none) element with `id` inside `root`. */
function find(root: HTMLElement, id: string): HTMLElement | null {
  const matches = root.querySelectorAll<HTMLElement>(`[id="${CSS.escape(id)}"]`);
  return [...matches].find((el) => el.getClientRects().length > 0) ?? null;
}

/**
 * Scroll-spy relative to a scroll container (not the window): the current entry is the last one
 * whose element has scrolled above the reading line; at the very bottom it's the last entry.
 * `pin(id)` (after clicking an outline entry) holds that entry until the user scrolls by hand, so
 * a section near the end stays current even though the bottom rule would pick the last one.
 * `root` holds the elements (the editor or the preview); `revision` re-runs it after edits.
 */
export function useScrollSpy(
  container: HTMLElement | null,
  root: HTMLElement | null,
  ids: string[],
  revision: unknown,
): { current: string | null; pin: (id: string) => void } {
  const [current, setCurrent] = useState<string | null>(null);
  const pinned = useRef<string | null>(null);
  const key = ids.join(" ");

  useEffect(() => {
    if (!container || !root) return;
    const list = key ? key.split(" ") : [];
    let frame = 0;
    const update = () => {
      frame = 0;
      if (pinned.current && list.includes(pinned.current)) return setCurrent(pinned.current);
      if (list.length === 0) return setCurrent(null);
      const line = container.getBoundingClientRect().top + READING_LINE;
      let active = list[0]!;
      for (const id of list) {
        const el = find(root, id);
        if (el && el.getBoundingClientRect().top <= line) active = id;
      }
      const atBottom = container.scrollTop + container.clientHeight >= container.scrollHeight - 4;
      if (atBottom && container.scrollTop > 0) active = list[list.length - 1]!;
      setCurrent(active);
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(update);
    };
    const unpin = () => {
      pinned.current = null;
    };
    const userEvents = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    schedule();
    container.addEventListener("scroll", schedule, { passive: true });
    for (const name of userEvents) container.addEventListener(name, unpin, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      container.removeEventListener("scroll", schedule);
      for (const name of userEvents) container.removeEventListener(name, unpin);
      window.removeEventListener("resize", schedule);
    };
  }, [container, root, key, revision]);

  const pin = useCallback((id: string) => {
    pinned.current = id;
    setCurrent(id);
  }, []);

  return { current, pin };
}

/** Scroll `container` so the element with `id` (inside `root`) sits near its top. */
export function scrollToId(container: HTMLElement, root: HTMLElement, id: string, behavior: ScrollBehavior = "smooth") {
  const el = find(root, id);
  if (!el) return;
  const top = container.scrollTop + el.getBoundingClientRect().top - container.getBoundingClientRect().top - 24;
  container.scrollTo({ top: Math.max(0, top), behavior });
}
