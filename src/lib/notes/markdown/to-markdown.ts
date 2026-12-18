/**
 * NotesDoc → Markdown (see docs/markdown.md for the dialect). The input is normalized first, so
 * the output only depends on what the document means, not on how its JSON happens to be shaped.
 */
import { normalizeDoc } from "../normalize";
import type {
  BlockNode,
  FootnoteNode,
  InlineNode,
  ListItemNode,
  NotesDoc,
  TableCellNode,
  TableNode,
  TaskItemNode,
} from "../schema";
import { formatAttributes, formatIdList, type AttributeEntry } from "./attributes";
import { CONTAINER_DIRECTIVES, LEAF_DIRECTIVES } from "./dialect";
import { codeFence, infoString } from "./escape";
import { inlineToMarkdown, plainToInline, type InlineContext } from "./inline-to-markdown";

type Footnotes = FootnoteNode["attrs"][];

type Context = { footnotes: Footnotes };

function inlineContext(ctx: Context, overrides: Partial<InlineContext>): InlineContext {
  return {
    singleLine: false,
    inTable: false,
    inLabel: false,
    heading: false,
    lineStart: true,
    trim: true,
    footnote: (attrs) => String(ctx.footnotes.push(attrs)),
    ...overrides,
  };
}

/** Text inside `[…]` of a leaf or container directive: one line, brackets must balance. */
function label(ctx: Context, content: InlineNode[]): string {
  return inlineToMarkdown(
    content,
    inlineContext(ctx, { singleLine: true, inLabel: true, lineStart: false, trim: false }),
  );
}

function paragraphText(ctx: Context, content: InlineNode[] | undefined): string {
  return inlineToMarkdown(content, inlineContext(ctx, {}));
}

function prefixLines(text: string, first: string, rest: string, blank = ""): string {
  return text
    .split("\n")
    .map((line, i) => (i === 0 ? first + line : line === "" ? blank : rest + line))
    .join("\n");
}

/** Fence for a container: longer than any colon run inside, so nothing inside can close it. */
function containerFence(inner: string): string {
  const longest = Math.max(0, ...Array.from(inner.matchAll(/:{3,}/g), (m) => m[0].length));
  return ":".repeat(Math.max(3, longest + 1));
}

function container(name: string, labelText: string, attributes: string, inner: string): string {
  const fence = containerFence(inner);
  const head = `${fence}${name}${labelText ? `[${labelText}]` : ""}${attributes}`;
  return inner ? `${head}\n${inner}\n${fence}` : `${head}\n${fence}`;
}

function leaf(name: string, labelText: string, attributes: string): string {
  return `::${name}${labelText ? `[${labelText}]` : ""}${attributes}`;
}

function isEmptyParagraph(node: BlockNode | undefined): boolean {
  return node?.type === "paragraph" && !node.content?.length;
}

/** Whether a list can start right after a paragraph line (CommonMark "interrupt" rules). */
function canInterruptParagraph(node: BlockNode): boolean {
  if (node.type !== "bulletList" && node.type !== "taskList" && node.type !== "orderedList") return false;
  if (node.type === "orderedList" && node.attrs?.start !== 1) return false;
  return !isEmptyParagraph(node.content[0]?.content[0]);
}

/**
 * One list item: `marker` ("- ", "1. ") starts the first line, `box` ("[x]") follows it for task
 * items, and later lines are indented to the content column.
 */
function listItem(ctx: Context, item: ListItemNode | TaskItemNode, marker: string, box = ""): string {
  const parts = renderBlocks(ctx, item.content);
  const indent = " ".repeat(marker.length);
  const lead = box ? `${marker}${box} ` : marker;
  // A bare marker stands for an empty first paragraph. If blocks follow, a bullet item says so
  // with ::empty; a task item's "- [ ]" line already does.
  if (isEmptyParagraph(item.content[0])) parts[0] = parts.length > 1 && !box ? leaf(LEAF_DIRECTIVES.empty, "", "") : "";
  if (!parts[0]) {
    const rest = parts.slice(1).join("\n\n");
    return rest ? `${lead.trimEnd()}\n\n${prefixLines(rest, indent, indent)}` : lead.trimEnd();
  }
  let body = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const tight = item.content[i - 1]!.type === "paragraph" && canInterruptParagraph(item.content[i]!);
    body += (tight ? "\n" : "\n\n") + parts[i];
  }
  return prefixLines(body, lead, indent);
}

/** `marker` is the bullet (`-`/`*`) or the number delimiter (`.`/`)`). */
function list(ctx: Context, node: BlockNode, marker: string): string {
  let items: string[] = [];
  if (node.type === "orderedList") {
    const start = node.attrs?.start ?? 1;
    items = node.content.map((item, i) => listItem(ctx, item, `${start + i}${marker} `));
  } else if (node.type === "taskList") {
    items = node.content.map((item) => listItem(ctx, item, `${marker} `, item.attrs.checked ? "[x]" : "[ ]"));
  } else if (node.type === "bulletList") {
    items = node.content.map((item) => listItem(ctx, item, `${marker} `));
  }
  const loose = items.some((text) => text.includes("\n\n"));
  return items.join(loose ? "\n\n" : "\n");
}

function gfmCompatible(table: TableNode): boolean {
  const width = table.content[0]?.content.length ?? 0;
  return table.content.every(
    (row, r) =>
      row.content.length === width &&
      row.content.every(
        (cell) =>
          (cell.type === "tableHeader") === (r === 0) &&
          (cell.attrs?.colspan ?? 1) === 1 &&
          (cell.attrs?.rowspan ?? 1) === 1 &&
          cell.content.length === 1 &&
          cell.content[0]!.type === "paragraph",
      ),
  );
}

