import { describe, expect, it } from "vitest";
import { buildTextIndex, joinSelectedText, locateQuote, normalizeQuote, type TextPiece } from "@/lib/pdf/quote-index";
import { hitRects, normalizeRects, parseRects, rectsOrigin, rectsSchema } from "@/lib/pdf/rects";
import { findHeadings, headingLabel, joinLines, sectionAt, snippets } from "@/lib/pdf/text";
import { parseViewerOrigin, viewerHref, viewerReturnHref } from "@/lib/pdf/links";

const text = (t: string): TextPiece => ({ kind: "text", text: t });
const br: TextPiece = { kind: "break" };

describe("headingLabel", () => {
  it("recognizes bare section headings with numbering, case and punctuation variations", () => {
    expect(headingLabel("Introduction")).toBe("Introduction");
    expect(headingLabel("RESULTS")).toBe("Results");
    expect(headingLabel("2. Materials and Methods")).toBe("Materials and methods");
    expect(headingLabel("II. Discussion:")).toBe("Discussion");
    expect(headingLabel("STAR★Methods")).toBe("STAR Methods");
    expect(headingLabel("  References  ")).toBe("References");
  });

  it("ignores sentences and unknown headings", () => {
    expect(headingLabel("Results from the screen were robust")).toBeNull();
    expect(headingLabel("Introduction to the problem of mitophagy in neurons and beyond")).toBeNull();
    expect(headingLabel("Figure 2")).toBeNull();
    expect(headingLabel("")).toBeNull();
  });
});

describe("joinLines", () => {
  it("joins lines with spaces and undoes hyphenation only between lower-case letters", () => {
    expect(joinLines(["the factors that license its stabil-", "ization remain unknown"])).toBe(
      "the factors that license its stabilization remain unknown",
    );
    expect(joinLines(["PINK1-", "dependent mitophagy"])).toBe("PINK1- dependent mitophagy");
    expect(joinLines(["  two   spaces ", "", "next"])).toBe("two spaces next");
  });
});

describe("findHeadings / sectionAt", () => {
  const headings = new Map([
    [2, findHeadings([{ text: "Introduction", x: 0.08, y: 0.1 }])],
    [3, findHeadings([{ text: "Results", x: 0.55, y: 0.4 }])],
  ]);

  it("on two-column pages, returns the last heading before the point, reading the left column first", () => {
    const two = { twoColumn: true };
    expect(sectionAt(headings, 2, 0.1, 0.5, two)).toBe("Introduction");
    // Page 3, left column: still Introduction (Results starts in the right column).
    expect(sectionAt(headings, 3, 0.1, 0.9, two)).toBe("Introduction");
    // Right column below the heading.
    expect(sectionAt(headings, 3, 0.6, 0.6, two)).toBe("Results");
    // Right column above the heading.
    expect(sectionAt(headings, 3, 0.6, 0.2, two)).toBe("Introduction");
    // Later pages inherit the last heading.
    expect(sectionAt(headings, 7, 0.1, 0.1, two)).toBe("Results");
    expect(sectionAt(headings, 1, 0.1, 0.1, two)).toBeNull();
  });

  it("on single-column pages, orders by height only", () => {
    const page = new Map([
      [
        1,
        [
          { label: "Introduction", x: 0.1, y: 0.1 },
          { label: "Methods", x: 0.1, y: 0.7 },
        ],
      ],
    ]);
    // A selection starting mid-line (right half) above Methods is still in the Introduction.
    expect(sectionAt(page, 1, 0.6, 0.3)).toBe("Introduction");
    expect(sectionAt(page, 1, 0.2, 0.8)).toBe("Methods");
  });

  it("accepts a plain object keyed by page", () => {
    expect(sectionAt({ 2: [{ label: "Methods", x: 0.1, y: 0.2 }] }, 2, 0.1, 0.3)).toBe("Methods");
  });
});

describe("snippets", () => {
  it("cuts context around each match, case-insensitively, and counts all matches", () => {
    const page = "PINK1 accumulates on mitochondria. Loss of PINK1 blocks this. pink1 again.";
    const result = snippets(page, "pink1", 2, 12);
    expect(result.count).toBe(3);
    expect(result.items).toHaveLength(2);
    expect(result.items[0].match).toBe("PINK1");
    expect(result.items[1]).toMatchObject({ match: "PINK1" });
    expect(result.items[1].before.startsWith("…")).toBe(true);
  });

  it("returns nothing for an empty query", () => {
    expect(snippets("text", "  ")).toEqual({ count: 0, items: [] });
  });
});

