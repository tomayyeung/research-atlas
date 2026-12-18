import { Editor, getSchema, type JSONContent } from "@tiptap/core";
import { Node, type Schema } from "@tiptap/pm/model";
import { describe, expect, it } from "vitest";
import { notesExtensions } from "@/components/editor/extensions";
import { isAllowedHref } from "@/components/editor/extensions/link";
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
  templateDoc,
  text,
  ul,
} from "@/lib/notes/builders";
import type { NotesDoc } from "@/lib/notes/schema";

const schema = getSchema(notesExtensions());

/** A document using every node and mark of the notes schema. */
function kitchenSink(): NotesDoc {
  return doc(
    p("Before the first section, with a ", link("link", "https://example.org"), "."),
    h2("Paper details", "paper_details"),
    h2("Research question"),
    p(
      b("Bold"),
      " ",
      i("italic"),
      " ",
      text("under", "underline"),
      " ",
      text("struck", "strike"),
      " ",
      code("code()"),
      " ",
      text("marked", "highlight"),
      " ",
      text("both", "bold", "italic"),
      " cite ",
      pageChip(4),
      " note",
      footnote("A footnote.", 7),
      footnote("Pageless."),
    ),
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Commented", marks: [{ type: "comment", attrs: { id: "c_1" } }] },
        { type: "hardBreak" },
        { type: "text", text: "code link", marks: [{ type: "link", attrs: { href: "/papers" } }, { type: "code" }] },
      ],
    },
    h3("Sub heading"),
    ul(["one"], ["two ", b("bold")]),
    ol(["first"], ["second"]),
    { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [p("third")] }] },
    tasks([true, "done"], [false, "todo"]),
    {
      type: "taskList",
      content: [
        { type: "taskItem", attrs: { checked: false }, content: [p("parent"), tasks([true, "nested"]) as never] },
      ],
    },
    blockquote("A plain quote."),
    paperQuote("Quoted from the paper.", 4, "Results", "hl_1"),
    paperQuote("No page.", null, null),
    table(["Condition", "n"], [["Control", "6"]]),
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [{ type: "tableCell", attrs: { colspan: 2, rowspan: 1 }, content: [p("wide"), p("two paras")] }],
        },
      ],
    },
    figure("fig-uuid", "PINK1 builds up", 5, "wide"),
    figure(null, "", null),
    finding("F1", "Knockouts cut recruitment", ["Summary with ", pageChip(3)], ["fig-uuid"]),
    finding("F2", "", []),
    hr(),
    { type: "codeBlock", attrs: { language: "python" }, content: [{ type: "text", text: "print(1)" }] },
    { type: "codeBlock", content: [] },
    h2(""),
    p(),
  );
}

/** Fill in schema defaults and drop empty content arrays: the shape ProseMirror's toJSON() emits. */
function normalize(json: JSONContent, s: Schema): JSONContent {
  const out: JSONContent = { type: json.type };
  const spec = json.type === "text" ? null : s.nodes[json.type!]!;
  if (spec && Object.keys(spec.spec.attrs ?? {}).length) {
    const defaults = Object.entries(spec.spec.attrs ?? {}).map(([name, attr]) => [name, attr.default]);
    out.attrs = { ...Object.fromEntries(defaults), ...json.attrs };
  }
  if (json.marks?.length) {
    out.marks = json.marks.map((m) => {
      const type = s.marks[m.type]!;
      return Object.keys(type.spec.attrs ?? {}).length ? { type: m.type, attrs: { ...m.attrs } } : { type: m.type };
    });
  }
  if (json.text !== undefined) out.text = json.text;
  if (json.content?.length) out.content = json.content.map((c) => normalize(c, s));
  return out;
}

function roundTrip(input: NotesDoc) {
  return Node.fromJSON(schema, input).toJSON();
}

