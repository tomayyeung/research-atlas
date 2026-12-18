import { authorFullName, yearOf } from "@/lib/format";
import type { ExportPaper } from "./types";

/**
 * A YAML double-quoted scalar. Every string is quoted, so values like `yes`, `null`, `1e5`,
 * `- item` or `key: value` stay strings. Escapes cover everything YAML (1.1 and 1.2) treats as a
 * line break or doesn't allow unescaped: C0/C1 controls, DEL, NEL, U+2028/2029, BOM and
 * non-characters. Lone surrogates can't be encoded, so they become U+FFFD.
 */
export function yamlString(value: string): string {
  let out = '"';
  for (const ch of value) {
    const code = ch.codePointAt(0)!;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\r") out += "\\r";
    else if (code >= 0xd800 && code <= 0xdfff) out += "\\uFFFD";
    else if (
      code < 0x20 ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x2028 ||
      code === 0x2029 ||
      code === 0xfeff ||
      code === 0xfffe ||
      code === 0xffff
    )
      out += `\\u${code.toString(16).toUpperCase().padStart(4, "0")}`;
    else out += ch;
  }
  return `${out}"`;
}

type Value = string | number | string[] | null | undefined;

function field(key: string, value: Value): string[] {
  if (value === null || value === undefined || value === "") return [];
  if (typeof value === "number") return [`${key}: ${value}`];
  if (typeof value === "string") return [`${key}: ${yamlString(value)}`];
  if (value.length === 0) return [];
  return [`${key}:`, ...value.map((item) => `  - ${yamlString(item)}`)];
}

/** YAML front matter for a Markdown export, including the opening and closing `---` lines. */
export function frontMatter(paper: ExportPaper, exportedAt: Date): string {
  const tags = [...new Set(paper.tags.map((t) => t.name))];
  const lines = [
    "---",
    ...field("title", paper.title),
    ...field("authors", paper.authors.map(authorFullName).filter(Boolean)),
    ...field("journal", paper.journal),
    ...field("year", yearOf(paper.publishedOn)),
    ...field("doi", paper.doi),
    ...field("pmid", paper.pmid),
    ...field("arxiv", paper.arxivId),
    ...field("url", paper.sourceUrl),
    ...field("status", paper.status),
    ...field("tags", tags),
    ...field("exported_at", exportedAt.toISOString()),
    "---",
  ];
  return `${lines.join("\n")}\n`;
}
