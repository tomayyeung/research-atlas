/**
 * Scroll-spy rules for the entry page's "On this page" outline (brief §6.4). Pure, so they can be
 * tested without a browser.
 */

/** How far below the top of the window a section heading counts as reached (the header is 40px). */
export const READING_LINE = 120;

/** Where the reading line ends up when the page can't scroll any further: this far down the window. */
export const BOTTOM_READING_LINE = 0.5;

/**
 * The reading line, in pixels from the top of the window. Near the end of the page the last
 * sections' headings can't scroll up to the usual line, so over the last stretch of scrolling the
 * line slides down to the middle of the window: each of those sections becomes current in turn,
 * and at the very bottom it's the one being read rather than simply the last.
 */
export function readingLine({
  viewportHeight,
  scrollY,
  maxScroll,
}: {
  viewportHeight: number;
  scrollY: number;
  /** How far the page can scroll in all (scroll height minus window height). */
  maxScroll: number;
}): number {
  const end = Math.max(READING_LINE, viewportHeight * BOTTOM_READING_LINE);
  const ramp = Math.min(end - READING_LINE, maxScroll);
  if (ramp <= 0) return READING_LINE;
  const remaining = Math.max(0, maxScroll - scrollY);
  const progress = Math.min(1, Math.max(0, 1 - remaining / ramp));
  return READING_LINE + (end - READING_LINE) * progress;
}

/**
 * The current entry: the last one whose heading is at or above the reading line (`tops` are the
 * headings' tops relative to the window, in outline order; null when a heading isn't on the page).
 * Before the first heading reaches the line, the first entry is current.
 */
export function currentEntryIndex(tops: readonly (number | null)[], line: number): number {
  let index = 0;
  tops.forEach((top, i) => {
    if (top !== null && top <= line) index = i;
  });
  return index;
}

/** Keys that scroll the page: after one, the page's next scroll ends an outline click's hold on the current entry. */
export const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
