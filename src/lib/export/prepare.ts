import { normalizeDoc } from "@/lib/notes/normalize";
import type { BlockNode, InlineNode, NotesDoc } from "@/lib/notes/schema";

/**
 * The document as exported, in canonical form (normalizeDoc), with comment marks removed
 * (comments are the owner's private notes and are never exported). The paper's details and tags
 * go in the export's header (Markdown front matter, the PDF's title block), not in the notes.
 */
export function exportDoc(doc: NotesDoc): NotesDoc {
  return { type: "doc", content: stripComments(normalizeDoc(doc).content) };
}

function stripInline(content: InlineNode[]): InlineNode[] {
  return content.map((node) => {
    if (node.type !== "text" || !node.marks?.some((m) => m.type === "comment")) return node;
    const marks = node.marks.filter((m) => m.type !== "comment");
    return marks.length ? { type: "text", text: node.text, marks } : { type: "text", text: node.text };
  });
}

function stripComments(blocks: BlockNode[]): BlockNode[] {
  return blocks.map((node): BlockNode => {
    switch (node.type) {
      case "heading":
      case "paragraph":
      case "paperQuote":
      case "finding":
        return node.content ? ({ ...node, content: stripInline(node.content) } as BlockNode) : node;
      case "bulletList":
      case "orderedList":
        return { ...node, content: node.content.map((item) => ({ ...item, content: stripComments(item.content) })) };
      case "taskList":
        return { ...node, content: node.content.map((item) => ({ ...item, content: stripComments(item.content) })) };
      case "blockquote":
        return { ...node, content: stripComments(node.content) };
      case "table":
        return {
          ...node,
          content: node.content.map((r) => ({
            ...r,
            content: r.content.map((cell) => ({ ...cell, content: stripComments(cell.content) })),
          })),
        };
      case "codeBlock":
      case "horizontalRule":
      case "figure":
        return node;
    }
  });
}
