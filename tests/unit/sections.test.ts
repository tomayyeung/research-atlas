import { getSchema } from "@tiptap/core";
import { Node } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { notesExtensions } from "@/components/editor/extensions";
import { deriveNotes } from "@/lib/notes/derive";
import { doc, figure, finding, h2, h3, hr, p } from "@/lib/notes/builders";
import type { HeadingNode, NotesDoc } from "@/lib/notes/schema";
import { listSections, moveSection } from "@/lib/notes/sections";

const schema = getSchema(notesExtensions());

function stateOf(notes: NotesDoc) {
  return EditorState.create({ schema, doc: Node.fromJSON(schema, notes) });
}

/** Top-level block summary: headings by title, other blocks by their text. */
function outline(state: EditorState): string[] {
  const out: string[] = [];
  state.doc.forEach((node) => out.push(node.type.name === "heading" ? `#${node.textContent}` : node.textContent));
  return out;
}

const sec = (title: string) => h2(title);

describe("listSections", () => {
  it("lists H2 sections with ranges, titles and filled state matching deriveNotes", () => {
    const a = sec("Question");
    const b = h2("Paper details", "paper_details");
    const c = sec("Methods");
    const d = sec("");
    const e = sec("Figures");
    const notes = doc(p("preamble"), a, p("Why?"), b, c, p(), hr(), d, h3("only a subheading"), e, figure("f1", ""));
    const state = stateOf(notes);
    const sections = listSections(state.doc);

    expect(sections.map((s) => s.id)).toEqual([a, b, c, d, e].map((h) => h.attrs.id));
    expect(sections.map((s) => s.title)).toEqual([
      "Question",
      "Paper details",
      "Methods",
      "Untitled section",
      "Figures",
    ]);
    expect(sections.map((s) => s.auto)).toEqual([null, "paper_details", null, null, null]);
    expect(sections.map((s) => s.filled)).toEqual(deriveNotes(notes).sections.map((s) => s.filled));
    expect(sections.map((s) => s.filled)).toEqual([true, true, false, true, true]);

    // Ranges tile the document from the first heading to the end.
    expect(state.doc.nodeAt(sections[0]!.pos)?.attrs.id).toBe(a.attrs.id);
    for (let i = 1; i < sections.length; i++) expect(sections[i - 1]!.end).toBe(sections[i]!.pos);
    expect(sections.at(-1)!.end).toBe(state.doc.content.size);
  });

  it("returns nothing for a document without sections", () => {
    expect(listSections(stateOf(doc(p("just text"))).doc)).toEqual([]);
  });

  it("counts findings as content", () => {
    const s = sec("Key findings");
    const sections = listSections(stateOf(doc(s, finding("F1", "", []))).doc);
    expect(sections[0]!.filled).toBe(true);
  });
});

describe("moveSection", () => {
  const build = () => {
    const [a, b, c] = [sec("A"), sec("B"), sec("C")];
    const state = stateOf(doc(p("intro"), a, p("a1"), p("a2"), b, p("b1"), c, p("c1")));
    return { state, ids: { a: a.attrs.id, b: b.attrs.id, c: c.attrs.id } };
  };
  const move = (state: EditorState, id: string, before: string | null) =>
    state.apply(moveSection(state.tr, id, before));

  it("moves a section, with all its blocks, before another", () => {
    const { state, ids } = build();
    expect(outline(move(state, ids.c, ids.a))).toEqual(["intro", "#C", "c1", "#A", "a1", "a2", "#B", "b1"]);
    expect(outline(move(state, ids.a, ids.c))).toEqual(["intro", "#B", "b1", "#A", "a1", "a2", "#C", "c1"]);
  });

  it("moves a section to the end when `before` is null", () => {
    const { state, ids } = build();
    expect(outline(move(state, ids.a, null))).toEqual(["intro", "#B", "b1", "#C", "c1", "#A", "a1", "a2"]);
  });

  it("keeps content before the first section in place", () => {
    const { state, ids } = build();
    const moved = move(state, ids.b, ids.a);
    expect(outline(moved)[0]).toBe("intro");
    expect(listSections(moved.doc).map((s) => s.id)).toEqual([ids.b, ids.a, ids.c]);
  });

  it("keeps heading ids and attributes", () => {
    const { state, ids } = build();
    const moved = move(state, ids.c, ids.a);
    const headings: HeadingNode["attrs"][] = [];
    moved.doc.forEach((n) => n.type.name === "heading" && headings.push(n.attrs as HeadingNode["attrs"]));
    expect(headings.map((h) => h.id)).toEqual([ids.c, ids.a, ids.b]);
  });

  it("is a no-op when the section is already in place or ids are unknown", () => {
    const { state, ids } = build();
    expect(moveSection(state.tr, ids.a, ids.b).docChanged).toBe(false);
    expect(moveSection(state.tr, ids.a, ids.a).docChanged).toBe(false);
    expect(moveSection(state.tr, ids.c, null).docChanged).toBe(false);
    expect(moveSection(state.tr, "nope", ids.a).docChanged).toBe(false);
    expect(moveSection(state.tr, ids.a, "nope").docChanged).toBe(false);
  });

  it("returns a valid document", () => {
    const { state, ids } = build();
    expect(() => move(state, ids.b, null).doc.check()).not.toThrow();
  });
});
