import { describe, expect, it } from "vitest";
import { NO_FIGURE_FILTERS, type FigureItem, type FigurePaper } from "@/lib/figures/model";
import { canPreviewImage, checkFigureImage, MAX_FIGURE_IMAGE_BYTES } from "@/lib/figures/upload";
import {
  applyFigureChange,
  effectiveFigureFilters,
  figureDownloadUrl,
  figureFileName,
  figuresHref,
  findingFilterLabel,
  findingFilterValue,
  findingOptionLabel,
  hasActiveFigureFilters,
  idParam,
  matchesPaperQuery,
  moveItem,
  paperFilterLabel,
  paperLinkText,
  papersWithFigures,
  parseFindingFilterValue,
  sourceFilterLabel,
  stableSignedUrl,
  typeFilterLabel,
  withStableUrls,
} from "@/lib/figures/view";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

function fig(id: string, paperId: string, extra: Partial<FigureItem> = {}): FigureItem {
  return {
    id,
    paperId,
    url: null,
    width: null,
    height: null,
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
    createdAt: "2026-01-01T00:00:00Z",
    ...extra,
  };
}

function paper(id: string, extra: Partial<FigurePaper> = {}): FigurePaper {
  return {
    id,
    title: "Genome-wide CRISPR screens",
    citation: "Lee et al. 2023",
    journal: "Cell",
    hasPdf: true,
    pdfPageCount: 12,
    coverFigureId: null,
    hasNotes: true,
    findings: [],
    modifiedAt: "2026-01-01T00:00:00Z",
    ...extra,
  };
}

/** A Supabase-style signed URL whose token carries `iat` / `exp`. */
function signed(path: string, iat: number, exp: number) {
  const payload = btoa(JSON.stringify({ url: path, iat, exp })).replace(/=+$/, "");
  return `http://127.0.0.1:54321/storage/v1/object/sign/figures/${path}?token=eyJhbGciOiJIUzI1NiJ9.${payload}.sig`;
}

describe("figures page URL", () => {
  it("builds /figures links with the paper and figure", () => {
    expect(figuresHref()).toBe("/figures");
    expect(figuresHref({ paper: P1 })).toBe(`/figures?paper=${P1}`);
    expect(figuresHref({ paper: P1, figure: P2 })).toBe(`/figures?paper=${P1}&figure=${P2}`);
    expect(figuresHref({ paper: null, figure: P2 })).toBe(`/figures?figure=${P2}`);
  });

  it("accepts only ids as params", () => {
    expect(idParam(P1)).toBe(P1);
    expect(idParam(P1.toUpperCase())).toBe(P1);
    expect(idParam([P2, P1])).toBe(P2);
    expect(idParam("nope")).toBeNull();
    expect(idParam(undefined)).toBeNull();
  });
});

