import { describe, expect, it } from "vitest";
import { contentDisposition, exportFilename, slugify } from "@/lib/export/filename";
import { frontMatter, yamlString } from "@/lib/export/front-matter";
import { markdownTitle, renderMarkdown } from "@/lib/export/markdown";
import { hyphenate, hyphenateCode, type WordPart } from "@/lib/export/pdf/hyphenate";
import { tableGrid } from "@/lib/export/pdf/table-grid";
import { exportDoc } from "@/lib/export/prepare";
import { getExporter } from "@/lib/export/registry";
import type { ExportInput, ExportPaper } from "@/lib/export/types";
import { doc, h2, p, text } from "@/lib/notes/builders";
import { markdownToDoc } from "@/lib/notes/markdown";
import type { NotesDoc, TableCellNode, TableRowNode } from "@/lib/notes/schema";

const PAPER: ExportPaper = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Genome-wide CRISPR screens reveal regulators of PINK1 stabilization",
  authors: [
    { given: "Jae-min", family: "Lee" },
    { given: "Nkechi", family: "Okafor" },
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
  status: "in_progress",
  tags: [
    { name: "Mitophagy", type: "Topic" },
    { name: "PINK1", type: "Gene" },
    { name: "PRKN", type: "Gene" },
  ],
};

const EXPORTED_AT = new Date("2026-12-15T10:42:00.000Z");

function input(notes: NotesDoc, paper: ExportPaper = PAPER): ExportInput {
  return { paper, doc: notes, figures: new Map(), exportedAt: EXPORTED_AT, options: { pageSize: "A4" } };
}

const strings = (parts: WordPart[]) => parts.map((part) => (typeof part === "string" ? part : part.string));

describe("export filename", () => {
  it("is first-author-year-short-title", () => {
    expect(exportFilename(PAPER, "md")).toBe("lee-2023-genome-wide-crispr-screens-reveal-regulators.md");
    expect(exportFilename(PAPER, "pdf")).toBe("lee-2023-genome-wide-crispr-screens-reveal-regulators.pdf");
  });

  it("folds accents and letters without a decomposition", () => {
    expect(slugify("Østergård Ærø Łódź straße Ünal")).toBe("ostergard-aero-lodz-strasse-unal");
    expect(
      exportFilename({ title: "Évolution des récepteurs", authors: [{ family: "Müller" }], publishedOn: "2019" }, "md"),
    ).toBe("muller-2019-evolution-des-recepteurs.md");
  });

  it("drops what's missing", () => {
    expect(exportFilename({ title: "A study", authors: [], publishedOn: null }, "md")).toBe("a-study.md");
    expect(exportFilename({ title: "A study", authors: [{ given: "Ana" }], publishedOn: "2020-01-01" }, "md")).toBe(
      "ana-2020-a-study.md",
    );
    expect(exportFilename({ title: "", authors: [], publishedOn: null }, "pdf")).toBe("notes.pdf");
    expect(exportFilename({ title: "基因组 编辑", authors: [], publishedOn: null }, "pdf")).toBe("notes.pdf");
  });

  it("shortens long author names and titles at a word boundary", () => {
    const name = exportFilename(
      {
        title: "Supercalifragilisticexpialidocious-ly long titles about everything",
        authors: [{ literal: "The International Human Genome Sequencing Consortium" }],
        publishedOn: "2001-02-15",
      },
      "md",
    );
    expect(name).toBe("the-international-human-2001-supercalifragilisticexpialidocious-ly-long.md");
  });

  it("only ever contains safe characters", () => {
    const hostile = ['../../etc/passwd "x"; rm -rf /', "CON", "a\u0000b\r\nc", "\u202eexe.pdf", "<script>"];
    for (const title of hostile) {
      const name = exportFilename({ title, authors: [{ family: title }], publishedOn: null }, "md");
      expect(name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*\.md$/);
    }
  });
});

describe("Content-Disposition", () => {
  it("uses a quoted ASCII filename", () => {
    expect(contentDisposition("lee-2023-notes.md")).toBe('attachment; filename="lee-2023-notes.md"');
  });

  it("adds an RFC 5987 filename* for other characters and strips quotes", () => {
    expect(contentDisposition('Müller "notes".md')).toBe(
      `attachment; filename="M_ller notes.md"; filename*=UTF-8''M%C3%BCller%20%22notes%22.md`,
    );
  });
});

