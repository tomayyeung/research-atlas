import { Editor, type JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { availableBlocks, BLOCKS } from "@/components/editor/blocks";
import {
  comparableSize,
  cursorOf,
  filterHighlights,
  insertedMessage,
  insertHighlightQuote,
  insertionPoint,
  insertQueuedQuotes,
  quotePickerUnavailable,
} from "@/components/editor/chrome/quotes";
import type { EditorData } from "@/components/editor/EditorDataContext";
import { notesExtensions } from "@/components/editor/extensions";
import type { PdfInfo } from "@/lib/data/papers";
import { doc, h2, p } from "@/lib/notes/builders";
import type { NotesDoc } from "@/lib/notes/schema";
import type { PendingQuote } from "@/lib/pending-insert";

function makeEditor(content: NotesDoc) {
  const editor = new Editor({ extensions: notesExtensions(), content });
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  return editor;
}

const topTypes = (editor: Editor) => (editor.getJSON().content ?? []).map((n) => n.type);
const quoteTexts = (editor: Editor) =>
  (editor.getJSON().content ?? [])
    .filter((n: JSONContent) => n.type === "paperQuote")
    .map((n: JSONContent) => (n.content ?? []).map((c) => c.text ?? "").join(""));

const queued = (id: string, quote: string, page = 3): PendingQuote => ({
  highlightId: id,
  quote,
  page,
  sectionLabel: "Results",
});

/** Intro / Results, one paragraph each. */
const notes = () => doc(h2("Intro"), p("First paragraph."), h2("Results"), p("Second paragraph."));

/** Position inside the text of top-level block `index`, `offset` characters in. */
function inside(editor: Editor, index: number, offset: number): number {
  let pos = 0;
  for (let i = 0; i < index; i += 1) pos += editor.state.doc.child(i).nodeSize;
  return pos + 1 + offset;
}

const pdf: PdfInfo = {
  filename: "paper.pdf",
  pageCount: 12,
  sizeBytes: 1000,
  textStatus: "ready",
  source: "upload",
  addedAt: null,
};

describe("insertionPoint", () => {
  it("trusts a cursor saved for a document of the same size", () => {
    expect(insertionPoint({ pos: 5, docSize: 40 }, 40)).toBe(5);
    expect(insertionPoint({ pos: 40, docSize: 40 }, 40)).toBe(40);
  });

  it("ignores a cursor saved for other notes, none at all, or one outside the document", () => {
    expect(insertionPoint({ pos: 5, docSize: 41 }, 40)).toBeNull();
    expect(insertionPoint(null, 40)).toBeNull();
    expect(insertionPoint({ pos: 41, docSize: 40 }, 40)).toBeNull();
    expect(insertionPoint({ pos: -1, docSize: 40 }, 40)).toBeNull();
  });
});

describe("comparableSize", () => {
  it("doesn't count empty paragraphs at the end (saving drops them, the editor adds one back)", () => {
    const editor = makeEditor(notes());
    const plain = editor.schema.nodeFromJSON(notes());
    const trailing = editor.schema.nodeFromJSON(doc(...notes().content, p(), p()));
    expect(comparableSize(plain)).toBe(plain.content.size);
    expect(comparableSize(trailing)).toBe(plain.content.size);
  });

  it("keeps empty paragraphs before the end", () => {
    const editor = makeEditor(notes());
    const gap = editor.schema.nodeFromJSON(doc(h2("Intro"), p(), p("Text.")));
    expect(comparableSize(gap)).toBe(gap.content.size);
  });
});

describe("inserting quotes queued in the PDF viewer", () => {
  it("goes in after the paragraph the saved cursor was in, without splitting it", () => {
    const editor = makeEditor(notes());
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, inside(editor, 1, 5))));
    const saved = cursorOf(editor.state);

    const { first, count } = insertQueuedQuotes(editor, [queued("hl_1", "Quoted text.")], saved);

    expect(count).toBe(1);
    expect(topTypes(editor).slice(0, 5)).toEqual(["heading", "paragraph", "paperQuote", "paragraph", "heading"]);
    expect(editor.state.doc.child(1).textContent).toBe("First paragraph.");
    const quote = editor.state.doc.nodeAt(first!);
    expect(quote?.type.name).toBe("paperQuote");
    expect(quote?.attrs).toMatchObject({ highlightId: "hl_1", page: 3, section: "Results" });
    expect(quote?.textContent).toBe("Quoted text.");
  });

  it("goes at the end of the notes when the saved cursor belongs to other notes", () => {
    const editor = makeEditor(notes());
    const saved = { pos: inside(editor, 1, 5), docSize: comparableSize(editor.state.doc) + 7 };

    insertQueuedQuotes(editor, [queued("hl_1", "Quoted text.")], saved);

    const types = topTypes(editor);
    expect(types.indexOf("paperQuote")).toBe(4);
    expect(editor.state.doc.child(3).textContent).toBe("Second paragraph.");
  });

  it("goes at the end without a saved cursor, several in the order they were queued", () => {
    const editor = makeEditor(notes());
    const { count } = insertQueuedQuotes(
      editor,
      [queued("a", "One."), queued("b", "Two."), queued("c", "Three.")],
      null,
    );
    expect(count).toBe(3);
    expect(quoteTexts(editor)).toEqual(["One.", "Two.", "Three."]);
    expect(topTypes(editor).slice(0, 4)).toEqual(["heading", "paragraph", "heading", "paragraph"]);
  });

  it("reports where a quote inserted at the selection went", () => {
    const editor = makeEditor(notes());
    editor.commands.setTextSelection(inside(editor, 3, 2));
    const pos = insertHighlightQuote(
      editor,
      { text: "Q.", page: 2, section: null, highlightId: "x" },
      { focus: false },
    );
    expect(pos).not.toBeNull();
    expect(editor.state.doc.nodeAt(pos!)?.type.name).toBe("paperQuote");
  });
});

