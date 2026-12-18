/**
 * mdast (from ./parser) → NotesDoc. Anything the notes model can't represent is kept as text and
 * reported in `warnings`; nothing here throws on odd input.
 */
import type {
  Definition,
  FootnoteDefinition,
  List,
  ListItem,
  Nodes,
  Paragraph,
  PhrasingContent,
  RootContent,
  Table,
} from "mdast";
import type { ContainerDirective, LeafDirective, TextDirective } from "mdast-util-directive";
import { cleanText } from "../normalize";
import type {
  BlockNode,
  FigureWidth,
  FootnoteNode,
  InlineNode,
  ListItemNode,
  Mark,
  ParagraphNode,
  TableCellNode,
  TableRowNode,
  TaskItemNode,
} from "../schema";
import {
  clampText,
  MAX_CODE_LANGUAGE,
  MAX_FINDING_LABEL,
  MAX_LIST_START,
  MAX_PAGE,
  MAX_SPAN,
  MIN_PAGE,
} from "../limits";
import { isSafeHref, isSafeId } from "../validate";
import { parseIdList } from "./attributes";
import { CONTAINER_DIRECTIVES, LEAF_DIRECTIVES, TEXT_DIRECTIVES } from "./dialect";
import type {} from "./syntax/double-marker";

type FootnoteContent = { text: string; page: number | null };

/** Limits of the stored notes (../limits, enforced by ../validate) on values that are short by nature. */
const LIMITS = { language: MAX_CODE_LANGUAGE, label: MAX_FINDING_LABEL, listStart: MAX_LIST_START, span: MAX_SPAN };

/** Opening fence of a fenced code block / container directive, and a closing fence line. */
const CODE_FENCE_OPEN = /^[ \t>]*(`{3,}|~{3,})/;
const CODE_FENCE_CLOSE = /^[ \t>]*(`{3,}|~{3,})[ \t]*$/;
const DIRECTIVE_OPEN = /^[ \t>]*(:{3,})/;
const DIRECTIVE_CLOSE = /^[ \t>]*(:{3,})[ \t]*$/;

export class Converter {
  readonly warnings: string[] = [];
  private readonly definitions = new Map<string, Definition>();
  private readonly footnoteDefinitions = new Map<string, FootnoteDefinition>();
  private readonly footnoteContent = new Map<string, FootnoteContent>();
  /** Every definition in document order, including repeated identifiers. */
  private readonly allDefinitions: (Definition | FootnoteDefinition)[] = [];
  private readonly used = new Set<Nodes>();
  /** References seen per footnote identifier. */
  private readonly footnoteUses = new Map<string, number>();
  private findingCount = 0;
  /** Set when a fenced block runs to the end of the text unclosed (see MarkdownParseResult.incomplete). */
  incomplete: string | undefined;

  constructor(private readonly source: string) {}

  warn(message: string) {
    if (!this.warnings.includes(message)) this.warnings.push(message);
  }

  private slice(node: Nodes): string {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    return start === undefined || end === undefined ? "" : this.source.slice(start, end);
  }

  convertRoot(children: RootContent[]): BlockNode[] {
    this.collectDefinitions(children);
    const content = this.blocks(children);
    // Definitions nobody refers to (or repeats of one) would vanish; keep what was written as text.
    for (const node of this.allDefinitions) {
      if (this.used.has(node)) continue;
      const name =
        node.type === "definition" ? `[${node.label ?? node.identifier}]` : `[^${node.label ?? node.identifier}]`;
      const first =
        node.type === "definition"
          ? this.definitions.get(node.identifier)
          : this.footnoteDefinitions.get(node.identifier);
      const what = node.type === "definition" ? "link definition" : "footnote";
      this.warn(
        first !== node
          ? `The ${what} ${name} is defined more than once; the repeat was kept as text.`
          : `The ${what} ${name} isn't used; it was kept as text.`,
      );
      content.push(textParagraph(this.slice(node)));
    }
    return content;
  }