describe("YAML front matter", () => {
  const tricky = [
    "plain",
    "yes",
    "null",
    "~",
    "1e5",
    "- item",
    "key: value",
    "# comment",
    "&anchor *alias !tag",
    "'single' \"double\"",
    "back\\slash",
    "line\nbreak\r\nand\ttab",
    "bell\u0007 del\u007f nel\u0085 c1\u009b",
    "ls\u2028ps\u2029bom\ufeff",
    "---",
    "Ca²⁺ µM — “quotes” 🧬",
  ];

  it("quotes every string so YAML can't reinterpret it", () => {
    for (const value of tricky) {
      const quoted = yamlString(value);
      expect(quoted.startsWith('"') && quoted.endsWith('"')).toBe(true);
      // Only JSON-compatible escapes are used, so a JSON parser reads the same string back.
      expect(JSON.parse(quoted)).toBe(value);
      // Nothing YAML treats as a line break or forbids appears unescaped.
      expect(quoted).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff]/);
    }
  });

  it("replaces lone surrogates", () => {
    expect(yamlString("a\ud800b")).toBe('"a\\uFFFDb"');
    expect(JSON.parse(yamlString("a\udc00"))).toBe("a�");
  });

  it("lists the paper's fields and omits empty ones", () => {
    expect(frontMatter(PAPER, EXPORTED_AT)).toBe(
      [
        "---",
        'title: "Genome-wide CRISPR screens reveal regulators of PINK1 stabilization"',
        "authors:",
        '  - "Jae-min Lee"',
        '  - "Nkechi Okafor"',
        'journal: "Cell"',
        "year: 2023",
        'doi: "10.1016/j.cell.2023.05.001"',
        'pmid: "37315555"',
        'url: "https://www.cell.com/cell/fulltext/S0092-8674(23)00512-3"',
        'status: "in_progress"',
        "tags:",
        '  - "Mitophagy"',
        '  - "PINK1"',
        '  - "PRKN"',
        'exported_at: "2026-12-15T10:42:00.000Z"',
        "---",
        "",
      ].join("\n"),
    );
  });

  it("can't be broken out of by a hostile title", () => {
    const yaml = frontMatter({ ...PAPER, title: 'x"\n---\nevil: true', authors: [], tags: [] }, EXPORTED_AT);
    const lines = yaml.split("\n");
    expect(lines.filter((line) => line === "---")).toHaveLength(2);
    expect(lines[1]).toBe('title: "x\\"\\n---\\nevil: true"');
  });
});

