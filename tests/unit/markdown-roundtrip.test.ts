import { describe, expect, it } from "vitest";
import { docToMarkdown, markdownToDoc } from "@/lib/notes/markdown";
import { normalizeDoc } from "@/lib/notes/normalize";
import type { NotesDoc } from "@/lib/notes/schema";
import { parseNotesDoc } from "@/lib/notes/validate";
import { random, randomDoc, seedLikeDocs } from "./markdown-fixtures";
import { seedDocs } from "./seed-docs";

function expectLossless(doc: NotesDoc) {
  const markdown = docToMarkdown(doc);
  const parsed = markdownToDoc(markdown, { previous: doc });
  expect(parsed.doc, markdown).toEqual(normalizeDoc(doc));
  expect(parsed.warnings, markdown).toEqual([]);
  expect(() => parseNotesDoc(parsed.doc)).not.toThrow();
  // Canonical output: writing the parsed document again gives the same text.
  expect(docToMarkdown(parsed.doc)).toBe(markdown);
}

describe("Markdown round trip (doc → markdown → doc)", () => {
  it.each(seedDocs())("is lossless for the seed notes of “$title”", ({ doc }) => {
    expectLossless(doc);
  });

  it.each(seedLikeDocs())("is lossless for seed-like notes: $name", ({ doc }) => {
    expectLossless(doc);
  });

  it("is lossless for 400 generated documents covering every node and mark", () => {
    for (let seed = 1; seed <= 400; seed++) {
      const doc = randomDoc(seed);
      try {
        expectLossless(doc);
      } catch (error) {
        throw new Error(`seed ${seed}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    }
    // ~1 s alone; the generous limit covers a busy machine (the PDF tests run in parallel).
  }, 30_000);
});

/** Random Markdown-ish text: lines built from syntax fragments, including broken syntax. */
function randomMarkdown(seed: number): string {
  const r = random(seed);
  // prettier-ignore
  const starts = [
    "", "", "", "# ", "## ", "### ", "#### ", "- ", "* ", "+ ", "1. ", "3) ", "> ", "    ", "- [ ] ", "- [x] ", "| ",
    "::", ":::", "```", "~~~", "[^1]: ", "[a]: /x ",
  ];
  // prettier-ignore
  const bits = [
    "word", "PINK1", "*em*", "**strong**", "_u_", "__s__", "`code`", "``a`b``", "~~del~~", "==hi==", "++ins++",
    "[l](https://x.y)", "[r][a]", "![img](/i.png)", "<https://auto.link>", "<b>html</b>", ":page[4]", ":page[x]",
    ":comment[c]{#c1}", ":comment[c]", ":br", ":code[x]", ":unknown[x]{a=1}", "10:30", "[^1]", "[^nope]", "\\", "\\*",
    "&amp;", "&#32;", "|", " | ", "{#id}", "::figure[cap]{page=3}", ":::finding[T]{label=F1}", ":::quote{page=2}",
    ":::table", "::tr", "::td[c]", ":::", "---", "***", "===", "  ", "\t", "中文", "😀", "a@b.co",
  ];
  const lines: string[] = [];
  for (let k = 0, count = r.int(1, 14); k < count; k++) {
    if (r.chance(0.2)) {
      lines.push("");
      continue;
    }
    let line = r.pick(starts);
    for (let n = 0, parts = r.int(0, 6); n < parts; n++) line += (r.chance(0.6) ? " " : "") + r.pick(bits);
    lines.push(line);
  }
  return lines.join("\n");
}

describe("Markdown canonical form (markdown → doc → markdown)", () => {
  it("reaches a fixed point after one pass for 400 random inputs", () => {
    for (let seed = 1; seed <= 400; seed++) {
      const input = randomMarkdown(seed);
      const parsed = markdownToDoc(input).doc;
      expect(() => parseNotesDoc(parsed), input).not.toThrow();
      const once = docToMarkdown(parsed);
      const twice = docToMarkdown(markdownToDoc(once).doc);
      expect(twice, `seed ${seed}\n--- input ---\n${input}\n--- once ---\n${once}`).toBe(once);
    }
  }, 30_000);

  it("is stable for the canonical output of generated documents without `previous`", () => {
    for (let seed = 1000; seed < 1100; seed++) {
      const markdown = docToMarkdown(randomDoc(seed));
      expect(docToMarkdown(markdownToDoc(markdown).doc), `seed ${seed}`).toBe(markdown);
    }
  }, 30_000);
});
