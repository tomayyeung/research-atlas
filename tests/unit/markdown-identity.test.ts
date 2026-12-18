import { describe, expect, it } from "vitest";
import { doc, finding, footnote, h2, link, p, templateDoc, text } from "@/lib/notes/builders";
import { deriveNotes } from "@/lib/notes/derive";
import { renderMarkdown } from "@/lib/export/markdown";
import type { ExportPaper } from "@/lib/export/types";
import { docToMarkdown, markdownToDoc } from "@/lib/notes/markdown";
import { normalizeDoc } from "@/lib/notes/normalize";
import type { BlockNode, FindingNode, HeadingNode, NotesDoc } from "@/lib/notes/schema";

const TEMPLATE = ["Paper details", "Research question", "Hypothesis & objectives", "Methods", "Results", "Tags"];

const headings = (d: NotesDoc) =>
  d.content
    .filter((n): n is HeadingNode => n.type === "heading")
    .map((h) => ({
      title: h.content?.map((t) => (t.type === "text" ? t.text : "")).join("") ?? "",
      id: h.attrs.id,
      auto: h.attrs.auto ?? null,
    }));

const findings = (d: NotesDoc) => {
  const out: FindingNode[] = [];
  const walk = (blocks: BlockNode[]) => {
    for (const node of blocks) {
      if (node.type === "finding") out.push(node);
      if (node.type === "blockquote") walk(node.content);
      if (node.type === "bulletList" || node.type === "orderedList") node.content.forEach((item) => walk(item.content));
    }
  };
  walk(d.content);
  return out;
};

