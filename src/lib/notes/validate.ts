/**
 * Validation for notes documents arriving from the client (editor autosave, markdown view,
 * restore). Mirrors the contract in ./schema.ts: unknown node types, marks and attributes are
 * rejected, strings and arrays are bounded, link targets are limited to safe schemes.
 *
 * A few attributes that Tiptap always serializes but the contract doesn't model (link target/rel,
 * table column widths, ordered-list type, marks on inline atoms) are accepted and dropped rather
 * than rejected, so a harmless editor default can never make autosave fail.
 *
 * Pure TS (no DOM, no server-only imports): usable in the browser and in Node.
 */
import { z } from "zod";
import {
  MAX_CAPTION,
  MAX_CHILDREN,
  MAX_CODE_LANGUAGE,
  MAX_DOC_BYTES,
  MAX_DOC_DEPTH,
  MAX_FINDING_FIGURES,
  MAX_FINDING_LABEL,
  MAX_FINDING_TITLE,
  MAX_FOOTNOTE_TEXT,
  MAX_HREF,
  MAX_ID,
  MAX_LIST_START,
  MAX_MARKS,
  MAX_PAGE,
  MAX_QUOTE_SECTION,
  MAX_SPAN,
  MAX_TEXT,
  MIN_LIST_START,
  MIN_PAGE,
  MIN_SPAN,
  clampInt,
  wellFormed,
} from "./limits";
import { dropAutoSections } from "./legacy";
import type { BlockNode, NotesDoc } from "./schema";

// Re-exported for existing importers; the single source is ./limits.
export { MAX_DOC_BYTES, MAX_DOC_DEPTH, MAX_PAGE } from "./limits";

const SAFE_ID = new RegExp(`^[A-Za-z0-9_-]{1,${MAX_ID}}$`);

export function isSafeId(value: string): boolean {
  return SAFE_ID.test(value);
}

const ALLOWED_SCHEMES = new Set(["http", "https", "mailto"]);

/**
 * Link targets: http(s) and mailto URLs, or relative URLs and #anchors. Whitespace and control
 * characters are rejected anywhere because URL parsers strip them, which could hide a scheme
 * (" javascript:", "java\tscript:"). Protocol-relative URLs ("//host", "/\\host") are rejected too,
 * matching the editor's link rules (isAllowedHref in the editor's link extension).
 */
export function isSafeHref(href: string): boolean {
  if (href.length === 0 || href.length > MAX_HREF) return false;
  if (/[\s\p{Cc}]/u.test(href) || /^[\\/]{2}/.test(href)) return false;
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(href)?.[1];
  return scheme === undefined || ALLOWED_SCHEMES.has(scheme.toLowerCase());
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

const id = z.string().regex(SAFE_ID, "Invalid id");
const page = z.number().int().min(MIN_PAGE).max(MAX_PAGE);

/**
 * Free text. NUL and lone UTF-16 surrogates can't be stored in Postgres jsonb, so they're removed /
 * replaced rather than failing the save.
 */
const plain = (max: number) =>
  z
    .string()
    .max(max)
    .transform((s) => wellFormed(s.replaceAll("\u0000", "")));

const children = <T extends z.ZodType>(item: T) => z.array(item).max(MAX_CHILDREN);

/** Drop the given keys from an object before strict validation (Tiptap defaults we don't model). */
function withoutKeys(keys: string[]) {
  return (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const copy: Record<string, unknown> = { ...(value as Record<string, unknown>) };
    for (const key of keys) delete copy[key];
    return copy;
  };
}

// ---------------------------------------------------------------------------
// Marks and inline nodes
// ---------------------------------------------------------------------------

const markSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("bold") }),
  z.strictObject({ type: z.literal("italic") }),
  z.strictObject({ type: z.literal("underline") }),
  z.strictObject({ type: z.literal("strike") }),
  z.strictObject({ type: z.literal("code") }),
  z.strictObject({ type: z.literal("highlight") }),
  z.strictObject({
    type: z.literal("link"),
    attrs: z.preprocess(
      withoutKeys(["target", "rel", "class", "title"]),
      z.strictObject({
        // Pasted HTML often carries spaces around an href; they're trimmed (inner whitespace is refused).
        href: z
          .string()
          .transform((href) => href.trim())
          .refine(isSafeHref, "Links must be http, https, mailto or relative"),
      }),
    ),
  }),
  z.strictObject({ type: z.literal("comment"), attrs: z.strictObject({ id }) }),
]);

const marks = z.array(markSchema).max(MAX_MARKS);

const textSchema = z.strictObject({
  type: z.literal("text"),
  text: plain(MAX_TEXT).pipe(z.string().min(1, "Empty text node")),
  marks: marks.optional(),
});

