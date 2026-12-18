import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { toPdfImage } from "@/lib/export/image";
import { imageBox } from "@/lib/export/pdf/blocks";
import { renderPdf } from "@/lib/export/pdf/render";
import type { ExportFigure, ExportInput, ExportPaper } from "@/lib/export/types";
import { doc, figure, finding, footnote, h2, link, p, pageChip, text } from "@/lib/notes/builders";
import type { FigureNode, NotesDoc } from "@/lib/notes/schema";
import { randomDoc, seedLikeDocs } from "./markdown-fixtures";

const PAPER: ExportPaper = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Genome-wide CRISPR screens reveal regulators of PINK1 stabilization",
  authors: [
    { given: "Jae-min", family: "Lee" },
    { given: "Nkechi", family: "Okafor" },
    { given: "Marta", family: "Brandt" },
  ],
  journal: "Cell",
  volume: "186",
  issue: "12",
  pages: "2541-2558",
  publishedOn: "2023-06-08",
  publishedPrecision: "day",
  doi: "10.1016/j.cell.2023.05.001",
  pmid: "37315555",
  arxivId: null,
  sourceUrl: "https://www.cell.com/cell/fulltext/S0092-8674(23)00512-3",
  status: "complete",
  tags: [
    { name: "Mitophagy", type: "Topic" },
    { name: "PINK1", type: "Gene" },
  ],
};

async function sampleImage(format: "webp" | "tiff" | "jpeg" | "png", width = 640, height = 400) {
  const base = sharp({ create: { width, height, channels: 3, background: { r: 11, g: 107, b: 97 } } });
  return base[format]().toBuffer();
}

/** Every figure the document shows, with the same test image. */
async function figuresFor(notes: NotesDoc): Promise<Map<string, ExportFigure>> {
  const image = await toPdfImage(await sampleImage("webp"));
  const figures = new Map<string, ExportFigure>();
  const visit = (nodes: unknown[]) => {
    for (const node of nodes as { type: string; content?: unknown[] }[]) {
      if (node.type === "figure") {
        const id = (node as FigureNode).attrs.figureId;
        if (id) figures.set(id, { id, label: "Fig 3A", caption: "Parkin recruitment", image });
      }
      if (Array.isArray(node.content)) visit(node.content);
    }
  };
  visit(notes.content);
  return figures;
}

function input(notes: NotesDoc, figures = new Map<string, ExportFigure>()): ExportInput {
  return {
    paper: PAPER,
    doc: notes,
    figures,
    exportedAt: new Date("2026-12-15T10:42:00Z"),
    options: { pageSize: "A4" },
  };
}

function expectPdf(bytes: Uint8Array) {
  const head = Buffer.from(bytes.subarray(0, 5)).toString("latin1");
  const tail = Buffer.from(bytes.subarray(-8)).toString("latin1");
  expect(head).toBe("%PDF-");
  expect(tail).toContain("%%EOF");
}

describe("PDF export", () => {
  it("renders the seed-like notes, with figure images", async () => {
    for (const { doc: notes } of seedLikeDocs()) {
      const bytes = await renderPdf(input(notes, await figuresFor(notes)));
      expectPdf(bytes);
    }
  }, 60_000);

  it("renders every node type and mark without failing", async () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const notes = randomDoc(seed);
      expectPdf(await renderPdf(input(notes, await figuresFor(notes))));
    }
  }, 120_000);

  it("renders a paper without notes, missing images and hostile text", async () => {
    expectPdf(await renderPdf(input({ type: "doc", content: [] })));
    const notes = doc(
      h2("Results"),
      p(
        text("A ".repeat(3000)),
        link("javascript link", "javascript:alert(1)"),
        link("internal", "#nowhere"),
        pageChip(4),
        footnote("Note", 2),
        text("https://example.org/a/very/long/path/that/does/not/fit/on/one/line/at/all?with=query&and=more"),
      ),
      figure("00000000-0000-4000-8000-00000000dead", "No such figure", 3, "half"),
      figure(null, "", null),
      finding("F1", "", ["Summary only"], ["missing-figure"]),
    );
    expectPdf(await renderPdf({ ...input(notes), options: { pageSize: "LETTER" } }));
  }, 60_000);
});

describe("PDF images", () => {
  it("converts WebP and TIFF to PNG and keeps JPEG", async () => {
    expect((await toPdfImage(await sampleImage("webp"))).format).toBe("png");
    expect((await toPdfImage(await sampleImage("tiff"))).format).toBe("png");
    expect((await toPdfImage(await sampleImage("png"))).format).toBe("png");
    const jpeg = await toPdfImage(await sampleImage("jpeg"));
    expect(jpeg).toMatchObject({ format: "jpg", width: 640, height: 400 });
    expect(jpeg.data.readUInt16BE(0)).toBe(0xffd8);
  });

  it("scales large images down to 1600px on the long edge", async () => {
    const image = await toPdfImage(await sampleImage("png", 4000, 1000));
    expect(image).toMatchObject({ width: 1600, height: 400 });
  });

  it("refuses formats a figure can't have", async () => {
    const gif = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#000" } })
      .gif()
      .toBuffer();
    await expect(toPdfImage(gif)).rejects.toThrow(/Unsupported/);
    await expect(toPdfImage(Buffer.from("not an image"))).rejects.toThrow();
  });

  it("sizes images to the frame, never past 1pt per pixel or the height cap", () => {
    expect(imageBox({ width: 300, height: 200 }, 475)).toEqual({ width: 300, height: 200 });
    expect(imageBox({ width: 1600, height: 800 }, 475)).toEqual({ width: 475, height: 237.5 });
    expect(imageBox({ width: 800, height: 1600 }, 475)).toEqual({ width: 165, height: 330 });
  });
});
