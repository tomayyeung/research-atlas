import {
  isSectionHeading,
  type BlockNode,
  type FootnoteNode,
  type InlineNode,
  type NotesDoc,
  type SectionSummary,
} from "./schema";

/**
 * Values derived from a notes document on every save (brief §6.6 "Saving"): plain text for
 * search, word count, filled/empty sections, footnotes and findings. Pure function; shared by the
 * seed script now and the editor's save path in M2.
 */
export type DerivedNotes = {
  plainText: string;
  wordCount: number;
  sections: SectionSummary[];
  footnotes: FootnoteNode["attrs"][];
  findings: DerivedFinding[];
};

export type DerivedFinding = {
  nodeId: string;
  label: string;
  title: string;
  summary: string;
  position: number;
  figureIds: string[];
};

export function inlineText(content: InlineNode[] | undefined): string {
  if (!content) return "";
  return content
    .map((node) => {
      switch (node.type) {
        case "text":
          return node.text;
        case "hardBreak":
          return "\n";
        case "pageChip":
          return `p. ${node.attrs.page}`;
        case "footnote":
          return ""; // footnote text is collected separately
      }
    })
    .join("");
}

/** Plain text of a block and its children (headings included). */
export function blockText(node: BlockNode): string {
  switch (node.type) {
    case "heading":
    case "paragraph":
      return inlineText(node.content);
    case "paperQuote":
      return inlineText(node.content);
    case "finding": {
      const summary = inlineText(node.content);
      return [`${node.attrs.label}`, node.attrs.title, summary].filter(Boolean).join(" ");
    }
    case "codeBlock":
      return (node.content ?? []).map((t) => t.text).join("");
    case "figure":
      return node.attrs.caption;
    case "horizontalRule":
      return "";
    case "bulletList":
    case "orderedList":
    case "taskList":
      return listItemsText(node.content);
    case "blockquote":
      return node.content.map(blockText).join("\n");
    case "table":
      return node.content
        .map((row) => row.content.map((cell) => cell.content.map(blockText).join(" ")).join(" | "))
        .join("\n");
  }
}

function listItemsText(items: { content: BlockNode[] }[]): string {
  return items.map((item) => item.content.map(blockText).join("\n")).join("\n");
}

/** Whether a block counts towards its section being "filled". */
export function hasContent(node: BlockNode): boolean {
  if (node.type === "figure") return Boolean(node.attrs.figureId) || node.attrs.caption.trim() !== "";
  if (node.type === "horizontalRule") return false;
  return blockText(node).trim() !== "";
}

function collectFootnotes(nodes: BlockNode[], out: FootnoteNode["attrs"][]) {
  const visitInline = (content: InlineNode[] | undefined) => {
    for (const n of content ?? []) if (n.type === "footnote") out.push(n.attrs);
  };
  for (const node of nodes) {
    switch (node.type) {
      case "heading":
      case "paragraph":
      case "paperQuote":
      case "finding":
        visitInline(node.content);
        break;
      case "bulletList":
      case "orderedList":
      case "taskList":
        for (const item of node.content) collectFootnotes(item.content, out);
        break;
      case "blockquote":
        collectFootnotes(node.content, out);
        break;
      case "table":
        for (const row of node.content) for (const cell of row.content) collectFootnotes(cell.content, out);
        break;
      default:
        break;
    }
  }
}

/** Blocks nested directly inside a block (list items, quote content, table cells). */
export function childBlocks(node: BlockNode): BlockNode[] {
  switch (node.type) {
    case "bulletList":
    case "orderedList":
    case "taskList":
      return node.content.flatMap((item) => item.content);
    case "blockquote":
      return node.content;
    case "table":
      return node.content.flatMap((row) => row.content.flatMap((cell) => cell.content));
    default:
      return [];
  }
}

/** Visit every block in document order (a block, then the blocks inside it). */
export function eachBlock(blocks: BlockNode[], visit: (node: BlockNode) => void) {
  for (const node of blocks) {
    visit(node);
    eachBlock(childBlocks(node), visit);
  }
}

export function countWords(text: string): number {
  const matches = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-./]*/gu);
  return matches ? matches.length : 0;
}

export function deriveNotes(doc: NotesDoc): DerivedNotes {
  const sections: SectionSummary[] = [];
  const findings: DerivedFinding[] = [];
  const textParts: string[] = [];

  let current: SectionSummary | null = null;

  for (const node of doc.content) {
    if (isSectionHeading(node)) {
      current = {
        id: node.attrs.id,
        title: inlineText(node.content).trim() || "Untitled section",
        auto: node.attrs.auto ?? null,
        // Auto sections are generated from structured fields in the header, so they count as filled.
        filled: Boolean(node.attrs.auto),
      };
      sections.push(current);
      if (!node.attrs.auto) textParts.push(current.title);
      continue;
    }

    const text = blockText(node);
    if (text.trim()) textParts.push(text);
    if (current && !current.filled && hasContent(node)) current.filled = true;
  }

  // Findings at any depth (a finding can end up inside a quote, list or table cell), in document
  // order — the same order the editor numbers them F1…Fn.
  eachBlock(doc.content, (node) => {
    if (node.type !== "finding") return;
    findings.push({
      nodeId: node.attrs.id,
      label: node.attrs.label,
      title: node.attrs.title,
      summary: inlineText(node.content).trim(),
      position: findings.length,
      figureIds: node.attrs.figureIds ?? [],
    });
  });

  const footnotes: FootnoteNode["attrs"][] = [];
  collectFootnotes(doc.content, footnotes);
  for (const fn of footnotes) if (fn.text.trim()) textParts.push(fn.text);

  const plainText = textParts.join("\n").trim();

  return {
    plainText,
    wordCount: countWords(plainText),
    sections,
    footnotes,
    findings,
  };
}
