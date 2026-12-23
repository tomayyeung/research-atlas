/**
 * The entry page's "On this page" scroll-spy (brief §6.4): the current section is the last heading
 * at or above the reading line, which slides down to the middle of the window over the last
 * stretch of scrolling, so the sections at the end of the notes aren't all skipped for the last one.
 */
import { describe, expect, it } from "vitest";
import { BOTTOM_READING_LINE, currentEntryIndex, READING_LINE, readingLine } from "@/components/paper/scrollSpy";

const viewportHeight = 1000;
const middle = viewportHeight * BOTTOM_READING_LINE;

describe("readingLine", () => {
  it("sits just under the header until the end of the page is near", () => {
    expect(readingLine({ viewportHeight, scrollY: 0, maxScroll: 2000 })).toBe(READING_LINE);
    expect(readingLine({ viewportHeight, scrollY: 1000, maxScroll: 2000 })).toBe(READING_LINE);
    expect(readingLine({ viewportHeight, scrollY: 2000 - (middle - READING_LINE), maxScroll: 2000 })).toBe(
      READING_LINE,
    );
  });

  it("slides down to the middle of the window over the last stretch of scrolling", () => {
    const ramp = middle - READING_LINE;
    const halfway = readingLine({ viewportHeight, scrollY: 2000 - ramp / 2, maxScroll: 2000 });
    expect(halfway).toBeCloseTo((READING_LINE + middle) / 2);
    expect(readingLine({ viewportHeight, scrollY: 2000, maxScroll: 2000 })).toBe(middle);
  });

  it("spreads the slide over the whole page when it scrolls less than that", () => {
    expect(readingLine({ viewportHeight, scrollY: 0, maxScroll: 100 })).toBe(READING_LINE);
    expect(readingLine({ viewportHeight, scrollY: 50, maxScroll: 100 })).toBeCloseTo((READING_LINE + middle) / 2);
    expect(readingLine({ viewportHeight, scrollY: 100, maxScroll: 100 })).toBe(middle);
  });

  it("stays put on a page that doesn't scroll, and copes with overscroll", () => {
    expect(readingLine({ viewportHeight, scrollY: 0, maxScroll: 0 })).toBe(READING_LINE);
    expect(readingLine({ viewportHeight, scrollY: 2050, maxScroll: 2000 })).toBe(middle);
    expect(readingLine({ viewportHeight, scrollY: -40, maxScroll: 2000 })).toBe(READING_LINE);
  });

  it("never rises above the usual line in a short window", () => {
    expect(readingLine({ viewportHeight: 200, scrollY: 500, maxScroll: 500 })).toBe(READING_LINE);
  });
});

describe("currentEntryIndex", () => {
  it("is the first entry before any heading reaches the line", () => {
    expect(currentEntryIndex([300, 600, 900], READING_LINE)).toBe(0);
    expect(currentEntryIndex([], READING_LINE)).toBe(0);
  });

  it("is the last heading at or above the line", () => {
    expect(currentEntryIndex([-400, -100, 120, 500], READING_LINE)).toBe(2);
    expect(currentEntryIndex([-400, -100, 121, 500], READING_LINE)).toBe(1);
  });

  it("skips headings that aren't on the page", () => {
    expect(currentEntryIndex([-400, null, 60, null], READING_LINE)).toBe(2);
  });

  it("at the bottom, picks the section being read rather than the last one", () => {
    // Headings of a demo paper at the bottom of a 1600×1000 window: Figures & images, Interpretation,
    // Limitations, Personal notes, Related research, Footnotes.
    const tops = [63, 399, 505, 605, 755, 869];
    const line = readingLine({ viewportHeight, scrollY: 1165, maxScroll: 1165 });
    expect(currentEntryIndex(tops, line)).toBe(1);
    // A little higher up, the earlier section is current again.
    const earlier = readingLine({ viewportHeight, scrollY: 1165 - 300, maxScroll: 1165 });
    expect(
      currentEntryIndex(
        tops.map((t) => t + 300),
        earlier,
      ),
    ).toBe(0);
  });
});