describe("quote index", () => {
  it("normalizes quotes, dashes, case and whitespace", () => {
    expect(normalizeQuote("  “Loss”  of\u00a0PINK1 — fast ")).toBe('"loss" of pink1 - fast');
  });

  it("finds a quote across text items and line breaks, mapping back to item offsets", () => {
    const pieces = [text("Although PINK1 accumulation is the first"), br, text("committed step of mitophagy.")];
    const spans = locateQuote(buildTextIndex(pieces), "accumulation is the first committed step");
    expect(spans).toEqual([
      { piece: 0, start: 15, end: 40 },
      { piece: 2, start: 0, end: 14 },
    ]);
  });

  it("joins hyphenated line breaks when matching", () => {
    const pieces = [text("license its stabil-"), br, text("ization remain unknown")];
    expect(locateQuote(buildTextIndex(pieces), "its stabilization remain")).not.toBeNull();
  });

  it("keeps the hyphen after an upper-case letter, matching how selections are joined", () => {
    const pieces = [text("PINK1 and ABC-"), br, text("dependent import")];
    const quote = joinSelectedText(pieces);
    expect(quote).toBe("PINK1 and ABC- dependent import");
    expect(locateQuote(buildTextIndex(pieces), quote)).not.toBeNull();
  });

  it("falls back to ignoring spaces when the PDF has no space items", () => {
    const pieces = [text("Lossof"), text("anyofthe"), text("topfourhits")];
    const spans = locateQuote(buildTextIndex(pieces), "Loss of any of the top four hits");
    expect(spans?.map((s) => s.piece)).toEqual([0, 1, 2]);
  });

  it("returns null when the quote isn't on the page", () => {
    expect(locateQuote(buildTextIndex([text("Something else entirely")]), "PINK1 accumulation")).toBeNull();
  });

  it("joins selected text with spaces at line breaks, keeping case", () => {
    expect(
      joinSelectedText([text("Loss of any of the top four hits was suffi-"), br, text("cient to stabilize")]),
    ).toBe("Loss of any of the top four hits was sufficient to stabilize");
    expect(joinSelectedText([text("PINK1"), br, text("Parkin")])).toBe("PINK1 Parkin");
  });
});

describe("highlight rects", () => {
  it("merges pieces on one line, drops slivers and normalizes to the page", () => {
    const rects = normalizeRects(
      [
        { left: 100, top: 100, right: 200, bottom: 114 },
        { left: 203, top: 100, right: 300, bottom: 114 }, // same line, small gap
        { left: 100, top: 118, right: 250, bottom: 132 }, // next line
        { left: 50, top: 50, right: 50.5, bottom: 60 }, // sliver
      ],
      1000,
      1000,
    );
    expect(rects).toEqual([
      { x: 0.1, y: 0.1, width: 0.2, height: 0.014 },
      { x: 0.1, y: 0.118, width: 0.15, height: 0.014 },
    ]);
  });

  it("drops boxes nested in another and clamps to the page", () => {
    const rects = normalizeRects(
      [
        { left: -10, top: 10, right: 110, bottom: 30 },
        { left: 20, top: 12, right: 60, bottom: 28 },
      ],
      100,
      100,
    );
    expect(rects).toEqual([{ x: 0, y: 0.1, width: 1, height: 0.2 }]);
  });

  it("validates stored rects", () => {
    expect(rectsSchema.safeParse([{ x: 0.1, y: 0.1, width: 0.2, height: 0.05 }]).success).toBe(true);
    expect(rectsSchema.safeParse([{ x: 0.9, y: 0.1, width: 0.2, height: 0.05 }]).success).toBe(false);
    expect(rectsSchema.safeParse([{ x: -0.1, y: 0, width: 0.1, height: 0.1 }]).success).toBe(false);
    expect(parseRects([{ x: 0.1, y: 0.1, width: 0.1, height: 0.1 }, { x: "bad" }, null])).toHaveLength(1);
    expect(parseRects("nope")).toEqual([]);
  });

  it("finds the reading origin and hit-tests points", () => {
    const rects = [
      { x: 0.5, y: 0.3, width: 0.2, height: 0.02 },
      { x: 0.1, y: 0.2, width: 0.3, height: 0.02 },
    ];
    expect(rectsOrigin(rects)).toEqual({ x: 0.1, y: 0.2 });
    expect(rectsOrigin([])).toEqual({ x: 0, y: 0 });
    expect(hitRects(rects, 0.2, 0.21)).toBe(true);
    expect(hitRects(rects, 0.45, 0.25)).toBe(false);
  });
});

describe("viewer links", () => {
  it("builds viewer URLs with only the parameters given", () => {
    expect(viewerHref("p1")).toBe("/papers/p1/pdf");
    expect(viewerHref("p1", { page: 4, highlight: "h1", from: "editor", find: true })).toBe(
      "/papers/p1/pdf?page=4&highlight=h1&from=editor&find=1",
    );
    expect(viewerHref("p1", { page: 2, from: "entry" })).toBe("/papers/p1/pdf?page=2");
  });

  it("returns to where the viewer was opened from", () => {
    expect(viewerReturnHref("p1", "editor")).toBe("/papers/p1/edit");
    expect(viewerReturnHref("p1", "entry")).toBe("/papers/p1");
    expect(parseViewerOrigin("editor")).toBe("editor");
    expect(parseViewerOrigin("elsewhere")).toBe("entry");
  });
});
