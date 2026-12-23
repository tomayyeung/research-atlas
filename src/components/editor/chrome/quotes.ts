import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Selection, TextSelection, type EditorState } from "@tiptap/pm/state";
import type { PendingQuote, SavedCursor } from "@/lib/pending-insert";
import type { EditorData, EditorHighlight } from "../EditorDataContext";
import type { PaperQuoteInput } from "../extensions/paperQuote";

/*
 * Inserting saved highlights as quotes from the paper: from the panel, the "Quote from paper"
 * picker, and quotes queued by the PDF viewer's "Insert into notes" (inserted at the cursor the
 * editor last had, see `saveCursor` in lib/pending-insert).
 */

export function highlightQuote(highlight: EditorHighlight): PaperQuoteInput {
  return { text: highlight.quote, page: highlight.page, section: highlight.sectionLabel, highlightId: highlight.id };
}

export function pendingQuote(quote: PendingQuote): PaperQuoteInput {
  return { text: quote.quote, page: quote.page, section: quote.sectionLabel, highlightId: quote.highlightId };
}

/** Position of the quote from the paper right before the caret's block (where an insert leaves the caret), or null. */
export function quoteBeforeCaret(state: EditorState): number | null {
  const { $from } = state.selection;
  if ($from.depth < 1) return null;
  const end = $from.before();
  const before = state.doc.resolve(end).nodeBefore;
  return before?.type.name === "paperQuote" ? end - before.nodeSize : null;
}

/**
 * Insert a quote from the paper at the selection. From the middle of a paragraph it goes after
 * the paragraph rather than splitting it; the caret ends up below the quote. Returns the quote's
 * position, or null if it couldn't be inserted there.
 */
export function insertHighlightQuote(editor: Editor, quote: PaperQuoteInput, { focus = true } = {}): number | null {
  const chain = focus ? editor.chain().focus() : editor.chain();
  const inserted = chain
    .command(({ tr }) => {
      const { $to } = tr.selection;
      if ($to.parent.isTextblock && $to.parent.content.size > 0) {
        tr.setSelection(TextSelection.create(tr.doc, $to.end()));
      }
      return true;
    })
    .insertPaperQuote(quote)
    .run();
  return inserted ? quoteBeforeCaret(editor.state) : null;
}

/**
 * Size of a document for matching a saved cursor to it: its content size without empty paragraphs
 * at the very end. Saved notes drop those (normalizeDoc) and the editor adds one back after its
 * first change, so the same notes measure the same before and after a save.
 */
export function comparableSize(doc: PMNode): number {
  let size = doc.content.size;
  for (let i = doc.childCount - 1; i >= 0; i--) {
    const child = doc.child(i);
    if (child.type.name !== "paragraph" || child.content.size > 0) break;
    size -= child.nodeSize;
  }
  return size;
}

/** The cursor to remember for this editor state. */
export function cursorOf(state: EditorState): SavedCursor {
  return { pos: state.selection.to, docSize: comparableSize(state.doc) };
}

/**
 * Where queued quotes go: the saved cursor, if it was saved for a document of this size (the same
 * notes) and lies within it; otherwise null, meaning the end of the document.
 */
export function insertionPoint(saved: SavedCursor | null, docSize: number): number | null {
  if (!saved || saved.docSize !== docSize) return null;
  return saved.pos >= 0 && saved.pos <= docSize ? saved.pos : null;
}

/** Put the selection where queued inserts go: the saved cursor (see `insertionPoint`) or the end. */
export function placeAtSavedCursor(editor: Editor, saved: SavedCursor | null) {
  const { doc } = editor.state;
  const point = insertionPoint(saved, comparableSize(doc));
  const selection = point === null ? Selection.atEnd(doc) : Selection.near(doc.resolve(point));
  editor.view.dispatch(editor.state.tr.setSelection(selection));
}

/**
 * Insert quotes queued in the PDF viewer, in order, at the saved cursor (or at the end of the
 * document). Returns the position of the first quote inserted and how many were.
 */
export function insertQueuedQuotes(
  editor: Editor,
  quotes: PendingQuote[],
  saved: SavedCursor | null,
): { first: number | null; count: number } {
  placeAtSavedCursor(editor, saved);
  let first: number | null = null;
  let count = 0;
  for (const quote of quotes) {
    const pos = insertHighlightQuote(editor, pendingQuote(quote), { focus: false });
    if (pos === null) continue;
    first ??= pos;
    count += 1;
  }
  return { first, count };
}

export function insertedMessage(count: number): string {
  return count === 1 ? "Inserted 1 quote from the PDF" : `Inserted ${count} quotes from the PDF`;
}

/** Why "Quote from paper" can't be used for this paper (nothing to quote, nothing to highlight), or null. */
export function quotePickerUnavailable(data: Pick<EditorData, "highlights" | "pdf"> | null): string | null {
  if (!data || data.highlights.length > 0 || data.pdf) return null;
  return "No saved highlights to quote, and this paper has no PDF to highlight yet. Attach a PDF on the entry page.";
}

/** Highlights matching a filter (quote, note or section), keeping their order. */
export function filterHighlights<T extends Pick<EditorHighlight, "quote" | "note" | "sectionLabel">>(
  highlights: T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return highlights;
  return highlights.filter((h) =>
    [h.quote, h.note, h.sectionLabel ?? ""].some((text) => text.toLowerCase().includes(q)),
  );
}
