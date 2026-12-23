/**
 * The demo PDFs scripts/seed.ts generates: every seeded highlight's quote must come out of text
 * extraction verbatim, on its page and under its section (the viewer finds seeded highlights by
 * their quote text), and figures must sit on their pages.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import * as builders from "@/lib/notes/builders";
import { extractPdf } from "@/lib/pdf/extract-core";
import { checkSeedPdf, renderSeedPdf, type SeedPdfPaper } from "../../scripts/seed-pdf";

type SeedRow = Omit<SeedPdfPaper, "figures" | "pageCount"> & {
  figures: (Omit<SeedPdfPaper["figures"][number], "imagePath"> & { image: string })[];
  highlights?: SeedPdfPaper["highlights"];
  pdfPages?: number;
  noPdf?: boolean;
};

/** The seed's PAPERS table, evaluated without running the script (it writes to the database on import). */
function seedPapers(): SeedRow[] {
  const source = readFileSync("scripts/seed.ts", "utf8");
  const start = source.indexOf("const PAPERS");
  const end = source.indexOf("async function deleteDemoUser");
  if (start < 0 || end < start) throw new Error("scripts/seed.ts changed shape: PAPERS not found");
  const js = ts.transpileModule(`${source.slice(start, end)}\nreturn PAPERS;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const names = Object.keys(builders);
  const values = names.map((name) => builders[name as keyof typeof builders]);
  return new Function("DAY", ...names, js)(24 * 60, ...values) as SeedRow[];
}

const COVERS = join(process.cwd(), "supabase/seed-assets/covers");
const toInput = (row: SeedRow): SeedPdfPaper => ({
  ...row,
  figures: row.figures.map((f) => ({ ...f, imagePath: join(COVERS, `${f.image}.png`) })),
  highlights: row.highlights ?? [],
  pageCount: row.pdfPages,
});

const papers = seedPapers();
const withPdf = papers.filter((p) => !p.noPdf);

describe("seed PDFs", () => {
  it("leaves a few papers without a PDF for the attach state", () => {
    expect(papers.length - withPdf.length).toBeGreaterThanOrEqual(2);
    expect(withPdf.length).toBeGreaterThanOrEqual(8);
  });

  it.each(withPdf.map((p) => [p.title.slice(0, 50), p] as const))(
    "%s… has every quote verbatim on its page and section",
    async (_, row) => {
      const input = toInput(row);
      const bytes = await renderSeedPdf(input);
      const extracted = await extractPdf(bytes);
      expect(extracted.textStatus).toBe("ready");
      expect(checkSeedPdf(input, extracted)).toEqual([]);
      if (row.pdfPages) expect(extracted.pageCount).toBe(row.pdfPages);
      else expect(extracted.pageCount).toBeGreaterThanOrEqual(8);

      const labels = extracted.pages.flatMap((p) => p.headings.map((h) => h.label));
      expect(labels).toEqual(
        expect.arrayContaining(["Abstract", "Introduction", "Results", "Discussion", "References"]),
      );
      for (const figure of row.figures.filter((f) => f.page)) {
        const name = `Figure ${figure.label.replace(/^fig\.?\s*/i, "")}.`;
        expect(extracted.pages[figure.page! - 1]?.text).toContain(name);
      }
    },
    30_000,
  );

  it("is deterministic", async () => {
    const input = toInput(withPdf[0]!);
    const [a, b] = await Promise.all([extractPdf(await renderSeedPdf(input)), extractPdf(await renderSeedPdf(input))]);
    expect(a.pages.map((p) => p.text)).toEqual(b.pages.map((p) => p.text));
  });
});