describe("notes schema", () => {
  it("has exactly the nodes and marks of schema.ts", () => {
    expect(Object.keys(schema.nodes).sort()).toEqual(
      [
        "blockquote",
        "bulletList",
        "codeBlock",
        "doc",
        "figure",
        "finding",
        "footnote",
        "hardBreak",
        "heading",
        "horizontalRule",
        "listItem",
        "orderedList",
        "pageChip",
        "paperQuote",
        "paragraph",
        "table",
        "tableCell",
        "tableHeader",
        "tableRow",
        "taskItem",
        "taskList",
        "text",
      ].sort(),
    );
    expect(Object.keys(schema.marks).sort()).toEqual(
      ["bold", "code", "comment", "highlight", "italic", "link", "strike", "underline"].sort(),
    );
  });

  it("stores only the attributes schema.ts declares", () => {
    const attrs = (name: string) => Object.keys(schema.nodes[name]!.spec.attrs ?? {}).sort();
    expect(attrs("heading")).toEqual(["auto", "id", "level"]);
    expect(attrs("orderedList")).toEqual(["start"]);
    expect(attrs("tableCell")).toEqual(["colspan", "rowspan"]);
    expect(attrs("tableHeader")).toEqual(["colspan", "rowspan"]);
    expect(attrs("taskItem")).toEqual(["checked"]);
    expect(attrs("codeBlock")).toEqual(["language"]);
    expect(attrs("paperQuote")).toEqual(["highlightId", "page", "section"]);
    expect(attrs("pageChip")).toEqual(["page"]);
    expect(attrs("footnote")).toEqual(["id", "page", "text"]);
    expect(attrs("figure")).toEqual(["caption", "figureId", "id", "page", "width"]);
    expect(attrs("finding")).toEqual(["figureIds", "id", "label", "title"]);
    for (const name of ["paragraph", "bulletList", "listItem", "taskList", "blockquote", "table", "tableRow"]) {
      expect(attrs(name), name).toEqual([]);
    }
    expect(Object.keys(schema.marks.link!.spec.attrs ?? {})).toEqual(["href"]);
    expect(Object.keys(schema.marks.comment!.spec.attrs ?? {})).toEqual(["id"]);
    for (const name of ["bold", "italic", "underline", "strike", "code", "highlight"]) {
      expect(Object.keys(schema.marks[name]!.spec.attrs ?? {}), name).toEqual([]);
    }
  });

  it("round-trips builder documents (modulo attribute defaults and empty content)", () => {
    for (const input of [kitchenSink(), templateDoc(["Research question", "Paper details", "Tags"])]) {
      const output = roundTrip(input);
      expect(output).toEqual(normalize(input as JSONContent, schema));
      // A second pass is byte-for-byte stable.
      expect(JSON.stringify(roundTrip(output as NotesDoc))).toBe(JSON.stringify(output));
    }
  });

  it("produces a valid document for every builder doc", () => {
    expect(() => Node.fromJSON(schema, kitchenSink()).check()).not.toThrow();
  });

  it("lets code combine with other marks", () => {
    const node = Node.fromJSON(schema, doc(p(text("x", "bold", "code"))));
    expect(() => node.check()).not.toThrow();
  });
});

describe("isAllowedHref", () => {
  it.each([
    ["https://example.org/a?b#c", true],
    ["http://x.y", true],
    ["mailto:a@b.c", true],
    ["/papers/1", true],
    ["#footnotes", true],
    ["relative/path", true],
    ["javascript:alert(1)", false],
    ["JAVASCRIPT:alert(1)", false],
    ["data:text/html,hi", false],
    ["//evil.example", false],
    ["https://a b", false],
    ["", false],
  ])("%s → %s", (href, allowed) => {
    expect(isAllowedHref(href)).toBe(allowed);
  });
});

/** A headless editor whose state carries every plugin (Tiptap only adds them when mounted). */
function makeEditor(content: NotesDoc) {
  const editor = new Editor({ extensions: notesExtensions(), content });
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  return editor;
}

function topTypes(editor: Editor) {
  return (editor.getJSON().content ?? []).map((n) => n.type);
}

function findAll(json: JSONContent, type: string, out: JSONContent[] = []): JSONContent[] {
  if (json.type === type) out.push(json);
  for (const child of json.content ?? []) findAll(child, type, out);
  return out;
}

