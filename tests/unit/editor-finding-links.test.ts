import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { notesExtensions } from "@/components/editor/extensions";
import { findingOfFigure, linkedFigureIds, listFindings } from "@/components/editor/extensions/finding";
import { doc, figure, finding, p } from "@/lib/notes/builders";
import type { BlockNode, NotesDoc } from "@/lib/notes/schema";

function makeEditor(content: NotesDoc) {
  const editor = new Editor({ extensions: notesExtensions(), content });
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  return editor;
}

/** Each finding's figure ids, in document order. */
const links = (editor: Editor) => listFindings(editor.state.doc).map((f) => f.figureIds);
const ids = (editor: Editor) => listFindings(editor.state.doc).map((f) => f.id);

/** Three findings (one inside a quote), and a figure; `lists` gives each finding's figure ids. */
function threeFindings(lists: [string[], string[], string[]]) {
  const quoted: BlockNode = { type: "blockquote", content: [p("Aside"), finding("F3", "Three", ["Third."], lists[2])] };
  return makeEditor(
    doc(
      finding("F1", "One", ["First."], lists[0]),
      finding("F2", "Two", ["Second."], lists[1]),
      quoted,
      figure("fig-a", "A"),
      p(""),
    ),
  );
}

describe("linking a figure to a finding", () => {
  it("links it to one finding and removes it from the others, in one undo step", () => {
    const editor = threeFindings([["fig-a", "fig-b"], ["fig-a"], ["fig-a"]]);
    const [, second] = ids(editor);
    expect(editor.commands.setFigureFinding("fig-a", second!)).toBe(true);
    expect(links(editor)).toEqual([["fig-b"], ["fig-a"], []]);
    editor.commands.undo();
    expect(links(editor)).toEqual([["fig-a", "fig-b"], ["fig-a"], ["fig-a"]]);
  });

  it("adds it to the end of the finding's figures", () => {
    const editor = threeFindings([["fig-b"], [], []]);
    const [first] = ids(editor);
    editor.commands.setFigureFinding("fig-a", first!);
    expect(links(editor)).toEqual([["fig-b", "fig-a"], [], []]);
  });

  it("“Not linked” removes it from every finding", () => {
    const editor = threeFindings([["fig-a"], ["fig-b", "fig-a"], ["fig-a"]]);
    expect(editor.commands.setFigureFinding("fig-a", null)).toBe(true);
    expect(links(editor)).toEqual([[], ["fig-b"], []]);
    editor.commands.undo();
    expect(links(editor)).toEqual([["fig-a"], ["fig-b", "fig-a"], ["fig-a"]]);
  });

  it("refuses a finding that isn't in the notes", () => {
    const editor = threeFindings([["fig-a"], [], []]);
    expect(editor.commands.setFigureFinding("fig-a", "fnd_missing")).toBe(false);
    expect(links(editor)).toEqual([["fig-a"], [], []]);
  });

  it("toggling follows the same rule", () => {
    const editor = threeFindings([["fig-a"], [], []]);
    const [first, second] = ids(editor);
    editor.commands.toggleFindingFigure(second!, "fig-a");
    expect(links(editor)).toEqual([[], ["fig-a"], []]);
    editor.commands.toggleFindingFigure(second!, "fig-a");
    expect(links(editor)).toEqual([[], [], []]);
    editor.commands.toggleFindingFigure(first!, "fig-a");
    expect(links(editor)).toEqual([["fig-a"], [], []]);
  });
});

describe("which finding a figure belongs to", () => {
  it("is the first finding (in document order) that lists it, as save_note decides", () => {
    const editor = threeFindings([[], ["fig-a"], ["fig-a"]]);
    const findings = listFindings(editor.state.doc);
    expect(findingOfFigure(findings, "fig-a")?.label).toBe("F2");
    expect(findingOfFigure(findings, "fig-b")).toBeNull();
  });

  it("shows a figure listed under two findings (older notes) only under the first", () => {
    const editor = threeFindings([["fig-a", "fig-b"], ["fig-a", "fig-c"], ["fig-c"]]);
    const [first, second, third] = ids(editor);
    expect(linkedFigureIds(editor.state.doc, first!)).toEqual(["fig-a", "fig-b"]);
    expect(linkedFigureIds(editor.state.doc, second!)).toEqual(["fig-c"]);
    expect(linkedFigureIds(editor.state.doc, third!)).toEqual([]);
    expect(linkedFigureIds(editor.state.doc, "fnd_missing")).toEqual([]);
  });

  it("lists a figure a finding names twice (hand-edited Markdown) once", () => {
    const editor = threeFindings([["fig-a", "fig-b", "fig-a"], [], []]);
    const [first] = ids(editor);
    expect(links(editor)[0]).toEqual(["fig-a", "fig-b", "fig-a"]);
    expect(linkedFigureIds(editor.state.doc, first!)).toEqual(["fig-a", "fig-b"]);
  });
});
