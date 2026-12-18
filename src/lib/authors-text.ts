import type { Author } from "./format";

/**
 * Authors are edited as plain text, one per line, as "Family, Given". That format round-trips
 * multi-word surnames ("van der Berg, Anna"); a line without a comma is read as "Given Family".
 */
export function authorsToText(authors: Author[]): string {
  return authors.map((a) => (a.literal ? a.literal : [a.family, a.given].filter(Boolean).join(", "))).join("\n");
}

export function textToAuthors(text: string): Author[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      if (line.includes(",")) {
        const [family, ...rest] = line.split(",");
        return { family: family!.trim(), given: rest.join(",").trim() || null };
      }
      const parts = line.split(/\s+/);
      if (parts.length === 1) return { family: parts[0]!, given: null };
      return { given: parts.slice(0, -1).join(" "), family: parts[parts.length - 1]! };
    });
}