describe("commands", () => {
  it("insertFinding adds a labelled finding with an id", () => {
    const editor = makeEditor(doc(finding("F1", "First", ["a"]), p("x")));
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.commands.insertFinding();
    const findings = findAll(editor.getJSON(), "finding");
    expect(findings.map((f) => f.attrs!.label)).toEqual(["F1", "F2"]);
    expect(findings[1]!.attrs!.id).toMatch(/^fnd_/);
    expect(findings[1]!.attrs!.figureIds).toEqual([]);
  });

  it("insertFinding from inside a list puts the finding after the list", () => {
    const editor = makeEditor(doc(ul(["one"], ["two"]), p("after")));
    editor.commands.setTextSelection(4);
    editor.commands.insertFinding();
    expect(topTypes(editor)).toEqual(["bulletList", "finding", "paragraph"]);
  });

  it("insertFootnote and insertPageChip insert after the selection", () => {
    const editor = makeEditor(doc(p("hello world")));
    editor.commands.setTextSelection({ from: 1, to: 6 });
    editor.commands.insertFootnote("Note text");
    const para = editor.getJSON().content![0]! as JSONContent;
    expect(para.content!.map((n) => n.type)).toEqual(["text", "footnote", "text"]);
    expect(para.content![0]!.text).toBe("hello");
    expect(para.content![1]!.attrs).toMatchObject({ text: "Note text", page: null });
    expect(para.content![1]!.attrs!.id).toMatch(/^fn_/);

    editor.commands.insertPageChip(12);
    expect(findAll(editor.getJSON(), "pageChip")[0]!.attrs).toEqual({ page: 12 });
  });

  it("insertPaperQuote inserts a quote block", () => {
    const editor = makeEditor(doc(p("")));
    editor.commands.insertPaperQuote({ text: "Quoted", page: 4, section: "Results", highlightId: "hl_9" });
    const quote = findAll(editor.getJSON(), "paperQuote")[0]!;
    expect(quote.attrs).toEqual({ highlightId: "hl_9", page: 4, section: "Results" });
    expect(quote.content).toEqual([{ type: "text", text: "Quoted" }]);
    expect(topTypes(editor)).toEqual(["paperQuote", "paragraph"]);
    expect(editor.state.selection.$from.parent.type.name).toBe("paragraph");
  });

  it("insertFigure / setFigureAttrs / toggleFindingFigure", () => {
    const editor = makeEditor(doc(finding("F1", "A", ["s"]), p("")));
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.commands.insertFigure({ figureId: "fig-row-1", caption: "Cap" });
    let fig = findAll(editor.getJSON(), "figure")[0]!;
    expect(fig.attrs).toMatchObject({ figureId: "fig-row-1", caption: "Cap", page: null, width: "full" });
    expect(fig.attrs!.id).toMatch(/^fig_/);
    // The caret moves below the figure, so typing can't replace it.
    expect(editor.state.selection.empty).toBe(true);
    expect(editor.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(editor.state.doc.resolve(editor.state.selection.$from.before()).nodeBefore?.type.name).toBe("figure");

    let pos = -1;
    editor.state.doc.descendants((node, p) => {
      if (node.type.name === "figure") pos = p;
    });
    expect(editor.commands.setFigureAttrs(pos, { width: "half", page: 3 })).toBe(true);
    fig = findAll(editor.getJSON(), "figure")[0]!;
    expect(fig.attrs).toMatchObject({ width: "half", page: 3, caption: "Cap" });
    expect(editor.commands.setFigureAttrs(0, { width: "half" })).toBe(false);

    const findingId = findAll(editor.getJSON(), "finding")[0]!.attrs!.id as string;
    editor.commands.toggleFindingFigure(findingId, "fig-row-1");
    expect(findAll(editor.getJSON(), "finding")[0]!.attrs!.figureIds).toEqual(["fig-row-1"]);
    editor.commands.toggleFindingFigure(findingId, "fig-row-1");
    expect(findAll(editor.getJSON(), "finding")[0]!.attrs!.figureIds).toEqual([]);
  });
});

describe("integrity plugin", () => {
  it("keeps finding labels sequential", () => {
    const editor = makeEditor(doc(finding("F1", "a", ["x"]), finding("F2", "b", ["y"]), p("")));
    // Move the second finding above the first.
    const first = editor.state.doc.child(0);
    const second = editor.state.doc.child(1);
    editor.commands.command(({ tr }) => {
      tr.delete(first.nodeSize, first.nodeSize + second.nodeSize);
      tr.insert(0, second);
      return true;
    });
    const findings = findAll(editor.getJSON(), "finding");
    expect(findings.map((f) => [f.attrs!.title, f.attrs!.label])).toEqual([
      ["b", "F1"],
      ["a", "F2"],
    ]);
  });

  it("gives pasted duplicates fresh ids and keeps the original's", () => {
    const section = h2("Methods");
    const editor = makeEditor(doc(section, p("body"), p("")));
    const original = section.attrs.id;
    // Paste a copy of the heading at the start (before the original).
    editor.commands.command(({ tr }) => {
      tr.insert(0, editor.state.doc.child(0));
      return true;
    });
    const headings = findAll(editor.getJSON(), "heading");
    expect(headings).toHaveLength(2);
    expect(headings[1]!.attrs!.id).toBe(original);
    expect(headings[0]!.attrs!.id).not.toBe(original);
    expect(headings[0]!.attrs!.id).toMatch(/^sec_/);
  });

  it("fills missing ids and drops duplicate auto markers", () => {
    const editor = makeEditor(doc(h2("Tags", "tags"), p("")));
    editor.commands.insertContentAt(editor.state.doc.content.size, [
      { type: "heading", attrs: { level: 2, auto: "tags" }, content: [{ type: "text", text: "Tags" }] },
      { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Sub" }] },
    ]);
    const headings = findAll(editor.getJSON(), "heading");
    expect(headings.map((h) => h.attrs!.auto)).toEqual(["tags", null, null]);
    expect(headings[1]!.attrs!.id).toMatch(/^sec_/);
    expect(headings[2]!.attrs!.id).toMatch(/^h_/);
    expect(new Set(headings.map((h) => h.attrs!.id)).size).toBe(3);
  });

  it("splitting a heading gives the new part its own id", () => {
    const editor = makeEditor(doc(h2("Research question"), p("")));
    editor.commands.setTextSelection(1 + "Research".length);
    editor.commands.splitBlock();
    const types = topTypes(editor);
    expect(types.slice(0, 2)).toEqual(["heading", "heading"]);
    const [a, b2] = findAll(editor.getJSON(), "heading");
    expect(a!.attrs!.id).not.toBe(b2!.attrs!.id);
  });
});
