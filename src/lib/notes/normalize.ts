/**
 * Canonical form of a notes document. Two documents that render and behave identically in the
 * editor normalize to deep-equal JSON, which is what the Markdown round trip is tested against:
 *
 * - every attribute the schema defines is present (missing optional ones become `null` / defaults)
 *   and attributes the schema doesn't know (Tiptap's `colwidth`, link `target`, …) are dropped;
 * - text: CR/CRLF become LF, a line feed inside text becomes a `hardBreak` node, NUL becomes U+FFFD,
 *   empty text nodes are removed, adjacent text nodes with the same marks are merged;
 * - marks: known types only, at most one link, comments de-duplicated by id, sorted canonically;
 *   non-text inline nodes carry no marks;
 * - empty `content` arrays are omitted; containers that must hold a block get an empty paragraph;
 *   list items start with a paragraph (Tiptap's `paragraph block*`); empty lists/tables are dropped,
 *   as are empty strings in a finding's `figureIds`;
 * - older documents' "Paper details" / "Tags" headings are converted (see ./legacy);
 * - empty paragraphs at the very end of the document are dropped (the editor's trailing-node
 *   behaviour adds one back, so they carry no information);
 * - finding labels are F1…Fn in document order (findings nested in quotes, lists and cells
 *   included), exactly as the editor numbers them;
 * - numbers are clamped to the limits the save validator enforces (../limits): list start,
 *   colspan / rowspan.
 */
import type {
  BlockNode,
  FigureWidth,
  InlineNode,
  ListItemNode,
  Mark,
  NotesDoc,
  ParagraphNode,
  TableCellNode,
  TableRowNode,
  TaskItemNode,
  TextNode,
} from "./schema";
import { dropAutoSections } from "./legacy";
import { clampInt, MAX_LIST_START, MAX_SPAN, MIN_LIST_START, MIN_SPAN } from "./limits";

const MARK_ORDER: Mark["type"][] = ["link", "comment", "bold", "italic", "underline", "strike", "highlight", "code"];
const FIGURE_WIDTHS: FigureWidth[] = ["full", "wide", "half"];

export function cleanText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/\0/g, "�");
}

export function normalizeDoc(doc: NotesDoc): NotesDoc {
  const content = normalizeBlocks(dropAutoSections(doc).content);
  while (content.length && isEmptyParagraph(content[content.length - 1]!)) content.pop();
  relabelFindings(content, { next: 1 });
  return { type: "doc", content };
}

/** Finding labels F1…Fn in document order (a block, then the blocks inside it), like the editor's. */
function relabelFindings(blocks: BlockNode[], counter: { next: number }) {
  for (const node of blocks) {
    switch (node.type) {
      case "finding":
        node.attrs.label = `F${counter.next++}`;
        break;
      case "bulletList":
      case "orderedList":
      case "taskList":
        for (const item of node.content) relabelFindings(item.content, counter);
        break;
      case "blockquote":
        relabelFindings(node.content, counter);
        break;
      case "table":
        for (const row of node.content) for (const cell of row.content) relabelFindings(cell.content, counter);
        break;
    }
  }
}

export function isEmptyParagraph(node: BlockNode): boolean {
  return node.type === "paragraph" && !node.content?.length;
}

function normalizeMarks(marks: Mark[] | undefined): Mark[] {
  const out: Mark[] = [];
  for (const mark of marks ?? []) {
    switch (mark.type) {
      case "link":
        if (!out.some((m) => m.type === "link"))
          out.push({ type: "link", attrs: { href: String(mark.attrs?.href ?? "") } });
        break;
      case "comment": {
        const id = String(mark.attrs?.id ?? "");
        if (!out.some((m) => m.type === "comment" && m.attrs.id === id)) out.push({ type: "comment", attrs: { id } });
        break;
      }
      case "bold":
      case "italic":
      case "underline":
      case "strike":
      case "highlight":
      case "code":
        if (!out.some((m) => m.type === mark.type)) out.push({ type: mark.type });
        break;
    }
  }
  return out.sort(compareMarks);
}

function compareMarks(a: Mark, b: Mark): number {
  const byType = MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type);
  if (byType !== 0) return byType;
  if (a.type === "comment" && b.type === "comment")
    return a.attrs.id < b.attrs.id ? -1 : a.attrs.id > b.attrs.id ? 1 : 0;
  return 0;
}

export function sameMarks(a: Mark[] | undefined, b: Mark[] | undefined): boolean {
  const x = a ?? [];
  const y = b ?? [];
  return x.length === y.length && x.every((m, i) => markKey(m) === markKey(y[i]!));
}

export function markKey(mark: Mark): string {
  if (mark.type === "link") return `link:${mark.attrs.href}`;
  if (mark.type === "comment") return `comment:${mark.attrs.id}`;
  return mark.type;
}

function pushText(out: InlineNode[], text: string, marks: Mark[]) {
  const last = out[out.length - 1];
  if (last?.type === "text" && sameMarks(last.marks, marks)) {
    last.text += text;
    return;
  }
  const node: TextNode = { type: "text", text };
  if (marks.length) node.marks = marks;
  out.push(node);
}

