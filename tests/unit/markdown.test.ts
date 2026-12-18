import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  b,
  blockquote,
  code,
  doc,
  figure,
  finding,
  footnote,
  h2,
  h3,
  hr,
  i,
  link,
  ol,
  p,
  pageChip,
  paperQuote,
  table,
  tasks,
  text,
  ul,
} from "@/lib/notes/builders";
import { docToMarkdown, markdownToDoc } from "@/lib/notes/markdown";
import { align } from "@/lib/notes/markdown/identity";
import { normalizeDoc } from "@/lib/notes/normalize";
import type { BlockNode, InlineNode, Mark, NotesDoc, TableCellNode } from "@/lib/notes/schema";

function md(...content: BlockNode[]): string {
  return docToMarkdown(doc(...content));
}

function roundTrip(input: NotesDoc) {
  const markdown = docToMarkdown(input);
  const parsed = markdownToDoc(markdown, { previous: input });
  expect(parsed.warnings).toEqual([]);
  expect(parsed.doc).toEqual(normalizeDoc(input));
  return markdown;
}

const marked = (value: string, ...marks: Mark[]): InlineNode => ({ type: "text", text: value, marks });

describe("docToMarkdown: text", () => {
  it("writes CommonMark/GFM marks and the dialect's highlight and underline", () => {
    const out = md(
      p(
        b("bold"),
        " ",
        i("italic"),
        " ",
        code("code"),
        " ",
        marked("u", { type: "underline" }),
        " ",
        marked("s", { type: "strike" }),
        " ",
        marked("h", { type: "highlight" }),
      ),
    );
    expect(out).toBe("**bold** *italic* `code` ++u++ ~~s~~ ==h==\n");
  });

  it("nests overlapping marks so the longer one wraps the shorter", () => {
    expect(md(p(marked("a", { type: "bold" }, { type: "italic" }), marked(" b", { type: "italic" })))).toBe(
      "_**a** b_\n",
    );
    expect(
      md(
        p(
          marked("a", { type: "italic" }),
          marked("b", { type: "bold" }, { type: "italic" }),
          marked("c", { type: "italic" }),
        ),
      ),
    ).toBe("*a**b**c*\n");
  });

  it("writes links, page chips, comments and inline code with backticks", () => {
    expect(md(p("See ", link("the paper", "https://doi.org/10.1/x"), " on ", pageChip(4), "."))).toBe(
      "See [the paper](https://doi.org/10.1/x) on :page[4].\n",
    );
    expect(md(p(marked("anchored", { type: "comment", attrs: { id: "cmt_1" } })))).toBe(":comment[anchored]{#cmt_1}\n");
    expect(md(p(code("a`b")))).toBe("``a`b``\n");
    expect(md(p(code("`x`")))).toBe("`` `x` ``\n");
    expect(md(p(link("x", "https://example.com/a b")))).toBe("[x](<https://example.com/a b>)\n");
  });

  it("writes hard breaks as a trailing backslash, or :br where a line can't end", () => {
    expect(md(p("one", { type: "hardBreak" }, "two"))).toBe("one\\\ntwo\n");
    expect(md(p("one", { type: "hardBreak" }))).toBe("one:br\n");
    expect(
      md({
        type: "heading",
        attrs: { level: 2, id: "s", auto: null },
        content: [text("a"), { type: "hardBreak" }, text("b")],
      }),
    ).toBe("## a:br{}b\n");
  });

  it("writes footnotes as GFM references with definitions at the end, page first", () => {
    const out = md(p("Claim", footnote("A note."), " and more", footnote("Another", 3)), p("Later", footnote("", 9)));
    expect(out).toBe("Claim[^1] and more[^2]\n\nLater[^3]\n\n[^1]: A note.\n[^2]: :page[3] Another\n[^3]: :page[9]\n");
  });
});

