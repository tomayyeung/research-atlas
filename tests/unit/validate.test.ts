import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import {
  b,
  blankDoc,
  blockquote,
  code,
  doc,
  figure,
  finding,
  footnote,
  h2,
  h3,
  hr,
  i,
  link,
  ol,
  p,
  pageChip,
  paperQuote,
  table,
  tasks,
  templateDoc,
  text,
  ul,
} from "@/lib/notes/builders";
import type { BlockNode, NotesDoc } from "@/lib/notes/schema";
import * as limits from "@/lib/notes/limits";
import { checkNotesDoc, isSafeHref, MAX_DOC_BYTES, parseNotesDoc } from "@/lib/notes/validate";

/** One of everything the contract allows. */
function kitchenSink(): NotesDoc {
  return doc(
    h2("Paper details", "paper_details"),
    h2("Research question"),
    p(
      "Plain ",
      b("bold"),
      " ",
      i("italic"),
      " ",
      code("code"),
      " ",
      text("all", "underline", "strike", "highlight"),
      " ",
      link("site", "https://example.org/a?b=c#d"),
      { type: "hardBreak" },
      pageChip(4),
      footnote("A footnote", 7),
      footnote("No page"),
    ),
    {
      type: "paragraph",
      content: [{ type: "text", text: "commented", marks: [{ type: "comment", attrs: { id: "c1" } }] }],
    },
    { type: "paragraph" },
    h3("Sub"),
    ul(["one"], ["two"]),
    ol(["first"], ["second"]),
    { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [p("third")] }] },
    tasks([true, "done"], [false, "todo"]),
    blockquote("quoted"),
    paperQuote("From the paper", 2, "Results", "4f1c2b8e-1111-4222-8333-444455556666"),
    paperQuote("No page", null, null),
    { type: "codeBlock", attrs: { language: "python" }, content: [{ type: "text", text: "print(1)" }] },
    { type: "codeBlock" },
    hr(),
    table(["A", "B"], [["1", "2"]]),
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [{ type: "tableCell", attrs: { colspan: 2, rowspan: 1 }, content: [p("wide"), ul(["in cell"])] }],
        },
      ],
    },
    figure("4f1c2b8e-1111-4222-8333-444455556666", "Caption", 3, "half"),
    figure(null, "", null),
    finding("F1", "Title", ["Summary with ", pageChip(5)], ["4f1c2b8e-1111-4222-8333-444455556666"]),
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [p("outer"), { type: "bulletList", content: [{ type: "listItem", content: [p("inner")] }] }],
        },
      ],
    },
  );
}

/** Copy a doc and change it, for negative cases. */
function mutate(change: (blocks: BlockNode[]) => void): unknown {
  const copy = structuredClone(kitchenSink());
  change(copy.content);
  return copy;
}

const rejects = (value: unknown) => expect(() => parseNotesDoc(value)).toThrow(ZodError);

describe("parseNotesDoc: valid documents", () => {
  it("accepts every node and mark in the contract, unchanged", () => {
    const sample = kitchenSink();
    expect(parseNotesDoc(sample)).toEqual(sample);
  });

  it("accepts template, blank and empty documents", () => {
    for (const value of [templateDoc(["Paper details", "Methods", "Tags"]), blankDoc(), doc()]) {
      expect(parseNotesDoc(value)).toEqual(value);
    }
  });

  it("is idempotent", () => {
    const once = parseNotesDoc(kitchenSink());
    expect(parseNotesDoc(once)).toEqual(once);
  });
});

describe("parseNotesDoc: Tiptap defaults outside the contract are dropped", () => {
  it("drops link target/rel/class/title", () => {
    const value = doc({
      type: "paragraph",
      content: [
        {
          type: "text",
          text: "x",
          marks: [
            {
              type: "link",
              attrs: { href: "https://a.b", target: "_blank", rel: "noopener", class: null, title: null },
            } as never,
          ],
        },
      ],
    });
    const parsed = parseNotesDoc(value);
    expect(parsed).toEqual(doc({ type: "paragraph", content: [link("x", "https://a.b")] }));
  });

  it("drops table column widths and the ordered-list type", () => {
    const value = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [{ type: "tableHeader", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p("h")] }],
            },
          ],
        },
        { type: "orderedList", attrs: { start: 1, type: null }, content: [{ type: "listItem", content: [p("i")] }] },
      ],
    };
    const parsed = parseNotesDoc(value);
    expect(parsed.content[0]).toEqual({
      type: "table",
      content: [
        { type: "tableRow", content: [{ type: "tableHeader", attrs: { colspan: 1, rowspan: 1 }, content: [p("h")] }] },
      ],
    });
    expect(parsed.content[1]).toEqual({
      type: "orderedList",
      attrs: { start: 1 },
      content: [{ type: "listItem", content: [p("i")] }],
    });
  });

  it("drops marks on inline atoms", () => {
    const bold = [{ type: "bold" }];
    const value = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "hardBreak", marks: bold },
            { type: "pageChip", attrs: { page: 2 }, marks: bold },
            { type: "footnote", attrs: { id: "fn_1", text: "t", page: null }, marks: bold },
          ],
        },
      ],
    };
    expect(parseNotesDoc(value)).toEqual(
      doc({
        type: "paragraph",
        content: [
          { type: "hardBreak" },
          pageChip(2),
          { type: "footnote", attrs: { id: "fn_1", text: "t", page: null } },
        ],
      }),
    );
  });

  it("removes NUL characters, which Postgres can't store", () => {
    const parsed = parseNotesDoc(doc(p("a\u0000b")));
    expect(parsed).toEqual(doc(p("ab")));
    rejects(doc(p("\u0000")));
  });
});

