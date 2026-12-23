import { describe, expect, it } from "vitest";
import { activeIndex, firstEnabled, nextEnabled } from "@/components/editor/chrome/BlockMenuList";
import {
  describeDoc,
  docKey,
  normalizeHref,
  pagesLabel,
  paperSubtitle,
  toEditorFigure,
} from "@/components/editor/chrome/editorModel";
import { BLOCKS, filterBlocks } from "@/components/editor/blocks";
import { isAllowedHref } from "@/components/editor/extensions/link";
import { doc, footnote, h2, p, templateDoc } from "@/lib/notes/builders";

describe("normalizeHref", () => {
  it.each([
    ["example.org", "https://example.org"],
    ["  example.org/paper?x=1 ", "https://example.org/paper?x=1"],
    ["doi.org/10.1016/j.cell.2023.05.001", "https://doi.org/10.1016/j.cell.2023.05.001"],
    ["name@example.org", "mailto:name@example.org"],
    ["https://example.org", "https://example.org"],
    ["mailto:a@b.org", "mailto:a@b.org"],
    ["#sec_methods", "#sec_methods"],
    ["/papers/1", "/papers/1"],
    ["", ""],
    ["   ", ""],
  ])("%j → %j", (input, expected) => {
    expect(normalizeHref(input)).toBe(expected);
  });

  it("leaves unsafe schemes alone, so the link check still refuses them", () => {
    for (const input of ["javascript:alert(1)", "data:text/html,x", "//evil.example"]) {
      const href = normalizeHref(input);
      expect(href).toBe(input);
      expect(isAllowedHref(href)).toBe(false);
    }
  });
});

describe("pagesLabel / paperSubtitle", () => {
  it("counts the pages of a range", () => {
    expect(pagesLabel("2541–2558")).toBe("18 pages");
    expect(pagesLabel("10 - 21")).toBe("12 pages");
    expect(pagesLabel("7-7")).toBe("1 page");
  });

  it("keeps anything else as written", () => {
    expect(pagesLabel("e1234")).toBe("pp. e1234");
    expect(pagesLabel("20-10")).toBe("pp. 20-10");
    expect(pagesLabel(null)).toBeNull();
    expect(pagesLabel("  ")).toBeNull();
  });

  it("joins citation, journal and pages", () => {
    expect(paperSubtitle({ citation: "Lee et al. 2023", journal: "Cell", pages: "2541–2558" })).toBe(
      "Lee et al. 2023 · Cell · 18 pages",
    );
    expect(paperSubtitle({ citation: "Lee et al. 2023", journal: null, pages: null })).toBe("Lee et al. 2023");
  });
});

describe("describeDoc / docKey", () => {
  it("summarises words, sections and footnotes like the entry page", () => {
    const info = describeDoc(
      doc(h2("Paper details", "paper_details"), h2("Methods"), p("Two words", footnote("Note."))),
    );
    expect(info.words).toBe(4);
    expect(info.sections.map((s) => [s.title, s.filled])).toEqual([
      ["Paper details", true],
      ["Methods", true],
    ]);
    expect(info.filled).toBe(2);
    expect(info.hasFootnotes).toBe(true);
  });

  it("counts an empty template's sections as unfilled (auto sections excepted)", () => {
    const info = describeDoc(templateDoc(["Paper details", "Methods", "Tags"]));
    expect(info.filled).toBe(2);
    expect(info.sections).toHaveLength(3);
    expect(info.hasFootnotes).toBe(false);
  });

  it("compares documents in their canonical form", () => {
    const a = doc(p("Same"));
    const withTrailing = { ...a, content: [...a.content, { type: "paragraph" as const }] };
    expect(docKey(withTrailing)).toBe(docKey(a));
    expect(docKey(doc(p("Other")))).not.toBe(docKey(a));
  });
});

describe("toEditorFigure", () => {
  it("maps the server's figure to the node views' shape", () => {
    expect(toEditorFigure({ id: "f1", url: null, label: "Fig 2B", title: "T", caption: "Cap", page: 5 })).toEqual({
      id: "f1",
      url: null,
      label: "Fig 2B",
      title: "T",
      caption: "Cap",
      figureType: null,
      sourcePage: 5,
    });
  });
});

describe("block menu keyboard helpers", () => {
  // "Code block", "Comment" (not available yet), "Finding", "Table" …
  const items = filterBlocks("co");

  it("skips blocks that aren't available yet", () => {
    const disabled = items.findIndex((b) => b.disabledReason);
    expect(disabled).toBeGreaterThanOrEqual(0);
    expect(firstEnabled(items)).not.toBe(disabled);
    for (let i = 0; i < items.length; i++) {
      for (const step of [1, -1] as const) {
        const next = nextEnabled(items, i, step);
        expect(items[next]?.disabledReason).toBeUndefined();
      }
    }
  });

  it("wraps around", () => {
    const enabled = BLOCKS.filter((b) => !b.disabledReason);
    expect(nextEnabled(enabled, enabled.length - 1, 1)).toBe(0);
    expect(nextEnabled(enabled, 0, -1)).toBe(enabled.length - 1);
  });

  it("highlights the first usable block until one is picked for the current query", () => {
    expect(activeIndex(BLOCKS, { query: "", index: -1 }, "")).toBe(firstEnabled(BLOCKS));
    expect(activeIndex(BLOCKS, { query: "", index: 3 }, "")).toBe(3);
    // Items for a new query (or that arrived after the query changed) start at the top again.
    expect(activeIndex(items, { query: "", index: 3 }, "co")).toBe(firstEnabled(items));
    expect(nextEnabled([], 0, 1)).toBe(-1);
  });
});