describe("figure filter labels and state", () => {
  const papers = [paper(P1, { findings: [{ id: "f2", nodeId: "n2", label: "F2", title: "Stable", summary: "" }] })];
  const types = [{ id: "t1", name: "Confocal", position: 0 }];

  it("labels each dropdown", () => {
    expect(paperFilterLabel(null, papers)).toBe("Paper: All");
    expect(paperFilterLabel(P1, papers)).toBe("Paper: Lee et al. 2023");
    expect(typeFilterLabel(null, types)).toBe("Type: All");
    expect(typeFilterLabel("none", types)).toBe("Type: No type");
    expect(typeFilterLabel("t1", types)).toBe("Type: Confocal");
    expect(findingFilterLabel({ kind: "any" }, [])).toBe("Finding: Any");
    expect(findingFilterLabel({ kind: "unlinked" }, [])).toBe("Finding: Unlinked");
    expect(findingFilterLabel({ kind: "finding", id: "f2" }, papers[0]!.findings)).toBe("Finding: F2");
    expect(sourceFilterLabel(null)).toBe("Source: All");
    expect(sourceFilterLabel("supplement")).toBe("Source: Supplement");
  });

  it("round-trips the finding filter through a menu value", () => {
    for (const filter of [
      { kind: "any" },
      { kind: "linked" },
      { kind: "unlinked" },
      { kind: "finding", id: "f2" },
    ] as const) {
      expect(parseFindingFilterValue(findingFilterValue(filter))).toEqual(filter);
    }
    expect(parseFindingFilterValue("finding:")).toEqual({ kind: "any" });
  });

  it("knows when filters are active", () => {
    expect(hasActiveFigureFilters(NO_FIGURE_FILTERS)).toBe(false);
    expect(hasActiveFigureFilters({ ...NO_FIGURE_FILTERS, query: "  " })).toBe(false);
    expect(hasActiveFigureFilters({ ...NO_FIGURE_FILTERS, source: "main" })).toBe(true);
    expect(hasActiveFigureFilters({ ...NO_FIGURE_FILTERS, finding: { kind: "linked" } })).toBe(true);
  });

  it("drops filter values that point nowhere", () => {
    const ok = { ...NO_FIGURE_FILTERS, paperId: P1, typeId: "t1", finding: { kind: "finding" as const, id: "f2" } };
    expect(effectiveFigureFilters(ok, papers, types)).toBe(ok);
    expect(effectiveFigureFilters({ ...ok, typeId: "gone" }, papers, types).typeId).toBeNull();
    expect(effectiveFigureFilters({ ...ok, typeId: "none" }, papers, types).typeId).toBe("none");
    expect(effectiveFigureFilters({ ...ok, finding: { kind: "finding", id: "x" } }, papers, types).finding).toEqual({
      kind: "any",
    });
    const noPaper = effectiveFigureFilters({ ...ok, paperId: P2 }, papers, types);
    expect(noPaper.paperId).toBeNull();
    expect(noPaper.finding).toEqual({ kind: "any" });
  });
});

describe("figure page text", () => {
  it("labels findings and paper links", () => {
    expect(findingOptionLabel({ label: "F2", title: "Stabilization without damage", summary: "x" })).toBe(
      "F2 · Stabilization without damage",
    );
    expect(findingOptionLabel({ label: "F3", title: " ", summary: "Summary text" })).toBe("F3 · Summary text");
    expect(findingOptionLabel({ label: "F4", title: "", summary: "" })).toBe("F4");
    expect(paperLinkText(paper(P1))).toBe("Lee et al. 2023 · Cell");
    expect(paperLinkText(paper(P1, { journal: null }))).toBe("Lee et al. 2023");
  });

  it("searches papers by citation, title and journal", () => {
    const p = paper(P1, { citation: "Vásquez et al. 2021", title: "Wnt gradients in planarians" });
    expect(matchesPaperQuery(p, "vasquez")).toBe(true);
    expect(matchesPaperQuery(p, "planarians 2021")).toBe(true);
    expect(matchesPaperQuery(p, "cell")).toBe(true);
    expect(matchesPaperQuery(p, "zebrafish")).toBe(false);
  });

  it("lists papers that have figures, plus the filtered one", () => {
    const papers = [paper(P1), paper(P2)];
    expect(papersWithFigures(papers, [fig("a", P2)]).map((p) => p.id)).toEqual([P2]);
    expect(papersWithFigures(papers, [fig("a", P2)], P1).map((p) => p.id)).toEqual([P1, P2]);
  });

  it("names downloads after the paper and figure", () => {
    const url = "http://127.0.0.1:54321/storage/v1/object/sign/figures/u/p/abc.webp?token=t";
    expect(figureFileName(fig("a", P1, { url, label: "Fig 2B" }), paper(P1))).toBe("Lee et al. 2023 - Fig 2B.webp");
    expect(figureFileName(fig("a", P1, { title: "A/B test" }), null)).toBe("AB test.png");
    expect(figureDownloadUrl(url, "Lee et al. 2023 - Fig 2B.webp")).toBe(
      `${url}&download=Lee+et+al.+2023+-+Fig+2B.webp`,
    );
  });
});

