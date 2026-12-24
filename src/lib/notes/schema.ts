/**
 * Notes document model: Tiptap/ProseMirror JSON (brief §3, §6.6).
 *
 * Standard node and mark names match Tiptap's StarterKit, Table, TaskList, Highlight, Link and
 * Underline extensions, so the M2 editor can load these documents directly. Custom nodes:
 *
 * - `paperQuote`: a saved highlight quoted in the notes (text + page + source section).
 * - `pageChip`:   inline "p. 4" reference into the PDF.
 * - `figure`:     an image from the paper's Figures, with caption and page.
 * - `footnote`:   inline footnote; numbered automatically and listed at the end.
 * - `finding`:    a "Key findings" entry (F1…Fn), extracted to the findings table on save.
 *
 * Sections are level-2 headings. A section runs until the next level-2 heading. Headings carry a
 * stable `id` (used for the outline, scroll-spy and reordering). Older documents may also have
 * `auto` headings ("Paper details", "Tags"); reading a stored document converts them (./legacy).
 */

import { dropAutoSections } from "./legacy";

export type Mark =
  | { type: "bold" }
  | { type: "italic" }
  | { type: "underline" }
  | { type: "strike" }
  | { type: "code" }
  | { type: "highlight" }
  | { type: "link"; attrs: { href: string } }
  | { type: "comment"; attrs: { id: string } };

export type TextNode = { type: "text"; text: string; marks?: Mark[] };
export type HardBreakNode = { type: "hardBreak" };
export type PageChipNode = { type: "pageChip"; attrs: { page: number } };
export type FootnoteNode = {
  type: "footnote";
  attrs: { id: string; text: string; page?: number | null };
};

export type InlineNode = TextNode | HardBreakNode | PageChipNode | FootnoteNode;

export type HeadingNode = {
  type: "heading";
  attrs: { level: 2 | 3; id: string };
  content?: InlineNode[];
};
export type ParagraphNode = { type: "paragraph"; content?: InlineNode[] };
export type ListItemNode = { type: "listItem"; content: BlockNode[] };
export type BulletListNode = { type: "bulletList"; content: ListItemNode[] };
export type OrderedListNode = { type: "orderedList"; attrs?: { start?: number }; content: ListItemNode[] };
export type TaskItemNode = { type: "taskItem"; attrs: { checked: boolean }; content: BlockNode[] };
export type TaskListNode = { type: "taskList"; content: TaskItemNode[] };
export type BlockquoteNode = { type: "blockquote"; content: BlockNode[] };
export type PaperQuoteNode = {
  type: "paperQuote";
  attrs: { highlightId?: string | null; page: number | null; section: string | null };
  content?: InlineNode[];
};
export type CodeBlockNode = { type: "codeBlock"; attrs?: { language?: string | null }; content?: TextNode[] };
export type HorizontalRuleNode = { type: "horizontalRule" };
export type TableCellNode = {
  type: "tableCell" | "tableHeader";
  attrs?: { colspan?: number; rowspan?: number };
  content: BlockNode[];
};
export type TableRowNode = { type: "tableRow"; content: TableCellNode[] };
export type TableNode = { type: "table"; content: TableRowNode[] };
export type FigureWidth = "full" | "wide" | "half";
export type FigureNode = {
  type: "figure";
  attrs: { id: string; figureId: string | null; caption: string; page: number | null; width: FigureWidth };
};
export type FindingNode = {
  type: "finding";
  attrs: { id: string; label: string; title: string; figureIds: string[] };
  content?: InlineNode[];
};

export type BlockNode =
  | HeadingNode
  | ParagraphNode
  | BulletListNode
  | OrderedListNode
  | TaskListNode
  | BlockquoteNode
  | PaperQuoteNode
  | CodeBlockNode
  | HorizontalRuleNode
  | TableNode
  | FigureNode
  | FindingNode;

export type NotesDoc = { type: "doc"; content: BlockNode[] };

export type SectionSummary = {
  id: string;
  title: string;
  filled: boolean;
};

export const EMPTY_DOC: NotesDoc = { type: "doc", content: [] };

/**
 * Narrow unknown JSON (from the database) to a NotesDoc, falling back to an empty document. Older
 * documents' "Paper details" / "Tags" headings are converted (see dropAutoSections).
 */
export function asNotesDoc(value: unknown): NotesDoc {
  if (
    value &&
    typeof value === "object" &&
    (value as { type?: unknown }).type === "doc" &&
    Array.isArray((value as { content?: unknown }).content)
  ) {
    return dropAutoSections(value as NotesDoc);
  }
  return EMPTY_DOC;
}

export function isSectionHeading(node: BlockNode): node is HeadingNode {
  return node.type === "heading" && node.attrs.level === 2;
}
