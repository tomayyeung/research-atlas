import { describe, expect, it } from "vitest";
import { figureOwners, ownedFigureIds, setFigureFinding } from "@/lib/figures/link";
import {
  compareFigures,
  figureHeading,
  figurePageLabel,
  figureSourceText,
  figuresSummary,
  figureTileText,
  filterFigures,
  groupFiguresByPaper,
  matchesFigureQuery,
  NO_FIGURE_FILTERS,
  sortFiguresFlat,
  type FigureItem,
  type FigurePaper,
} from "@/lib/figures/model";
import { figureUsage, figureUseLabel } from "@/lib/figures/usage";
import { blockquote, doc, figure, finding, h2, p, ul } from "@/lib/notes/builders";
import type { BlockNode, FindingNode } from "@/lib/notes/schema";

let n = 0;
function item(partial: Partial<FigureItem> = {}): FigureItem {
  n += 1;
  return {
    id: `fig-${n}`,
    paperId: "paper-1",
    url: null,
    width: 640,
    height: 400,
    label: null,
    title: "",
    caption: "",
    interpretation: "",
    typeId: null,
    source: "main",
    sourcePage: null,
    captureRect: null,
    findingId: null,
    isCover: false,
    createdAt: `2026-12-0${(n % 9) + 1}T00:00:00Z`,
    ...partial,
  };
}

function paper(id: string, partial: Partial<FigurePaper> = {}): FigurePaper {
  return {
    id,
    title: `Paper ${id}`,
    citation: `Author ${id}`,
    journal: null,
    hasPdf: true,
    pdfPageCount: 10,
    coverFigureId: null,
    hasNotes: true,
    findings: [],
    modifiedAt: "2026-12-01T00:00:00Z",
    ...partial,
  };
}

describe("figure display", () => {
  it("page chip text marks supplement pages", () => {
    expect(figurePageLabel({ source: "main", sourcePage: 5 })).toBe("p. 5");
    expect(figurePageLabel({ source: "supplement", sourcePage: 3 })).toBe("S p. 3");
    expect(figurePageLabel({ source: "main", sourcePage: null })).toBeNull();
  });

  it("heading joins label and title, falling back to the caption's first sentence", () => {
    expect(figureHeading({ label: "Fig 2B", title: "PINK1 on mitochondria", caption: "" })).toBe(
      "Fig 2B — PINK1 on mitochondria",
    );
    expect(figureHeading({ label: "Fig 2B", title: "", caption: "Long legend." })).toBe("Fig 2B");
    expect(figureHeading({ label: null, title: "", caption: "Confocal images. Scale bar 10 µm." })).toBe(
      "Confocal images.",
    );
    expect(figureHeading({ label: " ", title: " ", caption: "" })).toBe("Untitled figure");
  });

  it("tiles show the title, else the caption", () => {
    expect(figureTileText({ title: "Short", caption: "Long" })).toBe("Short");
    expect(figureTileText({ title: " ", caption: "Long" })).toBe("Long");
  });

  it("source text reads like the design", () => {
    expect(figureSourceText({ label: "Fig 2B", source: "main", sourcePage: 5 })).toBe("Fig. 2B · page 5");
    expect(figureSourceText({ label: "Fig S4", source: "supplement", sourcePage: 4 })).toBe(
      "Fig. S4 · supplement page 4",
    );
    expect(figureSourceText({ label: null, source: "main", sourcePage: 7 })).toBe("Page 7");
    expect(figureSourceText({ label: null, source: "supplement", sourcePage: null })).toBe("Supplement");
    expect(figureSourceText({ label: null, source: "main", sourcePage: null })).toBe("—");
  });

  it("summarizes figures, papers and covers", () => {
    const figures = [item({ isCover: true }), item(), item({ paperId: "paper-2", isCover: true })];
    expect(figuresSummary(figures)).toBe("3 figures from 2 papers · 2 used as covers");
    expect(figuresSummary([item({ isCover: true })])).toBe("1 figure from 1 paper · 1 used as cover");
    expect(figuresSummary([])).toBe("0 figures from 0 papers · 0 used as covers");
  });
});

describe("figure ordering", () => {
  it("puts main before supplement, sorts labels naturally, unlabeled last", () => {
    const sorted = [
      item({ label: "Fig S2", source: "supplement" }),
      item({ label: "Fig 10" }),
      item({ label: null }),
      item({ label: "Fig 2B" }),
      item({ label: "Fig 2A" }),
    ].sort(compareFigures);
    expect(sorted.map((f) => f.label)).toEqual(["Fig 2A", "Fig 2B", "Fig 10", null, "Fig S2"]);
  });
});