describe("parseNotesDoc: rejects", () => {
  it("anything that isn't a doc", () => {
    for (const value of [null, undefined, "doc", [], {}, { type: "doc" }, { type: "paragraph", content: [] }])
      rejects(value);
  });

  it("unknown node types, marks and keys", () => {
    rejects(mutate((c) => c.push({ type: "image", attrs: { src: "x" } } as never)));
    rejects(mutate((c) => c.push({ type: "heading", attrs: { level: 1, id: "h1" }, content: [] } as never)));
    rejects(
      doc({ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "superscript" }] }] } as never),
    );
    rejects(doc({ type: "paragraph", content: [{ type: "mention", attrs: { id: "x" } }] } as never));
    rejects(doc({ type: "paragraph", style: "color:red" } as never));
    rejects({ ...doc(), extra: true });
    rejects(doc({ type: "horizontalRule", attrs: {} } as never));
  });

  it("missing required attributes", () => {
    rejects(doc({ type: "figure", attrs: { id: "f1", figureId: null, caption: "" } } as never));
    rejects(doc({ type: "paperQuote", attrs: { page: 1 }, content: [] } as never));
    rejects(doc({ type: "taskList", content: [{ type: "taskItem", attrs: {}, content: [] }] } as never));
  });

  it("unsafe ids", () => {
    rejects(mutate((c) => c.push(h2("x"), { ...h2("y"), attrs: { level: 2, id: "has space" } })));
    rejects(mutate((c) => c.push({ ...h2("y"), attrs: { level: 2, id: "" } })));
    rejects(mutate((c) => c.push({ ...h2("y"), attrs: { level: 2, id: "x".repeat(65) } })));
    rejects(mutate((c) => c.push({ ...h2("y"), attrs: { level: 2, id: "<script>" } })));
    rejects(doc(finding("F1", "t", [], ["../../etc"])));
    rejects(doc(figure("a/b", "c")));
  });

  it("out-of-range pages and numbers", () => {
    for (const page of [0, -1, 1.5, 100_001, Number.NaN]) rejects(doc(p(pageChip(page))));
    rejects(doc(paperQuote("q", 0, null)));
  });

  it("clamps a numbered list's start instead of refusing it", () => {
    const list = (start: number) => ({ type: "orderedList", attrs: { start }, content: [] }) as never;
    expect(parseNotesDoc(doc(list(-1))).content[0]).toMatchObject({ attrs: { start: 0 } });
    expect(parseNotesDoc(doc(list(2_000_000))).content[0]).toMatchObject({ attrs: { start: 1_000_000 } });
  });

  it("over-long strings", () => {
    rejects(doc(finding("F".repeat(21), "t", [])));
    rejects(doc(finding("F1", "t".repeat(501), [])));
    rejects(doc(figure(null, "c".repeat(2001))));
    rejects(doc(p(footnote("n".repeat(5001)))));
  });

  it("empty text nodes", () => {
    rejects(doc({ type: "paragraph", content: [{ type: "text", text: "" }] }));
  });

  it("unsafe links", () => {
    for (const href of [
      "javascript:alert(1)",
      " javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "java\tscript:x",
      "data:text/html,x",
      "vbscript:x",
      "file:///etc/passwd",
      "",
    ]) {
      rejects(doc(p(link("x", href))));
    }
  });

  it("documents nested too deeply, without overflowing the stack", () => {
    let node: BlockNode = p("deep");
    for (let level = 0; level < 5000; level++) node = { type: "blockquote", content: [node] };
    rejects(doc(node));
  });

  it("documents larger than about 1 MB", () => {
    const chunk = "x".repeat(10_000);
    const big = doc(...Array.from({ length: Math.ceil(MAX_DOC_BYTES / chunk.length) + 1 }, () => p(chunk)));
    rejects(big);
    // Multi-byte characters count as their UTF-8 size.
    const wide = doc(...Array.from({ length: 40 }, () => p("é".repeat(15_000))));
    rejects(wide);
  });

  it("reports the problem's location", () => {
    try {
      parseNotesDoc(doc(p("ok"), p(pageChip(0))));
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ZodError);
      expect((err as ZodError).issues[0]!.path).toEqual(["content", 1, "content", 0, "attrs", "page"]);
    }
  });
});

