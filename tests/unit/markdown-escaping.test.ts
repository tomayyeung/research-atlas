import { describe, expect, it } from "vitest";
import { doc, figure, finding, footnote, h2, p, paperQuote } from "@/lib/notes/builders";
import { docToMarkdown, markdownToDoc } from "@/lib/notes/markdown";
import { normalizeDoc } from "@/lib/notes/normalize";
import type { BlockNode, InlineNode, Mark, NotesDoc } from "@/lib/notes/schema";

/** Strings that collide with Markdown or dialect syntax in every position. */
// prettier-ignore
const TORTURE = [
  "*", "**", "***", "_", "__", "a_b_c", "snake_case_name", "`", "``", "```", "~", "~~", "~~~", "~5 µM", "=", "==",
  "a == b", "+", "++", "Ca2+", "Ca2++", "n = 3", "#", "# not a heading", "## x ##", "C#", ">", "> not a quote",
  "p < 0.05", "<", "<b>", "<http://x.y>", "|", "a | b", "[", "]", "[x]", "[ ] not a task", "[^1]",
  "[^1]: not a footnote", "[a]: /not-a-definition", "![not an image](x)", "[not a link](x)", "(", ")", "{", "}",
  "{#id}", ":", "::", ":::", ":::finding", "::empty", ":page[4]", ":br", ":comment[x]{#c}", ":code[x]", "10:30", "a:b",
  "note:page", "-", "- not a list", "--", "---", "-5 °C", "+ not a list", "1. not a list", "1) not a list", "99999. x",
  "2024.", "\\", "\\\\", "\\*", "C:\\path\\file", "\\[", "&", "&amp;", "&#32;", "&copy;", "AT&T", "!", "'", '"', "^",
  "$", "%", "@", "a@b.co", "http://example.com", "www.example.org", " leading", "trailing ", "  both  ", "\tTab",
  "tab\t", " ", "\u00a0nbsp\u00a0", "\u3000ideographic\u3000", "emoji 😀👩‍🔬🎉", "中文 日本語 한국어", "ünïcødé",
  "zero\u200bwidth", "RTL עברית", "∑ ≤ ≥ ± × ÷ → µ °", "*a*", "**a**", "_a_", "==a==", "++a++", "~~a~~", "`a`",
  "a*b*c", "*_*_",
];

function textDoc(make: (value: string) => BlockNode): (value: string) => NotesDoc {
  return (value) => doc(make(value));
}

const marked = (value: string, ...types: Mark["type"][]): InlineNode => ({
  type: "text",
  text: value,
  marks: types.map((type) =>
    type === "link"
      ? { type, attrs: { href: "https://example.com" } }
      : type === "comment"
        ? { type, attrs: { id: "c1" } }
        : ({ type } as Mark),
  ),
});

