/**
 * Small helpers for building notes documents in code: template creation and seed data.
 * The editor (M2) produces the same JSON shape.
 */
import type {
  AutoSection,
  BlockNode,
  FigureNode,
  FigureWidth,
  FindingNode,
  FootnoteNode,
  HeadingNode,
  InlineNode,
  Mark,
  NotesDoc,
  PageChipNode,
  ParagraphNode,
  PaperQuoteNode,
  TableNode,
  TextNode,
} from "./schema";

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

type Inline = string | InlineNode;

function inline(parts: Inline[]): InlineNode[] {
  return parts.filter((p) => p !== "").map((p) => (typeof p === "string" ? text(p) : p));
}

export function text(value: string, ...marks: Mark["type"][]): TextNode {
  const node: TextNode = { type: "text", text: value };
  const simple = marks.filter((m) => m !== "link" && m !== "comment") as Exclude<Mark["type"], "link" | "comment">[];
  if (simple.length) node.marks = simple.map((type) => ({ type }) as Mark);
  return node;
}

export const b = (value: string) => text(value, "bold");
export const i = (value: string) => text(value, "italic");
export const code = (value: string) => text(value, "code");
export const link = (value: string, href: string): TextNode => ({
  type: "text",
  text: value,
  marks: [{ type: "link", attrs: { href } }],
});

export const pageChip = (page: number): PageChipNode => ({ type: "pageChip", attrs: { page } });

export const footnote = (value: string, page: number | null = null): FootnoteNode => ({
  type: "footnote",
  attrs: { id: newId("fn"), text: value, page },
});

export function h2(title: string, auto: AutoSection | null = null): HeadingNode {
  return { type: "heading", attrs: { level: 2, id: newId("sec"), auto }, content: title ? [text(title)] : [] };
}

export function h3(title: string): HeadingNode {
  return { type: "heading", attrs: { level: 3, id: newId("h"), auto: null }, content: [text(title)] };
}

export function p(...parts: Inline[]): ParagraphNode {
  return { type: "paragraph", content: inline(parts) };
}

export function ul(...items: Inline[][]): BlockNode {
  return { type: "bulletList", content: items.map((parts) => ({ type: "listItem", content: [p(...parts)] })) };
}

export function ol(...items: Inline[][]): BlockNode {
  return { type: "orderedList", content: items.map((parts) => ({ type: "listItem", content: [p(...parts)] })) };
}

export function tasks(...items: [boolean, ...Inline[]][]): BlockNode {
  return {
    type: "taskList",
    content: items.map(([checked, ...parts]) => ({ type: "taskItem", attrs: { checked }, content: [p(...parts)] })),
  };
}

export function blockquote(...parts: Inline[]): BlockNode {
  return { type: "blockquote", content: [p(...parts)] };
}

export function paperQuote(
  quote: string,
  page: number | null,
  section: string | null,
  highlightId: string | null = null,
): PaperQuoteNode {
  return { type: "paperQuote", attrs: { highlightId, page, section }, content: [text(quote)] };
}

export function table(header: string[], rows: string[][]): TableNode {
  return {
    type: "table",
    content: [
      { type: "tableRow", content: header.map((h) => ({ type: "tableHeader", content: [p(h)] })) },
      ...rows.map((row) => ({
        type: "tableRow" as const,
        content: row.map((cell) => ({ type: "tableCell" as const, content: [p(cell)] })),
      })),
    ],
  };
}

export function figure(
  figureId: string | null,
  caption: string,
  page: number | null = null,
  width: FigureWidth = "full",
): FigureNode {
  return { type: "figure", attrs: { id: newId("fig"), figureId, caption, page, width } };
}

export function finding(label: string, title: string, summary: Inline[], figureIds: string[] = []): FindingNode {
  return { type: "finding", attrs: { id: newId("fnd"), label, title, figureIds }, content: inline(summary) };
}

export const hr = (): BlockNode => ({ type: "horizontalRule" });

export function doc(...content: BlockNode[]): NotesDoc {
  return { type: "doc", content };
}

/** Section titles generated from structured header fields rather than written by hand. */
const AUTO_SECTIONS: Record<string, AutoSection> = {
  "paper details": "paper_details",
  tags: "tags",
};

export function autoSectionFor(title: string): AutoSection | null {
  return AUTO_SECTIONS[title.trim().toLowerCase()] ?? null;
}

/** A new notes document with one empty section per template entry. */
export function templateDoc(titles: string[]): NotesDoc {
  return doc(...titles.map((title) => h2(title, autoSectionFor(title))));
}

export function blankDoc(): NotesDoc {
  return doc({ type: "paragraph", content: [] });
}
