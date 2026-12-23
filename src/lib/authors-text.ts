import type { Author } from "./format";

/**
 * Authors are edited as plain text, one per line, as "Family, Given". That format round-trips
 * multi-word surnames ("van der Berg, Anna"); a line without a comma is read as "Given Family".
 */
export function authorsToText(authors: Author[]): string {
  return authors.map(authorLine).join("\n");
}

/** One author as its line of the text. */
function authorLine(a: Author): string {
  return a.literal ? a.literal : [a.family, a.given].filter(Boolean).join(", ");
}

function parseLine(line: string): Author {
  if (line.includes(",")) {
    const [family, ...rest] = line.split(",");
    return { family: family!.trim(), given: rest.join(",").trim() || null };
  }
  const parts = line.split(/\s+/);
  if (parts.length === 1) return { family: parts[0]!, given: null };
  return { given: parts.slice(0, -1).join(" "), family: parts[parts.length - 1]! };
}

/**
 * `known`: authors the text was written from (a paper's saved list, a fetched record). A line that
 * still reads exactly as one of them keeps that author as it was, so a group name ("ENCODE Project
 * Consortium") or a lone given name isn't re-read as "Given Family" when nothing about it changed.
 */
export function textToAuthors(text: string, known: Author[] = []): Author[] {
  const byLine = new Map<string, Author>();
  for (const a of known) {
    const line = authorLine(a).trim();
    if (line && !byLine.has(line)) byLine.set(line, a);
  }
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => byLine.get(line) ?? parseLine(line));
}