export function normalizeInline(content: InlineNode[] | undefined): InlineNode[] {
  const out: InlineNode[] = [];
  for (const node of content ?? []) {
    switch (node.type) {
      case "text": {
        const marks = normalizeMarks(node.marks);
        cleanText(String(node.text ?? ""))
          .split("\n")
          .forEach((part, i) => {
            if (i > 0) out.push({ type: "hardBreak" });
            if (part) pushText(out, part, marks.map((m) => ({ ...m })) as Mark[]);
          });
        break;
      }
      case "hardBreak":
        out.push({ type: "hardBreak" });
        break;
      case "pageChip":
        out.push({ type: "pageChip", attrs: { page: node.attrs.page } });
        break;
      case "footnote":
        out.push({
          type: "footnote",
          attrs: { id: node.attrs.id, text: cleanText(node.attrs.text ?? ""), page: node.attrs.page ?? null },
        });
        break;
    }
  }
  return out;
}

function withContent<T extends object>(node: T, content: InlineNode[]): T & { content?: InlineNode[] } {
  return content.length ? { ...node, content } : node;
}

function paragraph(content: InlineNode[] = []): ParagraphNode {
  return withContent({ type: "paragraph" as const }, content);
}

function blocksOrParagraph(blocks: BlockNode[] | undefined): BlockNode[] {
  const out = normalizeBlocks(blocks ?? []);
  return out.length ? out : [paragraph()];
}

function itemBlocks(blocks: BlockNode[] | undefined): BlockNode[] {
  const out = normalizeBlocks(blocks ?? []);
  if (out[0]?.type !== "paragraph") out.unshift(paragraph());
  return out;
}

function span(value: unknown): number {
  return clampInt(value, MIN_SPAN, MAX_SPAN, 1);
}

function listStart(value: unknown): number {
  return clampInt(value, MIN_LIST_START, MAX_LIST_START, 1);
}

function normalizeCell(cell: TableCellNode): TableCellNode {
  return {
    type: cell.type === "tableHeader" ? "tableHeader" : "tableCell",
    attrs: { colspan: span(cell.attrs?.colspan), rowspan: span(cell.attrs?.rowspan) },
    content: blocksOrParagraph(cell.content),
  };
}

function normalizeBlock(node: BlockNode): BlockNode | null {
  switch (node.type) {
    case "heading":
      return withContent(
        {
          type: "heading" as const,
          attrs: {
            level: node.attrs.level === 3 ? (3 as const) : (2 as const),
            id: node.attrs.id,
          },
        },
        normalizeInline(node.content),
      );
    case "paragraph":
      return paragraph(normalizeInline(node.content));
    case "bulletList": {
      const content: ListItemNode[] = node.content.map((item) => ({
        type: "listItem",
        content: itemBlocks(item.content),
      }));
      return content.length ? { type: "bulletList", content } : null;
    }
    case "orderedList": {
      const content: ListItemNode[] = node.content.map((item) => ({
        type: "listItem",
        content: itemBlocks(item.content),
      }));
      return content.length ? { type: "orderedList", attrs: { start: listStart(node.attrs?.start) }, content } : null;
    }
    case "taskList": {
      const content: TaskItemNode[] = node.content.map((item) => ({
        type: "taskItem",
        attrs: { checked: Boolean(item.attrs?.checked) },
        content: itemBlocks(item.content),
      }));
      return content.length ? { type: "taskList", content } : null;
    }
    case "blockquote":
      return { type: "blockquote", content: blocksOrParagraph(node.content) };
    case "paperQuote":
      return withContent(
        {
          type: "paperQuote" as const,
          attrs: {
            highlightId: node.attrs.highlightId ?? null,
            page: node.attrs.page ?? null,
            section: node.attrs.section == null ? null : cleanText(node.attrs.section),
          },
        },
        normalizeInline(node.content),
      );
    case "codeBlock": {
      const text = cleanText((node.content ?? []).map((t) => t.text ?? "").join(""));
      const language = node.attrs?.language?.trim().replace(/\s+/g, " ") || null;
      return { type: "codeBlock", attrs: { language }, ...(text ? { content: [{ type: "text", text }] } : {}) };
    }
    case "horizontalRule":
      return { type: "horizontalRule" };
    case "table": {
      const content: TableRowNode[] = node.content
        .map((row) => ({ type: "tableRow" as const, content: row.content.map(normalizeCell) }))
        .filter((row) => row.content.length > 0);
      return content.length ? { type: "table", content } : null;
    }
    case "figure":
      return {
        type: "figure",
        attrs: {
          id: node.attrs.id,
          figureId: node.attrs.figureId ?? null,
          caption: cleanText(node.attrs.caption ?? ""),
          page: node.attrs.page ?? null,
          width: FIGURE_WIDTHS.includes(node.attrs.width) ? node.attrs.width : "full",
        },
      };
    case "finding":
      return withContent(
        {
          type: "finding" as const,
          attrs: {
            id: node.attrs.id,
            label: cleanText(node.attrs.label ?? ""),
            title: cleanText(node.attrs.title ?? ""),
            figureIds: (node.attrs.figureIds ?? []).filter((id): id is string => typeof id === "string" && id !== ""),
          },
        },
        normalizeInline(node.content),
      );
    default:
      return null;
  }
}

export function normalizeBlocks(blocks: BlockNode[] | undefined): BlockNode[] {
  const out: BlockNode[] = [];
  for (const block of blocks ?? []) {
    const normalized = normalizeBlock(block);
    if (normalized) out.push(normalized);
  }
  return out;
}
