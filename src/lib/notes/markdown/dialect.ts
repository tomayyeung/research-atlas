/** Directive names of the notes Markdown dialect (see docs/markdown.md). */
export const TEXT_DIRECTIVES = {
  page: "page",
  comment: "comment",
  br: "br",
  code: "code",
} as const;

export const LEAF_DIRECTIVES = {
  figure: "figure",
  empty: "empty",
  row: "tr",
  cell: "td",
  header: "th",
} as const;

export const CONTAINER_DIRECTIVES = {
  finding: "finding",
  quote: "quote",
  table: "table",
  cell: "td",
  header: "th",
} as const;

/** Text-level names: a `:` followed by one of these in plain text must be escaped. */
export const KNOWN_TEXT_NAMES: ReadonlySet<string> = new Set(Object.values(TEXT_DIRECTIVES));