describe("docToMarkdown: blocks", () => {
  it("writes headings without their ids", () => {
    expect(md(h2("Methods"), h3("Groups"), h2(""))).toBe("## Methods\n\n### Groups\n\n##\n");
  });

  it("writes lists, nested lists and checklists", () => {
    const nested: BlockNode = {
      type: "bulletList",
      content: [
        { type: "listItem", content: [p("outer"), ul(["inner"])] },
        { type: "listItem", content: [p("next")] },
      ],
    };
    expect(md(nested)).toBe("- outer\n  - inner\n- next\n");
    expect(md({ type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [p("c")] }] })).toBe(
      "3. c\n",
    );
    expect(md(tasks([true, "done"], [false, "todo"]))).toBe("- [x] done\n- [ ] todo\n");
    expect(md(tasks([false]))).toBe("- [ ]\n");
  });

  it("alternates markers so adjacent lists stay separate", () => {
    expect(md(ul(["a"]), ul(["b"]), tasks([false, "c"]), ol(["d"]), ol(["e"]))).toBe(
      "- a\n\n* b\n\n- [ ] c\n\n1. d\n\n1) e\n",
    );
  });

  it("writes empty paragraphs explicitly, except at the end of the document", () => {
    expect(md(p("a"), p(), p("b"), p())).toBe("a\n\n::empty\n\nb\n");
  });

  it("writes block quotes, code blocks and dividers", () => {
    expect(md(blockquote("quoted"), hr())).toBe("> quoted\n\n---\n");
    const codeBlock: BlockNode = {
      type: "codeBlock",
      attrs: { language: "python" },
      content: [{ type: "text", text: "x = '```'" }],
    };
    expect(md(codeBlock)).toBe("````python\nx = '```'\n````\n");
  });

  it("writes quotes from the paper, figures and findings as directives", () => {
    expect(md(paperQuote("Quoted.", 2, "Results & Discussion", "hl_1"))).toBe(
      ':::quote{page=2 section="Results & Discussion" highlight=hl_1}\nQuoted.\n:::\n',
    );
    const fig = figure("a1b2", "Bar chart", 7, "half");
    expect(md(fig)).toBe(`::figure[Bar chart]{#${fig.attrs.id} figure=a1b2 page=7 width=half}\n`);
    const fnd = finding("F1", "New regulators", ["Knockout ", b("halved"), " recruitment"], ["f-1", "f-2"]);
    expect(md(fnd)).toBe(
      `:::finding[New regulators]{#${fnd.attrs.id} label=F1 figures="f-1 f-2"}\nKnockout **halved** recruitment\n:::\n`,
    );
  });

  it("writes simple tables as GFM tables", () => {
    expect(md(table(["Group", "Dose"], [["Control", "0 | none"]]))).toBe(
      "| Group | Dose |\n| --- | --- |\n| Control | 0 \\| none |\n",
    );
  });

  it("falls back to a :::table block for merged cells, missing headers or block content", () => {
    const cell = (type: TableCellNode["type"], content: BlockNode[], colspan = 1): TableCellNode => ({
      type,
      attrs: { colspan, rowspan: 1 },
      content,
    });
    const merged: BlockNode = {
      type: "table",
      content: [
        { type: "tableRow", content: [cell("tableHeader", [p("Group")], 2)] },
        { type: "tableRow", content: [cell("tableCell", [p("Control")]), cell("tableCell", [ul(["DMSO"], ["3 h"])])] },
      ],
    };
    expect(md(merged)).toBe(
      "::::table\n::tr\n::th[Group]{colspan=2}\n::tr\n::td[Control]\n:::td\n- DMSO\n- 3 h\n:::\n::::\n",
    );
    roundTrip(doc(merged));
  });
});