  private collectDefinitions(nodes: RootContent[]) {
    for (const node of nodes) {
      if (node.type === "definition") {
        this.allDefinitions.push(node);
        if (!this.definitions.has(node.identifier)) this.definitions.set(node.identifier, node);
      }
      if (node.type === "footnoteDefinition") {
        this.allDefinitions.push(node);
        if (!this.footnoteDefinitions.has(node.identifier)) this.footnoteDefinitions.set(node.identifier, node);
      }
      if ("children" in node) this.collectDefinitions(node.children as RootContent[]);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Blocks

  blocks(nodes: RootContent[]): BlockNode[] {
    const out: BlockNode[] = [];
    for (const node of nodes) out.push(...this.block(node));
    return out;
  }

  private block(node: RootContent): BlockNode[] {
    switch (node.type) {
      case "paragraph":
        return [paragraph(this.inline(node.children))];
      case "heading": {
        const level = node.depth <= 2 ? 2 : 3;
        if (node.depth !== level)
          this.warn(
            `Only ## and ### headings exist in notes; a level-${node.depth} heading became ${"#".repeat(level)}.`,
          );
        return [withInline({ type: "heading", attrs: { level, id: "", auto: null } }, this.inline(node.children))];
      }
      case "thematicBreak":
        return [{ type: "horizontalRule" }];
      case "blockquote":
        return [{ type: "blockquote", content: this.blocks(node.children) }];
      case "list":
        return this.list(node);
      case "code": {
        this.checkClosed(node, CODE_FENCE_OPEN, CODE_FENCE_CLOSE, (fence) => `A ${fence} code block`);
        const language =
          this.limit([node.lang, node.meta].filter(Boolean).join(" "), LIMITS.language, "A code block language") ||
          null;
        return [
          { type: "codeBlock", attrs: { language }, content: node.value ? [{ type: "text", text: node.value }] : [] },
        ];
      }
      case "table":
        return [this.gfmTable(node)];
      case "definition":
      case "footnoteDefinition":
        return [];
      case "leafDirective":
        return this.leafDirective(node);
      case "containerDirective":
        return this.containerDirective(node);
      case "html":
        return [textParagraph(node.value)];
      default:
        this.warn(`Unsupported Markdown (${node.type}) was kept as text.`);
        return [textParagraph(this.slice(node))];
    }
  }

  private list(node: List): BlockNode[] {
    if (node.ordered) {
      let start = node.start ?? 1;
      if (start > LIMITS.listStart) {
        this.warn(`Numbered lists can start at ${LIMITS.listStart} at most; this one was renumbered.`);
        start = LIMITS.listStart;
      }
      return [{ type: "orderedList", attrs: { start }, content: node.children.map((item) => this.listItem(item)) }];
    }
    // A Markdown list may mix task items and plain items; the notes model can't, so split runs.
    const out: BlockNode[] = [];
    for (const item of node.children) {
      const checked = this.taskState(item);
      const last = out[out.length - 1];
      if (checked === null) {
        const converted = this.listItem(item);
        if (last?.type === "bulletList") last.content.push(converted);
        else out.push({ type: "bulletList", content: [converted] });
      } else {
        const converted: TaskItemNode = {
          type: "taskItem",
          attrs: { checked },
          content: this.listItem(item, true).content,
        };
        if (last?.type === "taskList") last.content.push(converted);
        else out.push({ type: "taskList", content: [converted] });
      }
    }
    return out;
  }

  /** GFM drops the checkbox of an empty task item ("- [ ]"); recognise it from the source. */
  private emptyTaskBox(item: ListItem): boolean | null {
    const first = item.children[0];
    if (first?.type !== "paragraph") return null;
    const raw = this.slice(first).trim();
    return raw === "[ ]" ? false : raw === "[x]" || raw === "[X]" ? true : null;
  }

  private taskState(item: ListItem): boolean | null {
    return typeof item.checked === "boolean" ? item.checked : this.emptyTaskBox(item);
  }

  private listItem(item: ListItem, task = false): ListItemNode {
    const children = task && item.checked == null ? item.children.slice(1) : item.children;
    const content = this.blocks(children);
    if (task && item.checked == null) content.unshift(paragraph([]));
    const first = content[0];
    if (!task && typeof item.checked === "boolean" && first?.type === "paragraph") {
      this.warn("Checklists can't be numbered; the checkbox was kept as text.");
      first.content = [{ type: "text", text: item.checked ? "[x] " : "[ ] " }, ...(first.content ?? [])];
    }
    return { type: "listItem", content };
  }

  private gfmTable(node: Table): BlockNode {
    const width = node.children[0]?.children.length ?? 0;
    const rows: TableRowNode[] = node.children.map((row, r) => {
      const cells: TableCellNode[] = row.children.map((cell) => ({
        type: r === 0 ? "tableHeader" : "tableCell",
        attrs: { colspan: 1, rowspan: 1 },
        content: [paragraph(this.inline(cell.children))],
      }));
      while (cells.length < width)
        cells.push({ type: "tableCell", attrs: { colspan: 1, rowspan: 1 }, content: [paragraph([])] });
      return { type: "tableRow", content: cells };
    });
    return { type: "table", content: rows };
  }

  private leafDirective(node: LeafDirective): BlockNode[] {
    const attrs = node.attributes ?? {};
    switch (node.name) {
      case LEAF_DIRECTIVES.figure: {
        let width = (attrs.width ?? "full") as FigureWidth;
        if (!["full", "wide", "half"].includes(width)) {
          this.warn(`Figure width "${width}" isn't one of full, wide or half; it was set to full.`);
          width = "full";
        }
        return [
          {
            type: "figure",
            attrs: {
              id: this.validId(attrs.id, "figure") ?? "",
              figureId: this.validId(attrs.figure, "figure image"),
              caption: this.plainText(node.children, "figure captions"),
              page: this.page(attrs.page),
              width,
            },
          },
        ];
      }
      case LEAF_DIRECTIVES.empty:
        return [paragraph(this.inline(node.children))];
      default:
        this.warn(`Unknown block ::${node.name} was kept as text.`);
        return [textParagraph(this.slice(node))];
    }
  }

  private labelAndBody(node: ContainerDirective): { label: PhrasingContent[] | null; body: RootContent[] } {
    const [first, ...rest] = node.children;
    const isLabel =
      first?.type === "paragraph" && (first.data as { directiveLabel?: boolean } | undefined)?.directiveLabel;
    return isLabel ? { label: (first as Paragraph).children, body: rest } : { label: null, body: node.children };
  }

  /**
   * A fenced block that reaches the end of the text without its closing fence swallows everything
   * after its opening line: note it as an incomplete parse.
   */
  private checkClosed(node: Nodes, open: RegExp, close: RegExp, what: (fence: string) => string) {
    if (this.incomplete) return;
    const end = node.position?.end.offset;
    if (end === undefined || end < this.source.trimEnd().length) return;
    const lines = this.slice(node).split("\n");
    const fence = open.exec(lines[0] ?? "")?.[1];
    if (!fence) return; // an indented code block has no fence
    const closing = lines.length > 1 ? close.exec(lines[lines.length - 1]!)?.[1] : undefined;
    if (closing && closing[0] === fence[0] && closing.length >= fence.length) return;
    this.incomplete = `${what(fence)} isn’t closed yet, so everything after it is part of it. Close it with ${fence} on a line of its own.`;
  }

  private containerDirective(node: ContainerDirective): BlockNode[] {
    this.checkClosed(node, DIRECTIVE_OPEN, DIRECTIVE_CLOSE, (fence) => `A ${fence}${node.name} block`);
    const attrs = node.attributes ?? {};
    const { label, body } = this.labelAndBody(node);
    switch (node.name) {
      case CONTAINER_DIRECTIVES.finding:
        this.findingCount++;
        return [
          withInline(
            {
              type: "finding",
              attrs: {
                id: this.validId(attrs.id, "finding") ?? "",
                label: this.limit(attrs.label ?? `F${this.findingCount}`, LIMITS.label, "A finding label"),
                title: label ? this.plainText(label, "finding titles") : "",
                figureIds: parseIdList(attrs.figures).filter((id) => this.validId(id, "figure image")),
              },
            },
            this.singleParagraph(body, "a finding"),
          ),
        ];
      case CONTAINER_DIRECTIVES.quote: {
        const content = this.singleParagraph(body, "a quote from the paper");
        if (label) {
          this.warn("A :::quote label isn't supported; its text was added to the quote.");
          content.unshift(...this.inline(label), { type: "text", text: " " });
        }
        return [
          withInline(
            {
              type: "paperQuote",
              attrs: {
                highlightId: this.validId(attrs.highlight, "highlight"),
                page: this.page(attrs.page),
                section: attrs.section ?? null,
              },
            },
            content,
          ),
        ];
      }
      case CONTAINER_DIRECTIVES.table:
        return this.directiveTable(body);
      default: {
        this.warn(`Unknown block :::${node.name} was removed; its content was kept.`);
        return [...(label ? [paragraph(this.inline(label))] : []), ...this.blocks(body)];
      }
    }
  }

  private directiveTable(children: RootContent[]): BlockNode[] {
    const rows: TableRowNode[] = [];
    const stray: BlockNode[] = [];
    const currentRow = () => {
      if (!rows.length) rows.push({ type: "tableRow", content: [] });
      return rows[rows.length - 1]!;
    };
    for (const child of children) {
      if (child.type === "leafDirective" && child.name === LEAF_DIRECTIVES.row) {
        rows.push({ type: "tableRow", content: [] });
      } else if (
        (child.type === "leafDirective" || child.type === "containerDirective") &&
        (child.name === LEAF_DIRECTIVES.cell || child.name === LEAF_DIRECTIVES.header)
      ) {
        const attrs = child.attributes ?? {};
        let content: BlockNode[];
        if (child.type === "leafDirective") content = [paragraph(this.inline(child.children))];
        else {
          const { label, body } = this.labelAndBody(child);
          content = [...(label ? [paragraph(this.inline(label))] : []), ...this.blocks(body)];
        }
        currentRow().content.push({
          type: child.name === LEAF_DIRECTIVES.header ? "tableHeader" : "tableCell",
          attrs: { colspan: this.span(attrs.colspan), rowspan: this.span(attrs.rowspan) },
          content,
        });
      } else {
        this.warn("Only ::tr rows and ::td / ::th cells belong in a :::table; other content was moved below it.");
        stray.push(...this.block(child));
      }
    }
    const content = rows.filter((row) => row.content.length);
    return [...(content.length ? [{ type: "table" as const, content }] : []), ...stray];
  }

  /** Inline content of a container that holds one paragraph (finding, paper quote). */
  private singleParagraph(body: RootContent[], what: string): InlineNode[] {
    const blocks = this.blocks(body);
    if (blocks.length > 1 || (blocks[0] && blocks[0].type !== "paragraph")) {
      this.warn(`Only one paragraph fits in ${what}; the rest was joined into it.`);
    }
    const out: InlineNode[] = [];
    blocks.forEach((block, i) => {
      if (i > 0) out.push({ type: "hardBreak" });
      out.push(...flattenToInline(block));
    });
    return out;
  }

  private page(value: string | null | undefined): number | null {
    if (value === null || value === undefined || value.trim() === "") return null;
    const page = toPage(value);
    if (page === null) this.warn(`"${clip(value)}" isn't a page number (${MIN_PAGE}–${MAX_PAGE}); it was ignored.`);
    return page;
  }

  /** Ids end up in the database and in URLs, so only the safe ids the notes model allows are kept. */
  private validId(value: string | null | undefined, what: string): string | null {
    if (!value) return null;
    if (isSafeId(value)) return value;
    this.warn(`"${clip(value)}" isn't a valid ${what} id (letters, digits, - and _); it was ignored.`);
    return null;
  }

  private linkMarks(href: string): Mark[] {
    if (isSafeHref(href)) return [{ type: "link", attrs: { href } }];
    this.warn(`The link to "${clip(href)}" was removed: links must be http, https, mailto or relative.`);
    return [];
  }

  private span(value: string | null | undefined): number {
    const n = Number(value ?? 1);
    if (!Number.isInteger(n) || n <= 1) return 1;
    if (n <= LIMITS.span) return n;
    this.warn(`Cells can span ${LIMITS.span} rows or columns at most.`);
    return LIMITS.span;
  }

  /** Short attributes the notes store with a length limit (see ../validate). */
  private limit(value: string, max: number, what: string): string {
    if (value.length <= max) return value;
    this.warn(`${what} was shortened to ${max} characters.`);
    return clampText(value, max);
  }

  // ---------------------------------------------------------------------------------------------
  // Inline

  inline(nodes: PhrasingContent[], marks: Mark[] = []): InlineNode[] {
    const out: InlineNode[] = [];
    const text = (value: string, extra: Mark[] = []) => {
      if (value) out.push({ type: "text", text: value, marks: [...marks, ...extra] });
    };
    for (const node of nodes) {
      switch (node.type) {
        case "text":
          // A soft line break is a space; a hard break is a hardBreak node.
          text(node.value.replace(/\n/g, " "));
          break;
        case "emphasis":
          out.push(...this.inline(node.children, [...marks, { type: "italic" }]));
          break;
        case "strong":
          out.push(...this.inline(node.children, [...marks, { type: "bold" }]));
          break;
        case "delete":
          out.push(...this.inline(node.children, [...marks, { type: "strike" }]));
          break;
        case "highlight":
          out.push(...this.inline(node.children, [...marks, { type: "highlight" }]));
          break;
        case "underline":
          out.push(...this.inline(node.children, [...marks, { type: "underline" }]));
          break;
        case "inlineCode":
          text(node.value.replace(/\n/g, " "), [{ type: "code" }]);
          break;
        case "link":
          // An empty link `[]()` holds nothing (the writer uses it as a separator after footnotes).
          if (!node.children.length) break;
          if (node.title) this.warn("Link titles aren't supported; they were dropped.");
          out.push(...this.inline(node.children, [...marks, ...this.linkMarks(node.url)]));
          break;
        case "linkReference": {
          const definition = this.definitions.get(node.identifier);
          if (definition) this.used.add(definition);
          if (definition?.title) this.warn("Link titles aren't supported; they were dropped.");
          out.push(...this.inline(node.children, [...marks, ...(definition ? this.linkMarks(definition.url) : [])]));
          break;
        }
        case "image":
        case "imageReference": {
          const url = node.type === "image" ? node.url : (this.definitions.get(node.identifier)?.url ?? "");
          if (node.type === "imageReference") {
            const definition = this.definitions.get(node.identifier);
            if (definition) this.used.add(definition);
          }
          this.warn("Images go in figures (::figure); a Markdown image was kept as a link.");
          text(node.alt || url, url ? this.linkMarks(url) : []);
          break;
        }
        case "break":
          out.push({ type: "hardBreak" });
          break;
        case "footnoteReference":
          out.push(this.footnote(node.identifier, node.label ?? node.identifier));
          break;
        case "textDirective":
          out.push(...this.textDirective(node, marks));
          break;
        case "html":
          text(node.value);
          break;
        default: {
          const other = node as Nodes;
          this.warn(`Unsupported Markdown (${other.type}) was kept as text.`);
          text(this.slice(other));
        }
      }
    }
    return out;
  }

  private textDirective(node: TextDirective, marks: Mark[]): InlineNode[] {
    const attrs = node.attributes ?? {};
    const raw = this.slice(node);
    const literal = (): InlineNode[] => [{ type: "text", text: raw, marks }];
    switch (node.name) {
      case TEXT_DIRECTIVES.page: {
        const label = node.children
          .map((child) => (child.type === "text" ? child.value : "\u0000"))
          .join("")
          .trim();
        const page = toPage(label);
        if (page === null) {
          this.warn(`${raw} isn't a valid page chip; it was kept as text.`);
          return literal();
        }
        return [{ type: "pageChip", attrs: { page } }];
      }
      case TEXT_DIRECTIVES.comment: {
        if (!attrs.id) this.warn("A :comment without an id was kept as plain text.");
        const id = this.validId(attrs.id, "comment");
        return this.inline(node.children, id ? [...marks, { type: "comment", attrs: { id } }] : marks);
      }
      case TEXT_DIRECTIVES.br:
        return [{ type: "hardBreak" }, ...this.inline(node.children, marks)];
      case TEXT_DIRECTIVES.code:
        return [{ type: "text", text: plain(this.inline(node.children)), marks: [...marks, { type: "code" }] }];
      default:
        // `10:30` reads as a directive named "30": a bare name is ordinary text, not a mistake.
        if (raw !== `:${node.name}`) this.warn(`Unknown ${clip(raw)} was kept as text.`);
        return literal();
    }
  }

  private footnote(identifier: string, label: string): FootnoteNode {
    const uses = (this.footnoteUses.get(identifier) ?? 0) + 1;
    this.footnoteUses.set(identifier, uses);
    if (uses === 2) {
      this.warn(
        `The footnote [^${label}] is used more than once; each use became its own footnote with the same text (editing one won't change the others).`,
      );
    }
    let content = this.footnoteContent.get(identifier);
    if (!content) {
      const definition = this.footnoteDefinitions.get(identifier);
      if (definition) this.used.add(definition);
      content = definition ? this.footnoteText(definition) : { text: "", page: null };
      this.footnoteContent.set(identifier, content);
    }
    return { type: "footnote", attrs: { id: "", text: content.text, page: content.page } };
  }

  /** Footnote text is plain; a page chip right at the start is the footnote's page. */
  private footnoteText(definition: FootnoteDefinition): FootnoteContent {
    const blocks = this.blocks(definition.children);
    let page: number | null = null;
    const first = blocks[0];
    if (first?.type === "paragraph" && first.content?.[0]?.type === "pageChip") {
      page = first.content[0].attrs.page;
      const rest = first.content.slice(1);
      const lead = rest[0];
      if (lead?.type === "text" && lead.text.startsWith(" ")) rest[0] = { ...lead, text: lead.text.slice(1) };
      first.content = rest;
    }
    if (blocks.length > 1 || (first && first.type !== "paragraph")) {
      this.warn("Footnotes hold one paragraph of plain text; extra blocks were joined.");
    }
    const parts = blocks.map((block) => flattenToInline(block));
    if (
      parts.some((inline) => inline.some((n) => n.type !== "text" && n.type !== "hardBreak") || inline.some(hasMarks))
    ) {
      this.warn("Footnotes are plain text; formatting inside a footnote was removed.");
    }
    return { text: parts.map(plain).join("\n"), page };
  }

  /** A plain string attribute written as a label (caption, title): formatting is dropped. */
  private plainText(nodes: PhrasingContent[], what: string): string {
    const inline = this.inline(nodes);
    if (inline.some((n) => hasMarks(n) || (n.type !== "text" && n.type !== "hardBreak"))) {
      this.warn(`Formatting isn't kept in ${what}; it was removed.`);
    }
    return plain(inline);
  }
}

function toPage(value: string): number | null {
  const page = value.trim() === "" ? NaN : Number(value);
  return Number.isInteger(page) && page >= MIN_PAGE && page <= MAX_PAGE ? page : null;
}

function clip(value: string): string {
  return value.length > 40 ? `${value.slice(0, 39)}…` : value;
}

function hasMarks(node: InlineNode): boolean {
  return node.type === "text" && Boolean(node.marks?.length);
}

/** Plain text of inline content; page chips and footnotes become readable text. */
function plain(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
          return node.text;
        case "hardBreak":
          return "\n";
        case "pageChip":
          return `p. ${node.attrs.page}`;
        case "footnote":
          return node.attrs.text ? ` (${node.attrs.text})` : "";
      }
    })
    .join("");
}