describe("Quote from paper availability", () => {
  const data = (highlights: number, withPdf: boolean) =>
    ({
      highlights: Array.from({ length: highlights }, (_, i) => ({
        id: `h${i}`,
        page: 1,
        quote: "q",
        note: "",
        sectionLabel: null,
        rects: [],
        createdAt: "",
      })),
      pdf: withPdf ? pdf : null,
    }) as unknown as EditorData;

  it("is unavailable only with nothing to quote and no PDF to highlight", () => {
    expect(quotePickerUnavailable(data(0, false))).toMatch(/no PDF/);
    expect(quotePickerUnavailable(data(0, true))).toBeNull();
    expect(quotePickerUnavailable(data(2, false))).toBeNull();
    expect(quotePickerUnavailable(null)).toBeNull();
  });

  it("disables the block in the menus accordingly, leaving the others as they are", () => {
    const reason = (ctx: EditorData | null) => availableBlocks(ctx).find((b) => b.id === "paperQuote")?.disabledReason;
    expect(reason(data(0, false))).toMatch(/no PDF/);
    expect(reason(data(0, true))).toBeUndefined();
    expect(reason(data(1, false))).toBeUndefined();
    expect(availableBlocks(null)).toBe(BLOCKS);
    const others = (ctx: EditorData) => availableBlocks(ctx).filter((b) => b.id !== "paperQuote");
    expect(others(data(0, false))).toEqual(BLOCKS.filter((b) => b.id !== "paperQuote"));
  });
});

describe("quote helpers", () => {
  it("filters highlights by quote, note or section", () => {
    const list = [
      { quote: "PINK1 accumulates", note: "", sectionLabel: "Intro" },
      { quote: "Other", note: "about parkin", sectionLabel: null },
      { quote: "Third", note: "", sectionLabel: "Methods" },
    ];
    expect(filterHighlights(list, "  ")).toBe(list);
    expect(filterHighlights(list, "pink1")).toEqual([list[0]]);
    expect(filterHighlights(list, "PARKIN")).toEqual([list[1]]);
    expect(filterHighlights(list, "methods")).toEqual([list[2]]);
  });

  it("words the toast", () => {
    expect(insertedMessage(1)).toBe("Inserted 1 quote from the PDF");
    expect(insertedMessage(3)).toBe("Inserted 3 quotes from the PDF");
  });
});
