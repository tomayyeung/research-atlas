/**
 * Notes from before 2026-12-24 had "Paper details" and "Tags" headings marked `auto`. Reading a
 * stored document drops them when nothing is written under them, and keeps them as ordinary
 * sections when something is (see src/lib/notes/legacy.ts and migration
 * 20261224000000_remove_auto_sections).
 */
import { describe, expect, it } from "vitest";
import { doc, h2, h3, hr, p } from "@/lib/notes/builders";
import { deriveNotes } from "@/lib/notes/derive";
import { dropAutoSections } from "@/lib/notes/legacy";
import { docToMarkdown } from "@/lib/notes/markdown";
import { normalizeDoc } from "@/lib/notes/normalize";
import { asNotesDoc, type BlockNode } from "@/lib/notes/schema";
import { parseNotesDoc } from "@/lib/notes/validate";

function legacyH2(title: string, auto: "paper_details" | "tags"): BlockNode {
  const heading = h2(title);
  return { ...heading, attrs: { ...heading.attrs, auto } } as BlockNode;
}

const titles = (blocks: BlockNode[]) =>
  blocks.map((n) =>
    n.type === "heading" ? `${n.attrs.level}:${n.content?.[0]?.type === "text" ? n.content[0].text : ""}` : n.type,
  );

describe("dropAutoSections", () => {
  it("drops auto sections with nothing written under them", () => {
    const out = dropAutoSections(
      doc(
        legacyH2("Paper details", "paper_details"),
        p(),
        h2("Methods"),
        p("CRISPR."),
        legacyH2("Tags", "tags"),
        p(" "),
      ),
    );
    expect(titles(out.content)).toEqual(["2:Methods", "paragraph"]);
  });

  it("keeps an auto section with writing under it as an ordinary section", () => {
    const out = dropAutoSections(
      doc(legacyH2("Paper details", "paper_details"), p("Read for journal club."), legacyH2("Tags", "tags"), hr()),
    );
    expect(titles(out.content)).toEqual(["2:Paper details", "paragraph", "2:Tags", "horizontalRule"]);
    for (const node of out.content) if (node.type === "heading") expect(node.attrs).not.toHaveProperty("auto");
  });

  it("treats a subheading as writing, and leaves other headings and documents alone", () => {
    const out = dropAutoSections(doc(legacyH2("Tags", "tags"), h3("Lab"), p()));
    expect(titles(out.content)).toEqual(["2:Tags", "3:Lab", "paragraph"]);
    const plain = doc(h2("Methods"), p("Text"));
    expect(dropAutoSections(plain)).toBe(plain);
  });

  it("is applied wherever a stored document is read", () => {
    const stored = doc(legacyH2("Paper details", "paper_details"), h2("Methods"), p("Text"), legacyH2("Tags", "tags"));
    const expected = ["2:Methods", "paragraph"];
    expect(titles(asNotesDoc(JSON.parse(JSON.stringify(stored))).content)).toEqual(expected);
    expect(titles(parseNotesDoc(JSON.parse(JSON.stringify(stored))).content)).toEqual(expected);
    expect(titles(normalizeDoc(stored).content)).toEqual(expected);
    expect(docToMarkdown(stored)).not.toContain("Tags");
    expect(deriveNotes(asNotesDoc(stored)).sections.map((s) => [s.title, s.filled])).toEqual([["Methods", true]]);
  });
});