describe("markdownToDoc", () => {
  it("reads hand-written CommonMark and GFM", () => {
    const { doc: parsed, warnings } = markdownToDoc(
      "## Methods\n\nSome *wrapped*\ntext with **bold**, ~~gone~~, `x` and [a link](https://x.y).\n\n- [x] done\n- [ ] todo\n\n| A | B |\n|---|---|\n| 1 | 2 |\n",
    );
    expect(warnings).toEqual([]);
    expect(parsed.content.map((n) => n.type)).toEqual(["heading", "paragraph", "taskList", "table"]);
    expect(parsed.content[1]).toEqual(
      p(
        "Some ",
        i("wrapped"),
        " text with ",
        b("bold"),
        ", ",
        marked("gone", { type: "strike" }),
        ", ",
        code("x"),
        " and ",
        link("a link", "https://x.y"),
        ".",
      ),
    );
  });

  it("gives new headings, findings and figures fresh ids and numbers findings", () => {
    const { doc: parsed } = markdownToDoc("## A\n\n### B\n\n:::finding[T]\nS\n:::\n\n:::finding\n:::\n\n::figure[C]");
    const [h, sub, f1, f2, fig] = parsed.content as [BlockNode, BlockNode, BlockNode, BlockNode, BlockNode];
    expect(h).toMatchObject({ attrs: { level: 2, id: expect.stringMatching(/^sec_/), auto: null } });
    expect(sub).toMatchObject({ attrs: { level: 3, id: expect.stringMatching(/^h_/) } });
    expect(f1).toMatchObject({ attrs: { id: expect.stringMatching(/^fnd_/), label: "F1", title: "T" } });
    expect(f2).toMatchObject({ attrs: { label: "F2", title: "" } });
    expect(fig).toMatchObject({
      attrs: { id: expect.stringMatching(/^fig_/), caption: "C", figureId: null, width: "full" },
    });
  });

  it("restores heading ids and auto markers from the previous document, including renamed headings", () => {
    const previous = doc(h2("Paper details", "paper_details"), h2("Methods"), h3("Groups"), h2("Tags", "tags"));
    const ids = previous.content.map((n) => (n.type === "heading" ? n.attrs.id : ""));
    const { doc: parsed } = markdownToDoc(
      "## Paper details\n\n## Materials & methods\n\n### Groups\n\n## New section\n\n## Tags\n",
      {
        previous,
      },
    );
    const headings = parsed.content.flatMap((n) => (n.type === "heading" ? [n.attrs] : []));
    expect(headings[0]).toEqual({ level: 2, id: ids[0], auto: "paper_details" });
    expect(headings[1]).toEqual({ level: 2, id: ids[1], auto: null }); // renamed in place
    expect(headings[2]).toEqual({ level: 3, id: ids[2], auto: null });
    expect(headings[3]!.id).not.toBe(ids[3]);
    expect(headings[4]).toEqual({ level: 2, id: ids[3], auto: "tags" });
  });

  it("restores footnote ids and keeps explicit finding and figure ids", () => {
    const previous = doc(
      p("a", footnote("one"), " b", footnote("two", 4)),
      finding("F1", "T", ["s"]),
      figure(null, "c"),
    );
    const parsed = markdownToDoc(docToMarkdown(previous), { previous }).doc;
    expect(parsed).toEqual(normalizeDoc(previous));
    // Without `previous`, footnotes get fresh ids but findings and figures keep theirs.
    const fresh = markdownToDoc(docToMarkdown(previous)).doc;
    expect(fresh.content[1]).toEqual(previous.content[1]);
    expect(fresh.content[2]).toEqual(previous.content[2]);
  });

  it("reads footnote pages and plain footnote text", () => {
    const { doc: parsed, warnings } = markdownToDoc("Claim[^n] again[^n]\n\n[^n]: :page[12] See *table* 2\n");
    expect(warnings).toEqual([
      "Footnotes are plain text; formatting inside a footnote was removed.",
      "The footnote [^n] is used more than once; each use became its own footnote with the same text (editing one won't change the others).",
    ]);
    const notes = (parsed.content[0] as { content: InlineNode[] }).content.filter((n) => n.type === "footnote");
    expect(notes.map((n) => n.type === "footnote" && { text: n.attrs.text, page: n.attrs.page })).toEqual([
      { text: "See table 2", page: 12 },
      { text: "See table 2", page: 12 },
    ]);
  });

  it("de-duplicates repeated finding ids with a warning", () => {
    const { doc: parsed, warnings } = markdownToDoc(
      ":::finding{#fnd_1 label=F1}\n:::\n\n:::finding{#fnd_1 label=F2}\n:::\n",
    );
    const ids = parsed.content.map((n) => (n.type === "finding" ? n.attrs.id : ""));
    expect(ids[0]).toBe("fnd_1");
    expect(ids[1]).not.toBe("fnd_1");
    expect(warnings).toHaveLength(1);
  });

  it("keeps the documented examples in docs/markdown.md readable without warnings", () => {
    const docs = readFileSync(join(process.cwd(), "docs/markdown.md"), "utf8");
    const examples = Array.from(docs.matchAll(/```markdown\n([\s\S]*?)```/g), (m) => m[1]!);
    expect(examples.length).toBeGreaterThan(0);
    for (const example of examples) {
      const parsed = markdownToDoc(example);
      expect(parsed.warnings, example).toEqual([]);
      const canonical = docToMarkdown(parsed.doc);
      expect(docToMarkdown(markdownToDoc(canonical).doc)).toBe(canonical);
    }
  });
});

