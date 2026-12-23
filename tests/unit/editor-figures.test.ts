import { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import {
  figureNodeAttrs,
  findBlock,
  insertedFiguresMessage,
  insertFigureBlock,
  insertQueuedFigures,
  placeForFigures,
  selectBlock,
} from "@/components/editor/chrome/figureInserts";
import { placeAtSavedCursor } from "@/components/editor/chrome/quotes";
import type { EditorFigure } from "@/components/editor/EditorDataContext";
import { notesExtensions } from "@/components/editor/extensions";
import { doc, figure, finding, h2, p } from "@/lib/notes/builders";
import { MAX_CAPTION } from "@/lib/notes/limits";
import type { NotesDoc } from "@/lib/notes/schema";

function makeEditor(content: NotesDoc) {
  const editor = new Editor({ extensions: notesExtensions(), content });
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  return editor;
}

const topTypes = (editor: Editor) => (editor.getJSON().content ?? []).map((n) => n.type);

const fig = (id: string, extra: Partial<EditorFigure> = {}): EditorFigure => ({
  id,
  url: null,
  label: "Fig 2B",
  title: "PINK1 builds up",
  caption: "The legend.",
  figureType: null,
  sourcePage: 5,
  ...extra,
});

describe("figureNodeAttrs", () => {
  it("takes the figure's caption and page", () => {
    expect(figureNodeAttrs(fig("f1"))).toEqual({ figureId: "f1", caption: "The legend.", page: 5 });
  });

  it("falls back to the title without a caption, and clamps long captions", () => {
    expect(figureNodeAttrs(fig("f1", { caption: "  " })).caption).toBe("PINK1 builds up");
    expect(figureNodeAttrs(fig("f1", { caption: "x".repeat(MAX_CAPTION + 50) })).caption).toHaveLength(MAX_CAPTION);
  });

  it("keeps the block's own caption and page", () => {
    expect(figureNodeAttrs(fig("f1"), { caption: "Mine", page: 2 })).toEqual({
      figureId: "f1",
      caption: "Mine",
      page: 2,
    });
    expect(figureNodeAttrs(fig("f1", { sourcePage: null }), { caption: "" })).toEqual({
      figureId: "f1",
      caption: "The legend.",
      page: null,
    });
  });
});

describe("inserting figures", () => {
  it("goes after the paragraph holding the caret, without splitting it", () => {
    const editor = makeEditor(doc(h2("Intro"), p("First paragraph."), h2("Results")));
    const inPara = editor.state.doc.child(0).nodeSize + 1 + 5;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, inPara)));

    const pos = insertFigureBlock(editor, fig("f1"), { focus: false });

    // (The editor keeps an empty paragraph at the very end.)
    expect(topTypes(editor).slice(0, 5)).toEqual(["heading", "paragraph", "figure", "paragraph", "heading"]);
    expect(editor.state.doc.child(1).textContent).toBe("First paragraph.");
    expect(editor.state.doc.nodeAt(pos!)?.attrs).toMatchObject({ figureId: "f1", caption: "The legend.", page: 5 });
  });

  it("doesn't replace a selected figure", () => {
    const editor = makeEditor(doc(h2("Intro"), figure("old", "Old"), p("After.")));
    const figPos = editor.state.doc.child(0).nodeSize;
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, figPos)));

    insertFigureBlock(editor, fig("f1"), { focus: false });

    const ids = (editor.getJSON().content ?? []).filter((n) => n.type === "figure").map((n) => n.attrs?.figureId);
    expect(ids).toEqual(["old", "f1"]);
  });

  it("inserts queued figures in order at the end without a saved cursor, skipping unknown ones", () => {
    const editor = makeEditor(doc(h2("Intro"), p("Text.")));
    placeAtSavedCursor(editor, null);

    const { first, inserted } = insertQueuedFigures(
      editor,
      ["f1", "gone", "f2"],
      [fig("f1"), fig("f2", { label: "Fig 3" })],
    );

    expect(inserted.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(topTypes(editor)).toEqual(["heading", "paragraph", "figure", "figure", "paragraph"]);
    expect(editor.state.doc.nodeAt(first!)?.attrs.figureId).toBe("f1");
  });

  it("names what was inserted", () => {
    expect(insertedFiguresMessage([{ label: "Fig 2B" }])).toBe("Inserted Fig 2B");
    expect(insertedFiguresMessage([{ label: "Fig 2B" }, { label: "Fig 3" }])).toBe("Inserted Fig 2B and Fig 3");
    expect(insertedFiguresMessage([{ label: null }])).toBe("Inserted a figure");
    expect(insertedFiguresMessage([{ label: "A" }, { label: null }, { label: "C" }])).toBe("Inserted 3 figures");
  });
});

