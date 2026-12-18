import type { AnyExtension } from "@tiptap/core";
import { Highlight } from "@tiptap/extension-highlight";
import { Placeholder } from "@tiptap/extensions";
import { StarterKit } from "@tiptap/starter-kit";
import { BlockKeys } from "./blockKeys";
import { Figure } from "./figure";
import { Finding } from "./finding";
import { Footnote } from "./footnote";
import { NotesHeading } from "./heading";
import { NotesIntegrity } from "./integrity";
import { NotesLink } from "./link";
import { CommentMark, NotesCode, NotesShortcuts } from "./marks";
import { NodeViewKeys } from "./nodeViewKeys";
import { PageChip } from "./pageChip";
import { PaperQuote } from "./paperQuote";
import { NotesOrderedList, NotesTables, NotesTaskItem, NotesTaskList } from "./structure";

export const DEFAULT_PLACEHOLDER = "Type / to add a block, or keep writing…";

/**
 * Every extension of the notes editor. The resulting schema matches `src/lib/notes/schema.ts`
 * exactly, so stored documents load as-is and `editor.getJSON()` round-trips them.
 */
export function notesExtensions(options: { placeholder?: string } = {}): AnyExtension[] {
  const placeholder = options.placeholder ?? DEFAULT_PLACEHOLDER;
  return [
    StarterKit.configure({
      heading: false,
      link: false,
      code: false,
      orderedList: false,
      dropcursor: { color: "var(--selection-border)", width: 2 },
    }),
    NotesHeading,
    NotesLink,
    NotesCode,
    NotesOrderedList,
    NotesTaskList,
    NotesTaskItem,
    ...NotesTables,
    Highlight,
    CommentMark,
    PageChip,
    Footnote,
    PaperQuote,
    Figure,
    Finding,
    NotesShortcuts,
    BlockKeys,
    NodeViewKeys,
    NotesIntegrity,
    Placeholder.configure({
      placeholder: ({ node }) => {
        if (node.type.name === "paragraph") return placeholder;
        if (node.type.name === "heading") return node.attrs.level === 2 ? "Section title" : "Heading";
        return "";
      },
    }),
  ];
}

export { isAllowedHref } from "./link";
export { MOVE_BLOCK_SHORTCUTS, TABLE_SHORTCUTS } from "./blockKeys";
export { footnoteNumber, getFootnotes, type EditorFootnote } from "./footnote";
export { INTEGRITY_META } from "./integrity";
export type { FigureAttrs } from "./figure";
export type { FindingAttrs } from "./finding";
export type { PaperQuoteInput } from "./paperQuote";