const CONTEXTS: [string, (value: string) => NotesDoc][] = [
  ["paragraph", textDoc((v) => p(v))],
  ["paragraph between words", textDoc((v) => p("x", v, "y"))],
  ["after a hard break", textDoc((v) => p("x", { type: "hardBreak" }, v))],
  ["heading", textDoc((v) => h2(v))],
  ["bold", textDoc((v) => p("a", marked(v, "bold"), "b"))],
  ["italic next to bold", textDoc((v) => p(marked(v, "italic"), marked(v, "bold")))],
  ["all marks", textDoc((v) => p(marked(v, "bold", "italic", "underline", "strike", "highlight")))],
  ["inline code", textDoc((v) => p(marked(v, "code")))],
  ["link text", textDoc((v) => p(marked(v, "link")))],
  ["link code", textDoc((v) => p(marked(v, "link", "code")))],
  ["comment", textDoc((v) => p(marked(v, "comment")))],
  ["comment code", textDoc((v) => p(marked(v, "comment", "code")))],
  [
    "table cell",
    (v) => ({
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableHeader", content: [p(v)] },
                { type: "tableHeader", content: [p(marked(v, "code"))] },
              ],
            },
          ],
        },
      ],
    }),
  ],
  ["list item", textDoc((v) => ({ type: "bulletList", content: [{ type: "listItem", content: [p(v)] }] }))],
  [
    "task item",
    textDoc((v) => ({ type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [p(v)] }] })),
  ],
  [
    "ordered item",
    textDoc((v) => ({ type: "orderedList", attrs: { start: 1 }, content: [{ type: "listItem", content: [p(v)] }] })),
  ],
  ["block quote", textDoc((v) => ({ type: "blockquote", content: [p(v)] }))],
  ["paper quote section", textDoc((v) => paperQuote(v, 1, v))],
  ["figure caption", textDoc((v) => figure("fig-image-1", v, 3))],
  // Labels are at most 20 characters and code languages 50 (see validate.ts).
  ["finding title and label", (v) => doc(finding(Array.from(v).slice(0, 10).join(""), v, [v], ["fig-image-1"]))],
  ["footnote text", textDoc((v) => p("x", footnote(v), footnote(v, 2)))],
  [
    "code block",
    textDoc((v) => ({
      type: "codeBlock",
      attrs: { language: v.trim().slice(0, 50) || null },
      content: [{ type: "text", text: `${v}\n${v}` }],
    })),
  ],
];

describe("escaping: any text survives in any position", () => {
  it.each(CONTEXTS)("%s", (_, make) => {
    for (const value of TORTURE) {
      const input = make(value);
      const markdown = docToMarkdown(input);
      const parsed = markdownToDoc(markdown, { previous: input });
      expect(parsed.doc, `${JSON.stringify(value)} →\n${markdown}`).toEqual(normalizeDoc(input));
      expect(parsed.warnings, markdown).toEqual([]);
    }
  });

  it("survives every printable ASCII character in one string", () => {
    const ascii = Array.from({ length: 95 }, (_, k) => String.fromCharCode(32 + k)).join("");
    for (const [, make] of CONTEXTS) {
      const input = make(ascii);
      expect(markdownToDoc(docToMarkdown(input), { previous: input }).doc).toEqual(normalizeDoc(input));
    }
  });

  it("keeps ordinary prose readable", () => {
    expect(
      docToMarkdown(doc(p("Cells (n = 3) grew ~2× faster at 10:30, p < 0.05; Ca2+ rose 5–10 µM. See e.g. Fig. 2."))),
    ).toBe("Cells (n = 3) grew ~2× faster at 10:30, p < 0.05; Ca2+ rose 5–10 µM. See e.g. Fig. 2.\n");
    expect(docToMarkdown(doc(p("snake_case and C:\\path")))).toBe("snake_case and C:\\\\path\n");
  });

  it("escapes syntax at the start of a line", () => {
    expect(docToMarkdown(doc(p("# a"), p("- b"), p("1. c"), p("> d"), p("+ e"), p("::empty")))).toBe(
      "\\# a\n\n\\- b\n\n1\\. c\n\n\\> d\n\n\\+ e\n\n\\::empty\n",
    );
  });

  it("encodes whitespace Markdown would strip and keeps flanking intact", () => {
    expect(docToMarkdown(doc(p(" padded ")))).toBe("&#32;padded&#32;\n");
    expect(docToMarkdown(doc(p(marked(" spaced ", "bold"))))).toBe("**&#32;spaced&#32;**\n");
    expect(docToMarkdown(doc(p(marked('"q"', "bold"), "s")))).toBe('**"q"**&#115;\n');
  });

  it("normalizes line feeds in text to hard breaks", () => {
    const input = doc(p("a\nb"));
    expect(docToMarkdown(input)).toBe("a\\\nb\n");
    expect(markdownToDoc(docToMarkdown(input)).doc).toEqual(doc(p("a", { type: "hardBreak" }, "b")));
  });
});