describe("normalizeDoc", () => {
  it("canonicalizes Tiptap-shaped JSON", () => {
    const tiptap = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "a", marks: [{ type: "italic" }, { type: "bold" }] },
            { type: "text", text: "b", marks: [{ type: "bold" }, { type: "italic" }] },
            {
              type: "text",
              text: "c\r\nd",
              marks: [{ type: "link", attrs: { href: "https://x.y", target: "_blank", rel: null, class: null } }],
            },
          ],
        },
        {
          type: "orderedList",
          attrs: { start: 1, type: null },
          content: [{ type: "listItem", content: [{ type: "paragraph" }] }],
        },
        { type: "paragraph" },
      ],
    } as unknown as NotesDoc;
    expect(normalizeDoc(tiptap)).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "ab", marks: [{ type: "bold" }, { type: "italic" }] },
            { type: "text", text: "c", marks: [{ type: "link", attrs: { href: "https://x.y" } }] },
            { type: "hardBreak" },
            { type: "text", text: "d", marks: [{ type: "link", attrs: { href: "https://x.y" } }] },
          ],
        },
        { type: "orderedList", attrs: { start: 1 }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
      ],
    });
  });
});

describe("align (identity matching)", () => {
  const same = () => true;
  const id = (x: string) => x;

  it("matches equal items in order and pairs renamed ones in place", () => {
    expect(align(["a", "b", "c"], ["a", "B", "c"], id, same)).toEqual([0, 1, 2]);
    expect(align(["a", "b", "c"], ["a", "c"], id, same)).toEqual([0, 2]);
    expect(align(["a", "c"], ["a", "new", "c"], id, same)).toEqual([0, null, 1]);
    expect(align(["x", "x", "y"], ["y", "x", "x"], id, same)).toEqual([null, 0, 1]);
  });

  it("only pairs compatible items", () => {
    const byFirstLetter = (a: string, b: string) => a[0] === b[0];
    expect(align(["a1", "b1"], ["b2", "a2"], id, byFirstLetter)).toEqual([1, null]);
  });

  it("stays fast and ordered for very long lists", () => {
    const previous = Array.from({ length: 3000 }, (_, k) => `h${k}`);
    const next = [...previous.slice(0, 1000).reverse(), ...previous.slice(1000)];
    const result = align(previous, next, id, same);
    expect(result.slice(1000)).toEqual(previous.slice(1000).map((_, k) => 1000 + k));
  });
});