// Inline atoms can't carry marks in the contract; Tiptap adds them when a range is formatted.
const inlineSchema = z.discriminatedUnion("type", [
  textSchema,
  z.strictObject({ type: z.literal("hardBreak"), marks: marks.optional() }).transform(({ type }) => ({ type })),
  z
    .strictObject({ type: z.literal("pageChip"), attrs: z.strictObject({ page }), marks: marks.optional() })
    .transform(({ type, attrs }) => ({ type, attrs })),
  z
    .strictObject({
      type: z.literal("footnote"),
      attrs: z.strictObject({ id, text: plain(MAX_FOOTNOTE_TEXT), page: page.nullable().optional() }),
      marks: marks.optional(),
    })
    .transform(({ type, attrs }) => ({ type, attrs })),
]);
const inlineContent = children(inlineSchema).optional();

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

const blockSchema: z.ZodType<BlockNode, unknown> = z.lazy(() => blockUnion);
const blocks = children(blockSchema);

const listItemSchema = z.strictObject({ type: z.literal("listItem"), content: blocks });

const taskItemSchema = z.strictObject({
  type: z.literal("taskItem"),
  attrs: z.strictObject({ checked: z.boolean() }),
  content: blocks,
});

const tableCellSchema = z.strictObject({
  type: z.enum(["tableCell", "tableHeader"]),
  attrs: z
    .preprocess(
      withoutKeys(["colwidth"]),
      z.strictObject({
        colspan: z.number().int().min(MIN_SPAN).max(MAX_SPAN).optional(),
        rowspan: z.number().int().min(MIN_SPAN).max(MAX_SPAN).optional(),
      }),
    )
    .optional(),
  content: blocks,
});

const tableRowSchema = z.strictObject({ type: z.literal("tableRow"), content: children(tableCellSchema) });

const blockUnion = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("heading"),
    attrs: z.strictObject({
      level: z.literal([2, 3]),
      id,
      // Only in documents from before 2026-12-24; parseNotesDoc converts them (see ../legacy).
      auto: z.enum(["paper_details", "tags"]).nullable().optional(),
    }),
    content: inlineContent,
  }),
  z.strictObject({ type: z.literal("paragraph"), content: inlineContent }),
  z.strictObject({ type: z.literal("bulletList"), content: children(listItemSchema) }),
  z.strictObject({
    type: z.literal("orderedList"),
    attrs: z
      .preprocess(
        withoutKeys(["type"]),
        // The editor accepts any typed number ("2000000. "); the start is clamped rather than refused.
        z.strictObject({
          start: z
            .number()
            .int()
            .transform((n) => clampInt(n, MIN_LIST_START, MAX_LIST_START, 1))
            .optional(),
        }),
      )
      .optional(),
    content: children(listItemSchema),
  }),
  z.strictObject({ type: z.literal("taskList"), content: children(taskItemSchema) }),
  z.strictObject({ type: z.literal("blockquote"), content: blocks }),
  z.strictObject({
    type: z.literal("paperQuote"),
    attrs: z.strictObject({
      highlightId: id.nullable().optional(),
      page: page.nullable(),
      section: plain(MAX_QUOTE_SECTION).nullable(),
    }),
    content: inlineContent,
  }),
  z.strictObject({
    type: z.literal("codeBlock"),
    attrs: z.strictObject({ language: plain(MAX_CODE_LANGUAGE).nullable().optional() }).optional(),
    content: children(textSchema).optional(),
  }),
  z.strictObject({ type: z.literal("horizontalRule") }),
  z.strictObject({ type: z.literal("table"), content: children(tableRowSchema) }),
  z.strictObject({
    type: z.literal("figure"),
    attrs: z.strictObject({
      id,
      figureId: id.nullable(),
      caption: plain(MAX_CAPTION),
      page: page.nullable(),
      width: z.enum(["full", "wide", "half"]),
    }),
  }),
  z.strictObject({
    type: z.literal("finding"),
    attrs: z.strictObject({
      id,
      label: plain(MAX_FINDING_LABEL),
      title: plain(MAX_FINDING_TITLE),
      figureIds: z.array(id).max(MAX_FINDING_FIGURES),
    }),
    content: inlineContent,
  }),
]);

// ---------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------

/** JSON nesting depth, walked iteratively so hostile input can't overflow the stack. */
function exceedsDepth(value: unknown, max: number): boolean {
  const stack: [unknown, number][] = [[value, 1]];
  while (stack.length > 0) {
    const [node, depth] = stack.pop()!;
    if (!node || typeof node !== "object") continue;
    if (depth > max) return true;
    for (const child of Object.values(node)) stack.push([child, depth + 1]);
  }
  return false;
}

function serializedBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value) ?? "").length;
}

const docShape: z.ZodType<NotesDoc, unknown> = z.strictObject({
  type: z.literal("doc"),
  content: blocks,
});

export const notesDocSchema: z.ZodType<NotesDoc, unknown> = z
  .unknown()
  .superRefine((value, ctx) => {
    if (exceedsDepth(value, MAX_DOC_DEPTH)) {
      ctx.addIssue({ code: "custom", message: "The notes are nested too deeply." });
    } else if (serializedBytes(value) > MAX_DOC_BYTES) {
      ctx.addIssue({ code: "custom", message: "The notes are too large to save (limit about 1 MB)." });
    }
  })
  .pipe(docShape);