describe("Markdown export", () => {
  it("escapes the title heading with the notes dialect", () => {
    expect(markdownTitle("A *bold* [claim] #1")).toBe("# A \\*bold\\* \\[claim\\] #1\n");
    expect(markdownTitle("# Not a heading")).toBe("# \\# Not a heading\n");
    expect(markdownTitle("  \n ")).toBe("# Untitled paper\n");
  });

  it("is front matter, the title, then the notes", () => {
    const md = renderMarkdown(input(doc(h2("Methods"), p("CRISPR ", text("screen", "bold"), "."))));
    expect(md).toBe(`${frontMatter(PAPER, EXPORTED_AT)}\n# ${PAPER.title}\n\n## Methods\n\nCRISPR **screen**.\n`);
  });

  it("exports a paper without notes as front matter and title", () => {
    expect(renderMarkdown(input({ type: "doc", content: [] }))).toBe(
      `${frontMatter(PAPER, EXPORTED_AT)}\n# ${PAPER.title}\n`,
    );
  });

  it("never exports comments", () => {
    const notes = doc(
      p(
        text("See "),
        { type: "text", text: "this result", marks: [{ type: "comment", attrs: { id: "cmt_secret" } }] },
        text(" "),
        { type: "text", text: "again", marks: [{ type: "bold" }, { type: "comment", attrs: { id: "cmt_two" } }] },
      ),
    );
    const md = renderMarkdown(input(notes));
    expect(md).not.toContain("cmt_");
    expect(md).not.toContain(":comment");
    expect(md).toContain("See this result **again**");
  });

  it("fills in the auto sections from the paper's fields and keeps what's written under them", () => {
    const notes = doc(h2("Paper details", "paper_details"), p("Read for journal club."), h2("Tags", "tags"));
    const body = renderMarkdown(input(notes)).split("\n---\n")[1]!;
    expect(body).toContain(
      "## Paper details\n\n- **Authors:** Jae-min Lee, Nkechi Okafor\n- **Journal:** Cell · 186(12)\n",
    );
    expect(body).toContain("- **DOI:** [10.1016/j.cell.2023.05.001](https://doi.org/10.1016/j.cell.2023.05.001)");
    expect(body).toContain("- **PMID:** [37315555](https://pubmed.ncbi.nlm.nih.gov/37315555/)");
    expect(body).toContain("- **Source:** [cell.com](https://www.cell.com/cell/fulltext/S0092-8674\\(23\\)00512-3)");
    expect(body).toContain(
      "\n\nRead for journal club.\n\n## Tags\n\n- **Topic:** Mitophagy\n- **Gene:** PINK1, PRKN\n",
    );
    // The body is plain notes dialect: it reads back without warnings.
    expect(markdownToDoc(body.replace(/^\n# .*\n/, "")).warnings).toEqual([]);
  });

  it("says so when there is nothing to fill an auto section with", () => {
    const bare: ExportPaper = { ...PAPER, authors: [], journal: null, volume: null, issue: null, pages: null };
    const empty = { ...bare, publishedOn: null, doi: null, pmid: null, sourceUrl: null, tags: [] };
    const out = exportDoc(doc(h2("Paper details", "paper_details"), h2("Tags", "tags")), empty);
    expect(out.content.map((n) => n.type)).toEqual(["heading", "paragraph", "heading", "paragraph"]);
  });
});

describe("PDF hyphenation", () => {
  it("never hyphenates ordinary words", () => {
    for (const word of ["every", "mitochondrial", "stabilization", "PINK1", "TOMM20", "µM", "Ca²⁺", "(n = 3)"])
      expect(hyphenate(word, (w) => [w.slice(0, 2), w.slice(2)])).toEqual([word]);
  });

  it("breaks after hyphens and slashes already in a word, without adding one", () => {
    expect(hyphenate("CRISPR-Cas9-mediated")).toEqual([
      { string: "CRISPR-", hyphen: null },
      { string: "Cas9-", hyphen: null },
      { string: "mediated", hyphen: null },
    ]);
    expect(strings(hyphenate("and/or"))).toEqual(["and/", "or"]);
    expect(hyphenate("--flag")).toEqual(["--flag"]);
    expect(hyphenate("5'-UTR")).toEqual([
      { string: "5'-", hyphen: null },
      { string: "UTR", hyphen: null },
    ]);
  });

  it("splits long URLs and identifiers after punctuation, without hyphens", () => {
    const url = "https://doi.org/10.1016/j.cell.2023.05.001?utm_source=atlas";
    const parts = hyphenate(url);
    expect(strings(parts).join("")).toBe(url);
    expect(parts.length).toBeGreaterThan(4);
    for (const part of parts) {
      expect(typeof part === "string" ? null : part.hyphen).toBeNull();
      expect([...(typeof part === "string" ? part : part.string)].length).toBeLessThanOrEqual(18);
    }
  });

  it("cuts long runs without punctuation into pieces", () => {
    const sequence = "ACGTACGTTAGCATCGATCGATCGGCTAGCTAGCTAGCATCG";
    const parts = hyphenate(`${sequence}.`);
    expect(strings(parts).join("")).toBe(`${sequence}.`);
    expect(parts.every((part) => typeof part !== "string" && part.hyphen === null)).toBe(true);
  });

  it("hyphenates only very long plain words, with the built-in patterns", () => {
    const word = "Pneumonoultramicroscopic";
    const fallback = () => ["Pneu", "mono", "ultra", "micro", "scopic"];
    expect(hyphenate(word, fallback)).toEqual(fallback().map((s) => ({ string: s, hyphen: "-" })));
    // A fallback that changes the word is ignored.
    expect(strings(hyphenate(word, () => ["x", "y"])).join("")).toBe(word);
  });

  it("never hyphenates code", () => {
    expect(hyphenateCode("const")).toEqual(["const"]);
    const call = "someVeryLongFunctionName(argumentOne,argumentTwo)";
    const parts = hyphenateCode(call);
    expect(strings(parts).join("")).toBe(call);
    expect(parts.every((part) => typeof part !== "string" && part.hyphen === null)).toBe(true);
  });
});

describe("PDF table grid", () => {
  const cell = (label: string, attrs: { colspan?: number; rowspan?: number } = {}): TableCellNode => ({
    type: "tableCell",
    attrs,
    content: [p(label)],
  });
  const header = (label: string): TableCellNode => ({ type: "tableHeader", content: [p(label)] });
  const row = (...cells: TableCellNode[]): TableRowNode => ({ type: "tableRow", content: cells });
  const shape = (rows: TableRowNode[]) =>
    tableGrid(rows).rows.map((slots) =>
      slots.map((s) =>
        s.kind === "cell"
          ? `${(s.cell.content[0] as { content: { text: string }[] }).content[0]!.text}:${s.span}`
          : `${s.kind}:${s.span}`,
      ),
    );

  it("places spanning cells and covers the rows below them", () => {
    const rows = [
      row(header("A"), header("B"), header("C")),
      row(cell("D", { rowspan: 2 }), cell("E", { colspan: 2 })),
      row(cell("F"), cell("G")),
      row(cell("H", { colspan: 2, rowspan: 9 }), cell("I")),
    ];
    expect(tableGrid(rows).columns).toBe(3);
    expect(shape(rows)).toEqual([
      ["A:1", "B:1", "C:1"],
      ["D:1", "E:2"],
      ["covered:1", "F:1", "G:1"],
      ["H:2", "I:1"],
    ]);
  });

  it("merges a wide covered cell into one slot and pads ragged rows", () => {
    const rows = [row(cell("A", { colspan: 2, rowspan: 2 }), cell("B")), row(cell("C")), row(cell("D"))];
    expect(shape(rows)).toEqual([
      ["A:2", "B:1"],
      ["covered:2", "C:1"],
      ["D:1", "empty:1", "empty:1"],
    ]);
  });
});

describe("export registry", () => {
  it("finds exporters by URL format, case-insensitively", () => {
    expect(getExporter("md")?.extension).toBe("md");
    expect(getExporter("PDF")?.contentType).toBe("application/pdf");
    expect(getExporter("docx")).toBeNull();
    expect(getExporter("")).toBeNull();
  });

  it("only asks for image bytes where they're used", () => {
    expect(getExporter("md")?.needsImages).toBe(false);
    expect(getExporter("pdf")?.needsImages).toBe(true);
  });
});