describe("type order", () => {
  it("moves an item", () => {
    expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(moveItem(["a", "b"], 1, 9)).toEqual(["a", "b"]);
    expect(moveItem(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });
});

describe("optimistic figure changes", () => {
  const figures = [fig("a", P1, { isCover: true }), fig("b", P1), fig("c", P2, { isCover: true })];

  it("patches one figure", () => {
    const next = applyFigureChange(figures, { kind: "patch", id: "b", patch: { findingId: "f1" } });
    expect(next[1]!.findingId).toBe("f1");
    expect(next[0]).toBe(figures[0]);
  });

  it("keeps exactly one cover per paper", () => {
    const on = applyFigureChange(figures, { kind: "cover", id: "b", paperId: P1, on: true });
    expect(on.map((f) => f.isCover)).toEqual([false, true, true]);
    const off = applyFigureChange(figures, { kind: "cover", id: "a", paperId: P1, on: false });
    expect(off.map((f) => f.isCover)).toEqual([false, false, true]);
  });

  it("removes a figure", () => {
    expect(applyFigureChange(figures, { kind: "remove", id: "b" }).map((f) => f.id)).toEqual(["a", "c"]);
  });
});

describe("stable image URLs", () => {
  const now = 1_800_000_000;

  it("keeps an earlier URL for the same file while it stays valid", () => {
    const prev = signed("u/p/a.png", now - 600, now + 3000);
    const next = signed("u/p/a.png", now, now + 3600);
    expect(stableSignedUrl(prev, next)).toBe(prev);
  });

  it("takes the new URL when the old one expires soon, the file differs or can't be read", () => {
    const next = signed("u/p/a.png", now, now + 3600);
    expect(stableSignedUrl(signed("u/p/a.png", now - 3000, now + 600), next)).toBe(next);
    expect(stableSignedUrl(signed("u/p/b.png", now - 60, now + 3500), next)).toBe(next);
    expect(stableSignedUrl("not a url", next)).toBe(next);
    expect(stableSignedUrl(null, next)).toBe(next);
    expect(stableSignedUrl(next, null)).toBeNull();
  });

  it("applies to a whole list", () => {
    const prev = [fig("a", P1, { url: signed("a.png", now - 60, now + 3500) })];
    const next = [fig("a", P1, { url: signed("a.png", now, now + 3600) }), fig("b", P1, { url: null })];
    const merged = withStableUrls(prev, next);
    expect(merged[0]!.url).toBe(prev[0]!.url);
    expect(merged[1]).toBe(next[1]);
  });
});

describe("upload checks", () => {
  const file = (name: string, type: string, size = 1000) => ({ name, type, size });

  it("accepts PNG, JPG, WebP and TIFF", () => {
    expect(checkFigureImage(file("a.png", "image/png"))).toBeNull();
    expect(checkFigureImage(file("a.jpg", "image/jpeg"))).toBeNull();
    expect(checkFigureImage(file("a.webp", "image/webp"))).toBeNull();
    expect(checkFigureImage(file("a.tif", "image/tiff"))).toBeNull();
    expect(checkFigureImage(file("a.tiff", ""))).toBeNull();
  });

  it("rejects other files, empty files and files over 25 MB", () => {
    expect(checkFigureImage(file("a.gif", "image/gif"))).toMatch(/PNG, JPG, WebP or TIFF/);
    expect(checkFigureImage(file("a.pdf", "application/pdf"))).toMatch(/PNG, JPG, WebP or TIFF/);
    expect(checkFigureImage(file("a.png", "image/png", 0))).toMatch(/empty/);
    expect(checkFigureImage(file("a.png", "image/png", MAX_FIGURE_IMAGE_BYTES + 1))).toMatch(/25 MB/);
  });

  it("knows browsers can't preview TIFF", () => {
    expect(canPreviewImage(file("a.png", "image/png"))).toBe(true);
    expect(canPreviewImage(file("a.tiff", ""))).toBe(false);
  });
});