function gfmTable(ctx: Context, table: TableNode): string {
  const cellCtx = inlineContext(ctx, { singleLine: true, inTable: true, lineStart: false });
  const row = (cells: TableCellNode[]) =>
    `| ${cells.map((cell) => inlineToMarkdown((cell.content[0] as { content?: InlineNode[] }).content, cellCtx)).join(" | ")} |`;
  const [header, ...body] = table.content;
  const lines = [
    row(header!.content),
    `| ${header!.content.map(() => "---").join(" | ")} |`,
    ...body.map((r) => row(r.content)),
  ];
  return lines.join("\n");
}

function directiveTable(ctx: Context, table: TableNode): string {
  const lines: string[] = [];
  for (const row of table.content) {
    lines.push(leaf(LEAF_DIRECTIVES.row, "", ""));
    for (const cell of row.content) {
      const name = cell.type === "tableHeader" ? LEAF_DIRECTIVES.header : LEAF_DIRECTIVES.cell;
      const span: AttributeEntry[] = [
        ["colspan", (cell.attrs?.colspan ?? 1) > 1 ? cell.attrs!.colspan : null],
        ["rowspan", (cell.attrs?.rowspan ?? 1) > 1 ? cell.attrs!.rowspan : null],
      ];
      const only = cell.content.length === 1 ? cell.content[0]! : null;
      if (only?.type === "paragraph") {
        lines.push(leaf(name, label(ctx, only.content ?? []), formatAttributes(null, span)));
      } else {
        lines.push(container(name, "", formatAttributes(null, span), blocks(ctx, cell.content)));
      }
    }
  }
  return container(CONTAINER_DIRECTIVES.table, "", "", lines.join("\n"));
}

function block(ctx: Context, node: BlockNode, listMarker: string): string {
  switch (node.type) {
    case "heading": {
      const hashes = "#".repeat(node.attrs.level);
      const text = inlineToMarkdown(node.content, inlineContext(ctx, { singleLine: true, heading: true }));
      return text ? `${hashes} ${text}` : hashes;
    }
    case "paragraph":
      return node.content?.length ? paragraphText(ctx, node.content) : leaf(LEAF_DIRECTIVES.empty, "", "");
    case "bulletList":
    case "taskList":
    case "orderedList":
      return list(ctx, node, listMarker);
    case "blockquote":
      return prefixLines(blocks(ctx, node.content), "> ", "> ", ">");
    case "paperQuote": {
      const attributes = formatAttributes(null, [
        ["page", node.attrs.page],
        ["section", node.attrs.section],
        ["highlight", node.attrs.highlightId],
      ]);
      return container(CONTAINER_DIRECTIVES.quote, "", attributes, paragraphText(ctx, node.content));
    }
    case "codeBlock": {
      const text = (node.content ?? []).map((t) => t.text).join("");
      const language = node.attrs?.language ?? null;
      const fence = codeFence(text, language);
      // A language starting with the fence character would lengthen the fence: separate them.
      const info = language ? (language.startsWith(fence[0]!) ? " " : "") + infoString(language) : "";
      return `${fence}${info}\n${text ? `${text}\n` : ""}${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "table":
      return gfmCompatible(node) ? gfmTable(ctx, node) : directiveTable(ctx, node);
    case "figure": {
      const attributes = formatAttributes(node.attrs.id, [
        ["figure", node.attrs.figureId],
        ["page", node.attrs.page],
        ["width", node.attrs.width === "full" ? null : node.attrs.width],
      ]);
      return leaf(LEAF_DIRECTIVES.figure, label(ctx, plainToInline(node.attrs.caption)), attributes);
    }
    case "finding": {
      const attributes = formatAttributes(node.attrs.id, [
        ["label", node.attrs.label],
        ["figures", formatIdList(node.attrs.figureIds)],
      ]);
      const title = label(ctx, plainToInline(node.attrs.title));
      return container(CONTAINER_DIRECTIVES.finding, title, attributes, paragraphText(ctx, node.content));
    }
  }
}

const BULLET_TYPES = new Set<BlockNode["type"]>(["bulletList", "taskList"]);

/** Adjacent lists of the same kind would merge, so they alternate markers (`-`/`*`, `.`/`)`). */
function renderBlocks(ctx: Context, nodes: BlockNode[]): string[] {
  let marker = "";
  return nodes.map((node, i) => {
    const previous = nodes[i - 1];
    if (BULLET_TYPES.has(node.type)) {
      marker = previous && BULLET_TYPES.has(previous.type) && marker === "-" ? "*" : "-";
    } else if (node.type === "orderedList") {
      marker = previous?.type === "orderedList" && marker === "." ? ")" : ".";
    }
    return block(ctx, node, marker);
  });
}

function blocks(ctx: Context, nodes: BlockNode[]): string {
  return renderBlocks(ctx, nodes).join("\n\n");
}

function footnoteDefinitions(ctx: Context): string {
  // Footnote text may not contain footnotes, so this list doesn't grow while it is written.
  return ctx.footnotes
    .map((attrs, i) => {
      const page = attrs.page == null ? "" : `:page[${attrs.page}]`;
      const text = inlineToMarkdown(plainToInline(attrs.text), inlineContext(ctx, { lineStart: !page }));
      const body = [page, text].filter(Boolean).join(" ");
      return prefixLines(`[^${i + 1}]:${body ? ` ${body}` : ""}`, "", "    ");
    })
    .join("\n");
}

export function docToMarkdown(doc: NotesDoc): string {
  const ctx: Context = { footnotes: [] };
  const body = blocks(ctx, normalizeDoc(doc).content);
  const notes = footnoteDefinitions(ctx);
  return [body, notes].filter(Boolean).join("\n\n") + "\n";
}