describe("figure filters", () => {
  const a = item({ label: "Fig 1", caption: "Confocal of Parkin puncta", typeId: "t1", findingId: "f1" });
  const b = item({ label: "Fig 2", interpretation: "Mitophagy is blocked", typeId: null, source: "supplement" });
  const c = item({ label: "Fig 3", title: "Café-au-lait", paperId: "paper-2", typeId: "t2" });
  const all = [a, b, c];

  it("matches every word across label, title, caption and interpretation, ignoring case and accents", () => {
    expect(matchesFigureQuery(a, "parkin CONFOCAL")).toBe(true);
    expect(matchesFigureQuery(a, "parkin western")).toBe(false);
    expect(matchesFigureQuery(b, "mitophagy")).toBe(true);
    expect(matchesFigureQuery(c, "cafe")).toBe(true);
    expect(matchesFigureQuery(a, "  ")).toBe(true);
  });

  it("filters by paper, type (or no type), finding and source", () => {
    expect(filterFigures(all, NO_FIGURE_FILTERS)).toEqual(all);
    expect(filterFigures(all, { ...NO_FIGURE_FILTERS, paperId: "paper-2" })).toEqual([c]);
    expect(filterFigures(all, { ...NO_FIGURE_FILTERS, typeId: "t1" })).toEqual([a]);
    expect(filterFigures(all, { ...NO_FIGURE_FILTERS, typeId: "none" })).toEqual([b]);
    expect(filterFigures(all, { ...NO_FIGURE_FILTERS, finding: { kind: "linked" } })).toEqual([a]);
    expect(filterFigures(all, { ...NO_FIGURE_FILTERS, finding: { kind: "unlinked" } })).toEqual([b, c]);
    expect(filterFigures(all, { ...NO_FIGURE_FILTERS, finding: { kind: "finding", id: "f1" } })).toEqual([a]);
    expect(filterFigures(all, { ...NO_FIGURE_FILTERS, source: "supplement" })).toEqual([b]);
    expect(filterFigures(all, { ...NO_FIGURE_FILTERS, query: "fig", source: "main", typeId: "t2" })).toEqual([c]);
  });

  it("groups by paper in the given paper order and flattens the same way", () => {
    const papers = [paper("paper-2"), paper("paper-1"), paper("paper-3")];
    const groups = groupFiguresByPaper(all, papers);
    expect(groups.map((g) => g.paper.id)).toEqual(["paper-2", "paper-1"]);
    expect(groups[1]!.figures.map((f) => f.label)).toEqual(["Fig 1", "Fig 2"]);
    expect(sortFiguresFlat(all, papers).map((f) => f.label)).toEqual(["Fig 3", "Fig 1", "Fig 2"]);
  });
});

describe("figure usage in notes", () => {
  it("finds image blocks and findings at any depth, with their section", () => {
    const img = figure("X", "Caption", 5);
    const nested = finding(
      "F2",
      "Stabilization",
      [p("PINK1 builds up")].flatMap((x) => x.content ?? []),
      ["X"],
    );
    const other = finding("F1", "Other", [], ["Y"]);
    const notes = doc(
      p("Intro"),
      figure("X", "Before any section"),
      h2("Key findings"),
      other,
      blockquote("quoted"),
      { type: "blockquote", content: [nested as BlockNode] },
      h2("Figures & images"),
      img,
    );
    const uses = figureUsage(notes, "X");
    expect(uses.map((u) => [u.kind, u.sectionTitle])).toEqual([
      ["image", null],
      ["finding", "Key findings"],
      ["image", "Figures & images"],
    ]);
    expect(uses.map(figureUseLabel)).toEqual(["Notes", "Key findings · F2", "Figures & images"]);
    expect(uses[2]!.nodeId).toBe(img.attrs.id);
    expect(figureUsage(notes, "nope")).toEqual([]);
  });
});

describe("linking a figure to a finding in the notes doc", () => {
  const findings = (d: ReturnType<typeof doc>) => {
    const out: Record<string, string[]> = {};
    const visit = (node: BlockNode) => {
      if (node.type === "finding") out[node.attrs.label] = node.attrs.figureIds;
      if (node.type === "bulletList") node.content.forEach((li) => li.content.forEach(visit));
      if (node.type === "blockquote") node.content.forEach(visit);
    };
    d.content.forEach(visit);
    return out;
  };

  it("moves the figure from every other finding to the target, appended", () => {
    const f1 = finding("F1", "One", [], ["X", "Y"]);
    const f2 = finding("F2", "Two", [], ["Z"]);
    const before = doc(h2("Key findings"), f1, { type: "blockquote", content: [f2 as BlockNode] });
    const result = setFigureFinding(before, "X", f2.attrs.id);
    expect(result).toMatchObject({ changed: true, found: true });
    expect(findings(result.doc)).toEqual({ F1: ["Y"], F2: ["Z", "X"] });
    // The input isn't mutated.
    expect(findings(before)).toEqual({ F1: ["X", "Y"], F2: ["Z"] });
  });

  it("unlinks with null and reports no-ops and missing findings", () => {
    const f1 = finding("F1", "One", [], ["X"]);
    const d = doc(f1);
    const unlinked = setFigureFinding(d, "X", null);
    expect(unlinked).toMatchObject({ changed: true, found: true });
    expect((unlinked.doc.content[0] as FindingNode).attrs.figureIds).toEqual([]);

    const same = setFigureFinding(d, "X", f1.attrs.id);
    expect(same).toMatchObject({ changed: false, found: true });
    expect(same.doc).toBe(d);

    expect(setFigureFinding(d, "X", "missing")).toMatchObject({ found: false });
  });

  it("reaches findings inside lists", () => {
    const f1 = finding("F1", "One", [], []);
    const list = ul([]) as Extract<BlockNode, { type: "bulletList" }>;
    list.content[0]!.content.push(f1);
    const result = setFigureFinding(doc(list), "X", f1.attrs.id);
    expect(result.found).toBe(true);
    expect(findings(result.doc)).toEqual({ F1: ["X"] });
  });
});

describe("figure owners (first finding in document order wins)", () => {
  it("shows a figure listed under two findings only under the first, and drops duplicates", () => {
    const f1 = finding("F1", "One", [], ["X", "X", "Y"]);
    const f2 = finding("F2", "Two", [], ["X", "Z"]);
    const notes = doc(f1, { type: "blockquote", content: [f2 as BlockNode] });
    const owners = figureOwners(notes.content);
    expect(Object.fromEntries(owners)).toEqual({ X: f1.attrs.id, Y: f1.attrs.id, Z: f2.attrs.id });
    expect(ownedFigureIds(f1, owners)).toEqual(["X", "Y"]);
    expect(ownedFigureIds(f2, owners)).toEqual(["Z"]);
  });
});