describe("incomplete parses (unclosed fences)", () => {
  it("flags a ``` fence or ::: block that runs to the end of the text", () => {
    expect(markdownToDoc("## A\n\n```python\nprint(1)\n\n## B\n").incomplete).toMatch(/```.*isn’t closed yet/);
    expect(markdownToDoc("## A\n\n:::finding[T]\nSummary\n\n## B").incomplete).toMatch(/:::finding block isn’t closed/);
    expect(markdownToDoc("- item\n\n  ~~~\n  code").incomplete).toMatch(/~~~ code block/);
  });

  it("doesn't flag closed or indented blocks", () => {
    expect(markdownToDoc("```\ncode\n```").incomplete).toBeUndefined();
    expect(markdownToDoc("````\na\n```\nb\n````\n\ntext").incomplete).toBeUndefined();
    expect(markdownToDoc(":::finding[T]\nS\n:::").incomplete).toBeUndefined();
    expect(markdownToDoc("    indented code").incomplete).toBeUndefined();
    expect(markdownToDoc("> ```\n> a\n> ```").incomplete).toBeUndefined();
  });

  it("flags a closing fence shorter than the opening one", () => {
    expect(markdownToDoc("````\ncode\n```").incomplete).toBeDefined();
  });
});

describe("identity across Markdown edits", () => {
  it("keeps section ids and auto markers through a transient parse that swallowed them (MD-1)", () => {
    const opened = normalizeDoc(templateDoc(TEMPLATE));
    const md = docToMarkdown(opened);
    const at = md.indexOf("## Hypothesis");
    // A half-typed fence swallows everything after it for one parse…
    const transient = markdownToDoc(`${md.slice(0, at)}\`\`\`python\nprint(1)\n\n${md.slice(at)}`, {
      previous: opened,
      fallback: opened,
    });
    expect(transient.incomplete).toBeDefined();
    // …even if a caller used it as `previous`, the opening doc restores identity once it's closed.
    const closed = markdownToDoc(`${md.slice(0, at)}\`\`\`python\nprint(1)\n\`\`\`\n\n${md.slice(at)}`, {
      previous: transient.doc,
      fallback: opened,
    });
    expect(headings(closed.doc)).toEqual(headings(opened));
  });

  it("finds a moved section by its title", () => {
    const opened = normalizeDoc(templateDoc(TEMPLATE));
    const md = docToMarkdown(opened).replace("## Tags\n", "");
    const moved = markdownToDoc(`## Tags\n\n${md}`, { previous: opened });
    const tags = headings(moved.doc).find((h) => h.title === "Tags")!;
    expect(tags).toEqual(headings(opened).find((h) => h.title === "Tags"));
  });

  it("never makes a hand-written heading an auto section by position (MD-2)", () => {
    const opened = normalizeDoc(templateDoc(TEMPLATE));
    const replaced = markdownToDoc(
      "## Summary\n\nThe authors screen genes.\n\n## Methods\n\nCRISPR.\n\n## Results\n\nHits.",
      {
        previous: opened,
      },
    );
    expect(headings(replaced.doc).map((h) => h.auto)).toEqual([null, null, null]);
    expect(deriveNotes(replaced.doc).sections.filter((s) => s.auto)).toEqual([]);
    // Keeping the title (any case / spacing) keeps the marker.
    const kept = markdownToDoc("##   paper DETAILS \n\n## Tags", { previous: opened });
    expect(headings(kept.doc).map((h) => h.auto)).toEqual(["paper_details", "tags"]);
  });

  it("gives hand-typed findings stable ids across parses (MD-7)", () => {
    const first = markdownToDoc(":::finding[Typed by hand]\nTwelve hits.\n:::\n\nMore text");
    const id = findings(first.doc)[0]!.attrs.id;
    const second = markdownToDoc(":::finding[Typed by hand]\nTwelve hits.\n:::\n\nMore text, edited", {
      previous: first.doc,
    });
    expect(findings(second.doc)[0]!.attrs.id).toBe(id);
    // The summary changed: matched by title (and order).
    const third = markdownToDoc(":::finding[Typed by hand]\nThirteen hits.\n:::", { previous: second.doc });
    expect(findings(third.doc)[0]!.attrs.id).toBe(id);
  });

  it("leaves a repeated finding id with the node that matches its previous owner", () => {
    const previous = markdownToDoc(":::finding[Original]{#fnd_orig}\nS\n:::").doc;
    const pasted = markdownToDoc(
      ":::finding[Copy to edit]{#fnd_orig}\nX\n:::\n\n:::finding[Original]{#fnd_orig}\nS\n:::",
      {
        previous,
      },
    );
    const [copy, original] = findings(pasted.doc);
    expect(original!.attrs.id).toBe("fnd_orig");
    expect(copy!.attrs.id).not.toBe("fnd_orig");
    expect(pasted.warnings).toHaveLength(1);
  });
});

describe("finding labels (MD-6)", () => {
  it("are F1…Fn in document order, nested findings included, whatever label= says", () => {
    const parsed = markdownToDoc(
      ":::finding[Beta]{label=F2}\nb\n:::\n\n> :::finding[Nested]{label=F9}\n> n\n> :::\n\n:::finding[Gamma]\ng\n:::\n\n:::finding[Alpha]{label=F1}\na\n:::",
    );
    expect(findings(parsed.doc).map((f) => [f.attrs.title, f.attrs.label])).toEqual([
      ["Beta", "F1"],
      ["Nested", "F2"],
      ["Gamma", "F3"],
      ["Alpha", "F4"],
    ]);
    // …and the findings table gets every one of them, in the same order (MD-9 / P2).
    expect(deriveNotes(parsed.doc).findings.map((f) => [f.label, f.title, f.position])).toEqual([
      ["F1", "Beta", 0],
      ["F2", "Nested", 1],
      ["F3", "Gamma", 2],
      ["F4", "Alpha", 3],
    ]);
  });

  it("normalizeDoc renumbers them, so the round trip stays lossless", () => {
    const d = doc(finding("F7", "A", ["a"]), finding("F7", "B", ["b"]));
    const normalized = normalizeDoc(d);
    expect(findings(normalized).map((f) => f.attrs.label)).toEqual(["F1", "F2"]);
    expect(markdownToDoc(docToMarkdown(d), { previous: d }).doc).toEqual(normalized);
  });
});

describe("link text starting with ^ (MD-4)", () => {
  it.each(["^1", "^2", "^", "^x", "^12 and more"])("keeps a link with text %j next to footnotes", (value) => {
    const d = doc(
      p(
        text("Shown in ref "),
        link(value, "https://doi.org/10.1/x"),
        text(" and a note"),
        footnote("First"),
        footnote("Second", 5),
      ),
    );
    const markdown = docToMarkdown(d);
    const parsed = markdownToDoc(markdown, { previous: d });
    expect(parsed.doc, markdown).toEqual(normalizeDoc(d));
    expect(parsed.warnings).toEqual([]);
  });
});

describe("hand-written Markdown that changes meaning (MD-10)", () => {
  it("warns when a footnote is referenced twice", () => {
    const { warnings, doc: parsed } = markdownToDoc("a[^1] and b[^1]\n\n[^1]: shared note");
    expect(warnings.join(" ")).toMatch(/\[\^1\] is used more than once/);
    expect(deriveNotes(parsed).footnotes).toHaveLength(2);
  });

  it("warns when a reference link's title is dropped", () => {
    const { warnings } = markdownToDoc('See [a][r].\n\n[r]: https://x.y "Title here"');
    expect(warnings).toContain("Link titles aren't supported; they were dropped.");
  });
});

describe("Markdown exports read back (EH-5)", () => {
  it("ignores YAML front matter and the title line, without warnings", () => {
    const parsed = markdownToDoc(
      '---\ntitle: "A paper"\nauthors:\n  - "Lee, A."\n---\n# A *paper*\n\n## Methods\n\nCRISPR.',
    );
    expect(parsed.warnings).toEqual([]);
    expect(headings(parsed.doc).map((h) => h.title)).toEqual(["Methods"]);
  });

  it("re-imports a real export with the notes intact", () => {
    const notes = normalizeDoc(doc(h2("Research question"), p("Which genes?", footnote("See intro.", 2))));
    const paper = {
      id: "00000000-0000-4000-8000-000000000001",
      title: "Genome-wide *screens* [of] PINK1",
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
      status: "read",
      tags: [{ name: "PINK1", type: "Gene" }],
    } as unknown as ExportPaper;
    const exported = renderMarkdown({
      paper,
      doc: notes,
      figures: new Map(),
      exportedAt: new Date("2026-12-15T10:00:00.000Z"),
      options: { pageSize: "A4" },
    });
    const parsed = markdownToDoc(exported, { previous: notes });
    expect(parsed.warnings).toEqual([]);
    expect(parsed.doc).toEqual(notes);
  });

  it("doesn't take a leading horizontal rule for front matter", () => {
    const d = doc({ type: "horizontalRule" }, p("a"), { type: "horizontalRule" });
    expect(markdownToDoc(docToMarkdown(d)).doc).toEqual(normalizeDoc(d));
  });
});
