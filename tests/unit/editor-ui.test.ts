import { Editor, type JSONContent } from "@tiptap/core";
import { NodeSelection, type EditorState } from "@tiptap/pm/state";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { keepSlashMenuOpen } from "@/components/editor/chrome/SlashMenu";
import { notesExtensions } from "@/components/editor/extensions";
import { moveBlockTransaction } from "@/components/editor/extensions/blockKeys";
import { insertBlockAndContinue } from "@/components/editor/extensions/caret";
import { findingBackspace, findingDelete } from "@/components/editor/extensions/finding";
import { imageProblem } from "@/components/editor/nodes/FigurePicker";
import { NotesRenderer, type RenderFigure } from "@/components/notes/NotesRenderer";
import { figureName } from "@/components/notes/figureName";
import { doc, figure, finding, h2, p, ul } from "@/lib/notes/builders";
import type { NotesDoc } from "@/lib/notes/schema";

function makeEditor(content: NotesDoc) {
  const editor = new Editor({ extensions: notesExtensions(), content });
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  return editor;
}

const topTypes = (editor: Editor) => (editor.getJSON().content ?? []).map((n) => n.type);
const texts = (editor: Editor) =>
  (editor.getJSON().content ?? []).map((n: JSONContent) => (n.content ?? []).map((c) => c.text ?? "").join(""));

/** Position at the end of the text of top-level block `index`. */
function endOf(editor: Editor, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i += 1) pos += editor.state.doc.child(i).nodeSize;
  return pos + editor.state.doc.child(index).nodeSize - 1;
}

describe("inserting a block at the end of a section", () => {
  const section = () => doc(h2("Methods"), p("Methods para."), h2("Key findings"));

  it("a figure leaves the caret in a new paragraph, not in the next heading", () => {
    const editor = makeEditor(section());
    editor.commands.setTextSelection(endOf(editor, 1));
    editor.commands.insertFigure({ figureId: "f1", caption: "" });
    expect(topTypes(editor).slice(0, 5)).toEqual(["heading", "paragraph", "figure", "paragraph", "heading"]);
    expect(editor.state.selection.$from.parent.type.name).toBe("paragraph");
    editor
      .chain()
      .command(({ tr }) => Boolean(tr.insertText("typed")))
      .run();
    expect(texts(editor).slice(0, 5)).toEqual(["Methods", "Methods para.", "", "typed", "Key findings"]);
  });

  it("a quote from the paper does the same", () => {
    const editor = makeEditor(section());
    editor.commands.setTextSelection(endOf(editor, 1));
    editor.commands.insertPaperQuote({ text: "Quoted", page: 2, section: null });
    expect(topTypes(editor).slice(0, 5)).toEqual(["heading", "paragraph", "paperQuote", "paragraph", "heading"]);
    expect(editor.state.selection.$from.parent.type.name).toBe("paragraph");
  });

  it("a divider does the same", () => {
    const editor = makeEditor(section());
    editor.commands.setTextSelection(endOf(editor, 1));
    editor
      .chain()
      .command(({ tr, state }) => insertBlockAndContinue(tr, state.schema.nodes.horizontalRule!.create()))
      .run();
    expect(topTypes(editor).slice(0, 5)).toEqual(["heading", "paragraph", "horizontalRule", "paragraph", "heading"]);
    expect(editor.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(texts(editor)[4]).toBe("Key findings");
  });

  it("a finding keeps a paragraph after it", () => {
    const editor = makeEditor(section());
    editor.commands.setTextSelection(endOf(editor, 1));
    editor.commands.insertFinding();
    expect(topTypes(editor).slice(0, 5)).toEqual(["heading", "paragraph", "finding", "paragraph", "heading"]);
  });
});

describe("Backspace at the start of a finding", () => {
  it("never merges a titled finding into the previous one", () => {
    const editor = makeEditor(doc(finding("F1", "T1", ["One."]), finding("F2", "Title two", ["Two."], ["fig-a"])));
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1);
    expect(findingBackspace(editor)).toBe(true);
    const findings = (editor.getJSON().content ?? []).filter((n) => n.type === "finding");
    expect(findings.map((f) => f.attrs?.title)).toEqual(["T1", "Title two"]);
    expect(findings[1]!.attrs?.figureIds).toEqual(["fig-a"]);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
  });

  it("turns an untitled, unlinked finding into a paragraph", () => {
    const editor = makeEditor(doc(finding("F1", "T1", ["One."]), finding("F2", "", ["Two."])));
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1);
    expect(findingBackspace(editor)).toBe(true);
    expect(topTypes(editor).slice(0, 2)).toEqual(["finding", "paragraph"]);
    expect(texts(editor).slice(0, 2)).toEqual(["One.", "Two."]);
  });

  it("Delete at the end of the previous block selects a titled finding", () => {
    const editor = makeEditor(doc(p("Intro"), finding("F1", "Title", ["One."])));
    editor.commands.setTextSelection(endOf(editor, 0));
    expect(findingDelete(editor)).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(texts(editor).slice(0, 2)).toEqual(["Intro", "One."]);
  });
});