describe("selecting a block by id (?block=)", () => {
  const notes = () => {
    const f = figure("row-1", "Cap");
    const finding1 = finding("F1", "A finding", ["Summary text"]);
    return { f, finding1, content: doc(h2("Findings"), finding1, f, p("End.")) };
  };

  it("selects a figure as a node", () => {
    const { f, content } = notes();
    const editor = makeEditor(content);
    const pos = selectBlock(editor, f.attrs.id);
    expect(pos).not.toBeNull();
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect((editor.state.selection as NodeSelection).node.attrs.figureId).toBe("row-1");
  });

  it("puts the caret at the end of a finding's text", () => {
    const { finding1, content } = notes();
    const editor = makeEditor(content);
    const pos = selectBlock(editor, finding1.attrs.id)!;
    const { selection } = editor.state;
    expect(selection.empty).toBe(true);
    expect(selection.$from.parent.type.name).toBe("finding");
    expect(selection.from).toBe(pos + 1 + editor.state.doc.nodeAt(pos)!.content.size);
  });

  it("ignores unknown ids", () => {
    const editor = makeEditor(notes().content);
    const before = editor.state.selection;
    expect(selectBlock(editor, "fig_missing")).toBeNull();
    expect(findBlock(editor.state.doc, "fig_missing")).toBeNull();
    expect(editor.state.selection.eq(before)).toBe(true);
  });
});

describe("placeForFigures", () => {
  it("without a saved cursor, puts queued figures at the end of the Figures section", () => {
    const editor = makeEditor(
      doc(h2("Summary"), p("Text"), h2("Figures & images"), p("Existing"), h2("Tags", "tags"), p("")),
    );
    placeForFigures(editor, null);
    insertQueuedFigures(editor, ["f1"], [fig("f1")]);
    expect(topTypes(editor)).toEqual([
      "heading",
      "paragraph",
      "heading",
      "paragraph",
      "figure",
      "paragraph", // insertFigure leaves the caret in a paragraph below the figure
      "heading",
      "paragraph",
    ]);
    editor.destroy();
  });

  it("goes right after a figure that ends the Figures section, not under the next heading", () => {
    const editor = makeEditor(doc(h2("Figures & images"), figure("old", "Old figure"), h2("Key findings"), p("KF")));
    placeForFigures(editor, null);
    insertQueuedFigures(editor, ["f1"], [fig("f1")]);
    const blocks = (editor.getJSON().content ?? []).map((n) =>
      n.type === "figure"
        ? `figure:${n.attrs?.figureId}`
        : n.type === "heading"
          ? `heading:${(n.content?.[0] as { text?: string } | undefined)?.text}`
          : n.type,
    );
    expect(blocks).toEqual([
      "heading:Figures & images",
      "figure:old",
      "figure:f1",
      "paragraph",
      "heading:Key findings",
      "paragraph",
    ]);
    editor.destroy();
  });

  it("falls back to the end of the notes without a Figures section", () => {
    const editor = makeEditor(doc(h2("Summary"), p("Text")));
    placeForFigures(editor, null);
    insertQueuedFigures(editor, ["f1"], [fig("f1")]);
    expect(topTypes(editor).slice(-2)).toEqual(["figure", "paragraph"]);
    editor.destroy();
  });
});