/** Validate an untrusted value as a notes document. Throws a ZodError if it isn't one. */
export function parseNotesDoc(value: unknown): NotesDoc {
  return dropAutoSections(notesDocSchema.parse(value) as NotesDoc);
}

// ---------------------------------------------------------------------------
// Human-readable reasons
// ---------------------------------------------------------------------------

const count = (n: number) => n.toLocaleString("en-US");

const NODE_NAMES: Record<string, string> = {
  text: "a piece of text",
  heading: "a heading",
  paragraph: "a paragraph",
  bulletList: "a bulleted list",
  orderedList: "a numbered list",
  taskList: "a task list",
  listItem: "a list item",
  taskItem: "a task",
  blockquote: "a quote",
  paperQuote: "a quote from the paper",
  codeBlock: "a code block",
  table: "a table",
  tableRow: "a table row",
  tableCell: "a table cell",
  tableHeader: "a table header cell",
  figure: "a figure",
  finding: "a finding",
  footnote: "a footnote",
  pageChip: "a page reference",
  hardBreak: "a line break",
  link: "a link",
  comment: "a comment",
};

/** What a too-long / out-of-range value is, by node type and attribute. */
function fieldPhrase(type: string, field: string): string | null {
  const key = `${type}.${field}`;
  switch (key) {
    case "footnote.text":
      return "a footnote";
    case "figure.caption":
      return "a figure caption";
    case "finding.title":
      return "a finding title";
    case "finding.label":
      return "a finding label";
    case "codeBlock.language":
      return "a code block language";
    case "paperQuote.section":
      return "the section of a quote from the paper";
    case "text.text":
      return "a single run of text";
    default:
      return null;
  }
}

type Issue = z.core.$ZodIssue;

/** Find the node an issue is about: the last object with a `type` on its path, and the rest of the path. */
function locate(value: unknown, path: readonly PropertyKey[]): { type: string | null; rest: PropertyKey[] } {
  let node: unknown = value;
  let type: string | null = null;
  let rest: PropertyKey[] = [];
  for (const key of path) {
    if (node && typeof node === "object" && typeof (node as { type?: unknown }).type === "string") {
      type = (node as { type: string }).type;
      rest = [];
    }
    rest.push(key);
    node = node && typeof node === "object" ? (node as Record<PropertyKey, unknown>)[key] : undefined;
  }
  return { type, rest };
}

function issuePhrase(issue: Issue, value: unknown): string {
  if (issue.code === "custom" && issue.path.length === 0) {
    const message = issue.message.replace(/\.$/, "");
    return message.charAt(0).toLowerCase() + message.slice(1);
  }
  const { type, rest } = locate(value, issue.path);
  const field = String(rest[rest.length - 1] ?? "");
  const what = type ? (NODE_NAMES[type] ?? `a “${type}” block`) : "the notes";

  if (type === "link" && field === "href") {
    return `a link address isn’t allowed (only http, https, mailto or relative links up to ${count(MAX_HREF)} characters, without spaces)`;
  }
  if (field === "page") return `a page number is outside ${count(MIN_PAGE)}–${count(MAX_PAGE)}`;
  if (field === "start") return `a numbered list starts above ${count(MAX_LIST_START)}`;
  if (field === "colspan" || field === "rowspan")
    return `a table cell spans more than ${count(MAX_SPAN)} rows or columns`;
  if (field === "id" || field === "highlightId") return `${what} has an invalid id`;

  if (issue.code === "too_big") {
    const max = Number(issue.maximum);
    const named = type ? fieldPhrase(type, field) : null;
    if (named) return `${named} is longer than ${count(max)} characters`;
    if (type === "finding" && field === "figureIds") return `a finding links more than ${count(max)} figures`;
    if (field === "content" || typeof rest[rest.length - 1] === "number")
      return `${what} has more than ${count(max)} items`;
    if (field === "marks") return `${what} has more than ${count(max)} formats`;
    return `${what} is too long (limit ${count(max)})`;
  }
  if (issue.code === "invalid_union" || issue.code === "invalid_value") {
    if (field === "type" || rest.length <= 1) return `${what} isn’t a kind of block the notes support`;
  }
  if (issue.code === "unrecognized_keys") return `${what} has settings the notes don’t support`;
  return `${what} has a value that can’t be saved (${issue.message})`;
}

/**
 * Why a document can't be saved, in words a person can act on: "a footnote is longer than 5,000
 * characters". `value` is the document that failed validation (used to name the block).
 */
export function describeNotesError(error: unknown, value: unknown): string {
  if (error instanceof z.ZodError && error.issues[0]) return issuePhrase(error.issues[0], value);
  return "the notes contain something that can’t be saved";
}

/** Validate without throwing: the cleaned doc, or the human reason it can't be saved. */
export function checkNotesDoc(value: unknown): { ok: true; doc: NotesDoc } | { ok: false; reason: string } {
  const result = notesDocSchema.safeParse(value);
  if (result.success) return { ok: true, doc: result.data };
  return { ok: false, reason: describeNotesError(result.error, value) };
}