describe("moving blocks with the keyboard", () => {
  const apply = (state: EditorState, dir: -1 | 1) => {
    const tr = moveBlockTransaction(state, dir);
    return tr ? state.apply(tr) : null;
  };
  const stateTexts = (state: EditorState) => state.doc.content.content.map((n) => n.textContent);

  it("swaps the current block with its neighbour and keeps the caret in it", () => {
    const editor = makeEditor(doc(p("one"), p("two"), p("three")));
    editor.commands.setTextSelection(endOf(editor, 1) - 1);
    let state = apply(editor.state, -1)!;
    expect(stateTexts(state).slice(0, 3)).toEqual(["two", "one", "three"]);
    expect(state.selection.$from.parent.textContent).toBe("two");
    state = apply(apply(state, 1)!, 1)!;
    expect(stateTexts(state).slice(0, 3)).toEqual(["one", "three", "two"]);
    expect(apply(apply(state, 1) ?? state, 1)).toBeNull();
  });

  it("moves a list item inside its list", () => {
    const editor = makeEditor(doc(ul(["a"], ["b"]), p("after")));
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize - 3);
    const state = apply(editor.state, -1)!;
    expect(state.doc.child(0).content.content.map((li) => li.textContent)).toEqual(["b", "a"]);
    expect(state.doc.child(1).textContent).toBe("after");
  });

  it("moves a selected figure", () => {
    const editor = makeEditor(doc(p("one"), figure("f1", "Cap", null)));
    editor.commands.setNodeSelection(editor.state.doc.child(0).nodeSize);
    const state = apply(editor.state, -1)!;
    expect(state.doc.child(0).type.name).toBe("figure");
    expect(state.selection).toBeInstanceOf(NodeSelection);
  });
});

describe("slash menu query", () => {
  it.each([
    ["heading 2", true],
    ["quote from paper", true],
    ["head", true],
    ["xyz", true], // no match yet, but still one word: shows "No matching blocks"
    [" and", false],
    ["heading  ", false],
    ["xyz more", false],
  ])("%j keeps the menu open: %s", (query, open) => {
    expect(keepSlashMenuOpen(query)).toBe(open);
  });
});

describe("image upload check", () => {
  it("accepts PNG/JPG/WebP/TIFF up to 25 MB, with the server's messages otherwise", () => {
    expect(imageProblem({ name: "a.png", type: "image/png", size: 1000 })).toBeNull();
    expect(imageProblem({ name: "scan.tif", type: "", size: 1000 })).toBeNull();
    expect(imageProblem({ name: "a.gif", type: "image/gif", size: 1000 })).toBe("Use a PNG, JPG, WebP or TIFF image.");
    expect(imageProblem({ name: "a.png", type: "image/png", size: 27 * 1024 * 1024 })).toBe(
      "Images must be 25 MB or smaller.",
    );
  });
});

describe("figure names", () => {
  it("falls back to the caption, then Figure N", () => {
    expect(figureName("Fig 2B", "Caption", 1)).toBe("Fig 2B");
    expect(figureName(null, "  Parkin   recruitment after CCCP in HeLa cells ", 3)).toBe(
      "Parkin recruitment after CC…",
    );
    expect(figureName("", "", 4)).toBe("Figure 4");
  });
});

describe("NotesRenderer auto sections", () => {
  const render = (notes: NotesDoc, figures = new Map<string, RenderFigure>()) =>
    renderToStaticMarkup(
      createElement(NotesRenderer, { doc: notes, footnotes: [], ctx: { figures, citation: "Lee et al. 2023" } }),
    );

  it("leaves out an auto section with nothing written under it", () => {
    const html = render(
      doc(h2("Paper details", "paper_details"), h2("Research question"), p("Why?"), h2("Tags", "tags"), p()),
    );
    expect(html).not.toContain("Paper details");
    expect(html).not.toContain("Tags");
    expect(html).toContain("Why?");
  });

  it("shows text written under an auto section", () => {
    const html = render(doc(h2("Research question"), p("Why?"), h2("Tags", "tags"), p("BOTTOM LINE TEXT")));
    expect(html).toContain("Tags");
    expect(html).toContain("BOTTOM LINE TEXT");
    expect(html).toContain("Filled in from the entry header");
  });

  it("names unlabelled figures linked from findings", () => {
    const figures = new Map<string, RenderFigure>([["f1", { url: null, label: null, caption: "" }]]);
    const html = render(
      doc(h2("Key findings"), finding("F1", "T", ["S."], ["f1"]), figure("f1", "Mito counts", null)),
      figures,
    );
    expect(html).toContain("Mito counts");
  });
});
