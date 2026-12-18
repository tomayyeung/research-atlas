/**
 * Every notes document the seed script creates must pass validation (otherwise the demo account's
 * notes couldn't be saved from the editor).
 */
import { describe, expect, it } from "vitest";
import { deriveNotes } from "@/lib/notes/derive";
import { parseNotesDoc } from "@/lib/notes/validate";
import { seedDocs } from "./seed-docs";

const docs = seedDocs();

describe("seed documents", () => {
  it("loads the seed table", () => {
    expect(docs.length).toBeGreaterThanOrEqual(10);
  });

  it.each(docs.map((d) => [d.title.slice(0, 60), d.doc] as const))("%s… is valid and unchanged", (_, doc) => {
    expect(parseNotesDoc(doc)).toEqual(doc);
  });

  it("include findings that fit the findings table", () => {
    const findings = docs.flatMap((d) => deriveNotes(d.doc).findings);
    expect(findings.length).toBeGreaterThan(0);
    for (const f of findings) expect(f.label.length).toBeLessThanOrEqual(20);
  });
});
