import { describe, expect, it } from "vitest";
import { inlineText } from "@/lib/notes/derive";
import { docToMarkdown, markdownToDoc } from "@/lib/notes/markdown";
import { eachBlock } from "@/lib/notes/markdown/identity";
import type { NotesDoc } from "@/lib/notes/schema";
import { parseNotesDoc } from "@/lib/notes/validate";
import { random } from "./markdown-fixtures";

/** Every piece of text the document holds, including attributes and footnotes. */
function allText(doc: NotesDoc): string {
  const parts: string[] = [];
  eachBlock(doc.content, (node) => {
    switch (node.type) {
      case "heading":
      case "paragraph":
        parts.push(inlineText(node.content));
        break;
      case "paperQuote":
        parts.push(inlineText(node.content), node.attrs.section ?? "");
        break;
      case "finding":
        parts.push(node.attrs.title, inlineText(node.content));
        break;
      case "figure":
        parts.push(node.attrs.caption);
        break;
      case "codeBlock":
        parts.push((node.content ?? []).map((t) => t.text).join(""), node.attrs?.language ?? "");
        break;
    }
    if ("content" in node && Array.isArray(node.content)) {
      for (const inline of node.content) {
        if (inline.type === "footnote") parts.push(inline.attrs.text);
        if (inline.type === "text")
          for (const mark of inline.marks ?? []) if (mark.type === "link") parts.push(mark.attrs.href);
      }
    }
  });
  return parts.join("\n");
}

const CASES: { name: string; input: string; keeps: string[]; warns: boolean }[] = [
  {
    name: "unknown text directive",
    input: "Before :shout[loud]{level=3} after",
    keeps: ["Before", ":shout[loud]{level=3}", "after"],
    warns: true,
  },
  {
    name: "times and ratios",
    input: "Meet at 10:30, ratio 1:2, see note:this",
    keeps: ["10:30", "1:2", "note:this"],
    warns: false,
  },
  {
    name: "unknown leaf directive",
    input: "::chart[Growth]{type=bar}",
    keeps: ["::chart[Growth]{type=bar}"],
    warns: true,
  },
  {
    name: "unknown container directive",
    input: ":::warning[Careful]\nInside **text**\n:::",
    keeps: ["Careful", "Inside", "text"],
    warns: true,
  },
  {
    name: "unclosed container",
    input: ":::finding[Open]\nNever closed",
    keeps: ["Open", "Never closed"],
    warns: false,
  },
  { name: "unclosed code fence", input: "```js\nconst a = 1;", keeps: ["const a = 1;", "js"], warns: false },
  { name: "invalid page chip", input: "See :page[two] and :page[]", keeps: [":page[two]", ":page[]"], warns: true },
  { name: "comment without id", input: "A :comment[remark] here", keeps: ["remark"], warns: true },
  {
    name: "html",
    input: "<div>block</div>\n\nInline <b>bold</b>",
    keeps: ["<div>block</div>", "<b>bold</b>"],
    warns: false,
  },
  {
    name: "image",
    input: "![A western blot](https://x.y/blot.png)",
    keeps: ["A western blot", "https://x.y/blot.png"],
    warns: true,
  },
  { name: "link title", input: '[site](https://x.y "Title")', keeps: ["site", "https://x.y"], warns: true },
  { name: "headings out of range", input: "Intro\n\n# One\n\n#### Four", keeps: ["One", "Four"], warns: true },
  { name: "undefined footnote reference", input: "Text[^nope] here", keeps: ["[^nope]"], warns: false },
  { name: "unreferenced footnote", input: "Text\n\n[^lonely]: Forgotten note", keeps: ["Forgotten note"], warns: true },
  {
    name: "repeated definitions",
    input: "A[^1] [b][x]\n\n[^1]: First\n\n[^1]: Second\n\n[x]: /one\n[x]: /two",
    keeps: ["First", "Second", "/one", "/two"],
    warns: true,
  },
  { name: "unused link definition", input: "Text\n\n[ref]: https://x.y", keeps: ["https://x.y"], warns: true },
  {
    name: "finding with several blocks",
    input: ":::finding[T]{label=F1}\nOne.\n\n- two\n- three\n:::",
    keeps: ["One.", "two", "three"],
    warns: true,
  },
  {
    name: "quote with a label and a bad page",
    input: ":::quote[Lead]{page=x}\nBody\n:::",
    keeps: ["Lead", "Body"],
    warns: true,
  },
  {
    name: "figure with formatting and bad width",
    input: "::figure[A *b* :page[2]]{width=huge}",
    keeps: ["A b p. 2"],
    warns: true,
  },
  {
    name: "stray content in a table",
    input: ":::table\nloose text\n::td[cell]\n:::",
    keeps: ["loose text", "cell"],
    warns: true,
  },
  { name: "numbered checklist", input: "1. [x] Done thing", keeps: ["[x] Done thing"], warns: true },
  {
    name: "links the notes can't store",
    input: "[a]() [b](javascript:alert(1)) [c](<//evil.example>)",
    keeps: ["a", "b", "c"],
    warns: true,
  },
  {
    name: "pages out of range",
    input: "See :page[0], :page[3.5] and :page[999999]",
    keeps: [":page[0]", ":page[3.5]", ":page[999999]"],
    warns: true,
  },
  {
    name: "ids the notes can't store",
    input: ':::finding{id="bad id" label=F1 figures="ok-1 bad/2"}\nS\n:::\n\nA :comment[c]{id="x y"}',
    keeps: ["S", "c"],
    warns: true,
  },
  { name: "deep brackets", input: "[".repeat(200) + "x" + "]".repeat(200), keeps: ["x"], warns: false },
  { name: "ragged table", input: "| a |\n|---|\n| 1 | 2 | 3 |", keeps: ["1", "2", "3"], warns: false },
  {
    name: "lone delimiters",
    input: "** __ ~~ == ++ ` [ ] { } : :: ::: | > #",
    keeps: ["~~", "==", "++"],
    warns: false,
  },
];

describe("malformed and unsupported Markdown", () => {
  it.each(CASES)("$name: keeps the text", ({ input, keeps, warns }) => {
    const { doc, warnings } = markdownToDoc(input);
    const text = allText(doc);
    for (const piece of keeps) expect(text, JSON.stringify(doc)).toContain(piece);
    // Whatever is read can be saved: the server's validator accepts it.
    expect(() => parseNotesDoc(doc)).not.toThrow();
    if (warns) expect(warnings.length).toBeGreaterThan(0);
    else expect(warnings).toEqual([]);
    // Whatever was read writes back to a stable form.
    const canonical = docToMarkdown(doc);
    expect(docToMarkdown(markdownToDoc(canonical).doc)).toBe(canonical);
  });

  it("never throws on random bytes", () => {
    const r = random(7);
    for (let n = 0; n < 300; n++) {
      const input = Array.from({ length: r.int(0, 80) }, () => String.fromCharCode(r.int(0, 0x2fff))).join("");
      expect(() => docToMarkdown(markdownToDoc(input).doc)).not.toThrow();
    }
  });

  it("handles large documents", () => {
    const input = Array.from(
      { length: 2000 },
      (_, k) => `## Section ${k}\n\nParagraph *${k}* with [^${k}].\n\n[^${k}]: Note ${k}`,
    ).join("\n\n");
    const { doc, warnings } = markdownToDoc(input);
    expect(warnings).toEqual([]);
    expect(doc.content).toHaveLength(4000);
    // Under a second alone; the generous limit covers a busy machine (the PDF tests run in parallel).
  }, 30_000);
});
