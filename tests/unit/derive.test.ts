import { describe, expect, it } from "vitest";
import {
  b,
  code,
  doc,
  figure,
  finding,
  footnote,
  h2,
  h3,
  hr,
  ol,
  p,
  paperQuote,
  table,
  tasks,
  templateDoc,
} from "@/lib/notes/builders";
import { countWords, deriveNotes } from "@/lib/notes/derive";
import { asNotesDoc } from "@/lib/notes/schema";

describe("deriveNotes", () => {
  const sample = doc(
    h2("Paper details", "paper_details"),
    h2("Research question"),
    p("Which genes control ", code("PINK1"), " stability", footnote("See related work.", 3), "?"),
    paperQuote("PINK1 accumulation is the first committed step.", 2, "Introduction"),
    h2("Methods"),
    h3("Groups"),
    table(["Group", "Treatment"], [["Control", "DMSO"]]),
    h2("Key findings"),
    finding("F1", "New regulators", ["Knockout cut recruitment by half"], ["fig-1"]),
    finding("F2", "", [b("Neurons"), " too"]),
    h2("Limitations"),
    hr(),
    h2("Personal notes"),
    tasks([true, "Read Fig S4"]),
    h2("Figures & images"),
    figure("fig-1", "Bar chart", 7),
    h2("Tags", "tags"),
  );

  const derived = deriveNotes(sample);

  it("lists sections in order with filled/empty state", () => {
    expect(derived.sections.map((s) => [s.title, s.filled, s.auto])).toEqual([
      ["Paper details", true, "paper_details"],
      ["Research question", true, null],
      ["Methods", true, null],
      ["Key findings", true, null],
      ["Limitations", false, null], // a divider alone is not content
      ["Personal notes", true, null],
      ["Figures & images", true, null],
      ["Tags", true, "tags"],
    ]);
  });

  it("extracts findings with labels, summaries, positions and figures", () => {
    // toEqual ignores properties set to undefined, so the random node ids drop out.
    expect(derived.findings.map((f) => ({ ...f, nodeId: undefined }))).toEqual([
      {
        label: "F1",
        title: "New regulators",
        summary: "Knockout cut recruitment by half",
        position: 0,
        figureIds: ["fig-1"],
      },
      { label: "F2", title: "", summary: "Neurons too", position: 1, figureIds: [] },
    ]);
  });

  it("collects footnotes in document order", () => {
    expect(derived.footnotes.map((f) => [f.text, f.page])).toEqual([["See related work.", 3]]);
  });

  it("builds searchable plain text, excluding auto section titles", () => {
    expect(derived.plainText).toContain("Which genes control PINK1 stability?");
    expect(derived.plainText).toContain("PINK1 accumulation is the first committed step.");
    expect(derived.plainText).toContain("Control | DMSO");
    expect(derived.plainText).toContain("Bar chart");
    expect(derived.plainText).toContain("See related work.");
    expect(derived.plainText).not.toContain("Paper details");
    expect(derived.wordCount).toBe(countWords(derived.plainText));
  });

  it("treats a fresh template as all-empty except auto sections", () => {
    const t = deriveNotes(templateDoc(["Paper details", "Research question", "Methods", "Tags"]));
    expect(t.sections.map((s) => s.filled)).toEqual([true, false, false, true]);
    expect(t.wordCount).toBe(2 + 1); // "Research question" + "Methods"
  });

  it("handles lists nested in list items", () => {
    const nested = deriveNotes(doc(h2("A"), ol(["one"], ["two"])));
    expect(nested.sections[0]!.filled).toBe(true);
    expect(nested.plainText).toBe("A\none\ntwo");
  });
});

describe("countWords", () => {
  it("counts words with hyphens, apostrophes and numbers as single words", () => {
    expect(countWords("PINK1-dependent mitophagy isn't 10 µM CCCP")).toBe(6);
    expect(countWords("")).toBe(0);
  });
});

describe("asNotesDoc", () => {
  it("accepts documents and rejects other JSON", () => {
    expect(asNotesDoc({ type: "doc", content: [] })).toEqual({ type: "doc", content: [] });
    expect(asNotesDoc(null)).toEqual({ type: "doc", content: [] });
    expect(asNotesDoc({ type: "paragraph" })).toEqual({ type: "doc", content: [] });
  });
});

describe("deriveNotes: findings at any depth", () => {
  it("extracts findings inside quotes, lists and table cells, in document order", () => {
    const f = (label: string, title: string) => finding(label, title, [title.toLowerCase()]);
    const d = doc(
      f("F1", "Top"),
      { type: "blockquote", content: [f("F2", "Quoted")] },
      { type: "bulletList", content: [{ type: "listItem", content: [p("item"), f("F3", "Listed")] }] },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [{ type: "tableCell", attrs: { colspan: 1, rowspan: 1 }, content: [f("F4", "Cell")] }],
          },
        ],
      },
      f("F5", "Last"),
    );
    expect(deriveNotes(d).findings.map((x) => [x.label, x.title, x.position])).toEqual([
      ["F1", "Top", 0],
      ["F2", "Quoted", 1],
      ["F3", "Listed", 2],
      ["F4", "Cell", 3],
      ["F5", "Last", 4],
    ]);
  });
});