function flattenToInline(block: BlockNode): InlineNode[] {
  switch (block.type) {
    case "heading":
    case "paragraph":
    case "paperQuote":
    case "finding":
      return block.content ?? [];
    case "codeBlock":
      return [{ type: "text", text: (block.content ?? []).map((t) => t.text).join(""), marks: [{ type: "code" }] }];
    case "figure":
      return block.attrs.caption ? [{ type: "text", text: block.attrs.caption }] : [];
    case "horizontalRule":
      return [];
    default: {
      const children: BlockNode[] =
        block.type === "table"
          ? block.content.flatMap((row) => row.content.flatMap((cell) => cell.content))
          : block.type === "blockquote"
            ? block.content
            : block.content.flatMap((item) => item.content);
      const out: InlineNode[] = [];
      children.forEach((child, i) => {
        if (i > 0) out.push({ type: "hardBreak" });
        out.push(...flattenToInline(child));
      });
      return out;
    }
  }
}

function paragraph(content: InlineNode[]): ParagraphNode {
  return { type: "paragraph", content };
}

function textParagraph(value: string): ParagraphNode {
  return paragraph([{ type: "text", text: cleanText(value) }]);
}

function withInline<T extends BlockNode & { content?: InlineNode[] }>(node: T, content: InlineNode[]): T {
  return { ...node, content };
}