describe("isSafeHref", () => {
  it.each([
    "https://example.org",
    "http://example.org/path?q=1#x",
    "HTTPS://EXAMPLE.ORG",
    "mailto:someone@example.org",
    "#section",
    "/papers/1",
    "./relative",
    "?q=1",
    "https://example.org/a%20b",
  ])("allows %s", (href) => expect(isSafeHref(href)).toBe(true));

  it.each([
    "javascript:alert(1)",
    "data:text/html;base64,xx",
    "blob:https://x",
    "ftp://example.org",
    " https://example.org",
    "https://example.org\n",
    "java\nscript:alert(1)",
    "https://example.org/a b",
    "//example.org/protocol-relative",
    "/\\example.org",
    "",
    `https://example.org/${"a".repeat(2048)}`,
  ])("rejects %j", (href) => expect(isSafeHref(href)).toBe(false));
});

describe("checkNotesDoc: human reasons (shown in the save state)", () => {
  const reason = (value: unknown) => {
    const result = checkNotesDoc(value);
    return result.ok ? null : result.reason;
  };
  const d = (...content: unknown[]) => ({ type: "doc", content });

  it("names the block and the limit", () => {
    const fn = (text: string) => ({ type: "footnote", attrs: { id: "fn1", text, page: null } });
    expect(reason(d({ type: "paragraph", content: [fn("n".repeat(limits.MAX_FOOTNOTE_TEXT + 1))] }))).toBe(
      "a footnote is longer than 5,000 characters",
    );
    expect(
      reason(
        d({ type: "figure", attrs: { id: "f", figureId: null, caption: "c".repeat(2001), page: null, width: "full" } }),
      ),
    ).toBe("a figure caption is longer than 2,000 characters");
    expect(
      reason(
        d({
          type: "blockquote",
          content: [{ type: "finding", attrs: { id: "x", label: "F1", title: "t".repeat(501), figureIds: [] } }],
        }),
      ),
    ).toBe("a finding title is longer than 500 characters");
    expect(reason(d({ type: "paragraph", content: [{ type: "pageChip", attrs: { page: 0 } }] }))).toBe(
      "a page number is outside 1–100,000",
    );
    expect(reason(d({ type: "mystery" }))).toMatch(/isn’t a kind of block/);
    expect(
      reason({
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "x".repeat(1_000_001) }] }],
      }),
    ).toMatch(/too large|longer than/);
  });

  it("explains a refused link", () => {
    const linked = (href: string) =>
      d({ type: "paragraph", content: [{ type: "text", text: "a", marks: [{ type: "link", attrs: { href } }] }] });
    expect(reason(linked("javascript:alert(1)"))).toMatch(/link address isn’t allowed/);
    expect(reason(linked(`https://x.y/${"a".repeat(2048)}`))).toMatch(/2,048/);
  });
});

describe("parseNotesDoc: tolerant of ordinary editor input", () => {
  it("trims spaces around a pasted href", () => {
    const parsed = parseNotesDoc(
      doc({
        type: "paragraph",
        content: [
          { type: "text", text: "a", marks: [{ type: "link", attrs: { href: " https://example.com/paper " } }] },
        ],
      } as never),
    );
    expect(JSON.stringify(parsed)).toContain('"href":"https://example.com/paper"');
    rejects(
      doc({
        type: "paragraph",
        content: [{ type: "text", text: "a", marks: [{ type: "link", attrs: { href: "https://exa mple.com" } }] }],
      } as never),
    );
  });

  it("replaces lone surrogates (Postgres can't store them)", () => {
    const parsed = parseNotesDoc(doc(p("a\uD800b", footnote("x\uDC00"))));
    expect(JSON.stringify(parsed)).not.toMatch(/\\ud[89ab]/i);
    expect(JSON.stringify(parsed)).toContain("a\uFFFDb");
  });
});

describe("limits", () => {
  it("clampText never splits a surrogate pair", () => {
    expect(limits.clampText("ab😀", 3)).toBe("ab");
    expect(limits.clampText("ab😀", 4)).toBe("ab😀");
    expect(limits.clampText("a\uD800", 5)).toBe("a\uFFFD");
  });

  it("clampInt clamps and falls back", () => {
    expect(limits.clampInt(5, 1, 3, 1)).toBe(3);
    expect(limits.clampInt(-2, 0, 3, 1)).toBe(0);
    expect(limits.clampInt("x", 0, 3, 1)).toBe(1);
    expect(limits.clampInt(2.7, 0, 3, 1)).toBe(2);
  });
});
