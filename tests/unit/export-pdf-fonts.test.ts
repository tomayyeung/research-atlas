import { describe, expect, it } from "vitest";
import { MAX_PDF_CHARS, pdfTooLong, printedChars } from "@/lib/export/pdf";
import { footnoteNumberWidth } from "@/lib/export/pdf/document";
import { pdfCoverage, pdfSafeInput, pdfSafeText } from "@/lib/export/pdf/fonts";
import { renderPdf } from "@/lib/export/pdf/render";
import { formatDayInZone, parseTimeZone } from "@/lib/export/timezone";
import type { ExportInput, ExportPaper } from "@/lib/export/types";
import { code, doc, footnote, h2, p, text } from "@/lib/notes/builders";
import type { NotesDoc } from "@/lib/notes/schema";

const PAPER: ExportPaper = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Ca²⁺ signalling — Δψm and PINK1",
  authors: [{ given: "Jae-min", family: "Lee" }],
  journal: "Cell",
  volume: null,
  issue: null,
  pages: null,
  publishedOn: "2023-06-08",
  publishedPrecision: "day",
  doi: null,
  pmid: null,
  arxivId: null,
  sourceUrl: null,
  status: "complete",
  tags: [],
};

function input(notes: NotesDoc): ExportInput {
  return {
    paper: PAPER,
    doc: notes,
    figures: new Map(),
    exportedAt: new Date("2026-12-16T01:00:00Z"),
    options: { pageSize: "A4" },
  };
}

/** Notation that used to print as other characters (Helvetica fallback): ions, exponents, arrows, Greek in code. */
const SCIENTIFIC = "Ca²⁺ Na⁺ Cl⁻ H₂O CO₂ 10⁻⁶ ₊₋ → ⇒ ⇌ ⟶ ∝ ∼ ≈ ≤ ≥ ± × ∞ ∑ ∫ √ ∂ ∇ ° µ ✓ ✗ ★ ♀ ♂ αβγδεκλμ Δψ";

describe("PDF fonts", () => {
  it("has a glyph for common scientific notation, in text and in code", async () => {
    const covers = await pdfCoverage();
    const missing = [...SCIENTIFIC].filter((c) => c !== " " && !covers(c.codePointAt(0)!));
    expect(missing).toEqual([]);
    expect(pdfSafeText(SCIENTIFIC, covers)).toBe(SCIENTIFIC);
  });

  it("replaces characters no font can draw with a visible placeholder, and drops invisible ones", async () => {
    const covers = await pdfCoverage();
    expect(pdfSafeText("ok 中 \u{1F600}!", covers)).toBe("ok \uFFFD \uFFFD!");
    expect(pdfSafeText("a​b️", covers)).toMatch(/^a​?b$/);
    expect(pdfSafeText("Plain Latin: café, Łódź", covers)).toBe("Plain Latin: café, Łódź");
  });

  it("makes every printed string of the input drawable, but leaves ids and links alone", async () => {
    const covers = await pdfCoverage();
    const notes = doc(h2("Δψ 中"), p(text("x 中"), footnote("note 中", 2)));
    const safe = pdfSafeInput({ ...input(notes), paper: { ...PAPER, title: "T 中" } }, covers);
    expect(safe.paper.title).toBe("T �");
    expect(JSON.stringify(safe.doc)).not.toContain("中");
    expect(JSON.stringify(safe.doc)).toContain("Δψ");
    expect((safe.doc.content[0] as { attrs: { id: string } }).attrs.id).toBe(
      (notes.content[0] as { attrs: { id: string } }).attrs.id,
    );
  });

  it("embeds the fallback fonts where Plex lacks the glyph", async () => {
    const notes = doc(h2("Results"), p(text(SCIENTIFIC)), p(code("Δψm = 150 mV; αβ ⇌ γ")));
    const pdf = Buffer.from(await renderPdf(input(notes))).toString("latin1");
    expect(pdf.startsWith("%PDF-")).toBe(true);
    for (const font of ["IBMPlexSans", "NotoSans-", "NotoSansMath", "NotoSansMono", "NotoSansSymbols2"]) {
      expect(pdf).toContain(font);
    }
  }, 60_000);
});

describe("PDF export limits and layout", () => {
  it("refuses notes over the character limit with a clear message", () => {
    const small = doc(p(text("a".repeat(1000))));
    expect(pdfTooLong(small)).toBeNull();
    const big = doc(...Array.from({ length: 21 }, () => p(text("a".repeat(10_000)))));
    expect(printedChars(big)).toBeGreaterThan(MAX_PDF_CHARS);
    expect(pdfTooLong(big)).toMatch(/too long to export as PDF \(210,000 characters; the limit is 200,000\)/);
  });

  it("sizes the footnote number column for three-digit numbers", () => {
    expect(footnoteNumberWidth(9)).toBe(16);
    // "120." at 8.5pt needs ~21pt; the old fixed 16pt made the number overlap the text.
    expect(footnoteNumberWidth(120)).toBeGreaterThanOrEqual(4 * 8.5 * 0.6);
    expect(footnoteNumberWidth(1200)).toBeGreaterThan(footnoteNumberWidth(120));
  });

  it("renders 120 footnotes", async () => {
    const notes = doc(
      h2("Refs"),
      ...Array.from({ length: 120 }, (_, i) => p(text(`Claim ${i}`), footnote(`Ref ${i}`))),
    );
    expect(
      Buffer.from(await renderPdf(input(notes)))
        .subarray(0, 5)
        .toString("latin1"),
    ).toBe("%PDF-");
  }, 60_000);
});

describe("export time zone", () => {
  it("accepts IANA zone names and rejects anything else", () => {
    expect(parseTimeZone("Europe/London")).toBe("Europe/London");
    expect(parseTimeZone("America/Argentina/Buenos_Aires")).toMatch(/Buenos_Aires$/);
    expect(parseTimeZone("UTC")).toBe("UTC");
    for (const bad of [null, "", "Mars/Olympus", "../../etc", "Europe/London<script>", "x".repeat(200)]) {
      expect(parseTimeZone(bad)).toBeUndefined();
    }
  });

  it("dates the export in the viewer's zone (UTC without one)", () => {
    const at = new Date("2026-12-16T01:00:00Z");
    expect(formatDayInZone(at, "America/Los_Angeles")).toBe("15 Dec 2026");
    expect(formatDayInZone(at, "Asia/Tokyo")).toBe("16 Dec 2026");
    expect(formatDayInZone(at)).toBe("16 Dec 2026");
  });
});
