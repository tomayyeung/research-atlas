import { describe, expect, it } from "vitest";
import {
  checkPaperDetails,
  detailsColumns,
  detailsToForm,
  duplicateMessage,
  EMPTY_DETAILS,
  followDoiLink,
  formToDetails,
  mergeFetched,
  publishedText,
  type DetailsForm,
  type PaperDetailsInput,
} from "@/lib/paper-details";

const base: PaperDetailsInput = { title: "PINK1 builds up on damaged mitochondria", authors: [] };

function ok(input: Partial<PaperDetailsInput>) {
  const result = checkPaperDetails({ ...base, ...input });
  if (!result.ok) throw new Error(`expected valid, got: ${result.error}`);
  return result.details;
}

function fails(input: Partial<PaperDetailsInput>) {
  const result = checkPaperDetails({ ...base, ...input });
  if (result.ok) throw new Error("expected a validation error");
  return result;
}

describe("paper details validation (createPaper and updatePaperDetails)", () => {
  it("trims every field and stores empty ones as null", () => {
    const d = ok({
      title: "  A title  ",
      journal: "  Cell ",
      volume: " ",
      issue: "",
      pages: undefined,
      doi: "   ",
      pmid: "",
      arxivId: null,
      sourceUrl: " ",
      publishedOn: "",
    });
    expect(d).toMatchObject({
      title: "A title",
      journal: "Cell",
      volume: null,
      issue: null,
      pages: null,
      doi: null,
      pmid: null,
      arxivId: null,
      sourceUrl: null,
      publishedOn: { on: null, precision: "day" },
    });
  });

  it("requires a title and limits it to 1000 characters", () => {
    expect(fails({ title: "   " })).toMatchObject({ field: "title", error: "A title is required." });
    expect(fails({ title: "x".repeat(1001) }).field).toBe("title");
    expect(fails({ title: undefined as unknown as string }).field).toBe("title");
  });

  it("limits the other text fields like the database does", () => {
    expect(fails({ journal: "j".repeat(501) }).errors.journal).toMatch(/500 characters/);
    expect(fails({ volume: "1".repeat(51) }).field).toBe("volume");
    expect(fails({ issue: "1".repeat(51) }).field).toBe("issue");
    expect(fails({ pages: "1".repeat(51) }).field).toBe("pages");
    expect(fails({ sourceUrl: `https://example.com/${"a".repeat(2000)}` }).field).toBe("sourceUrl");
  });

  it("normalizes DOIs (doi.org links, doi: prefix, trailing punctuation, case) and rejects non-DOIs", () => {
    expect(ok({ doi: "https://doi.org/10.1016/J.CELL.2023.04.112." }).doi).toBe("10.1016/j.cell.2023.04.112");
    expect(ok({ doi: "doi:10.1038/s41556-022-00901-x" }).doi).toBe("10.1038/s41556-022-00901-x");
    expect(ok({ doi: "http://dx.doi.org/10.1126/science.adh1234" }).doi).toBe("10.1126/science.adh1234");
    expect(ok({ doi: "https://www.doi.org/10.1126/Science.ADH1234" }).doi).toBe("10.1126/science.adh1234");
    expect(fails({ doi: "not a doi" })).toMatchObject({ field: "doi" });
    expect(fails({ doi: "10.12/too-short-registrant" }).field).toBe("doi");
    expect(fails({ doi: `10.1000/${"x".repeat(300)}` }).errors.doi).toMatch(/300 characters/);
  });

  it("checks PMIDs are numbers of up to 10 digits", () => {
    expect(ok({ pmid: " 37301234 " }).pmid).toBe("37301234");
    expect(ok({ pmid: "PMID: 37301234" }).pmid).toBe("37301234");
    expect(fails({ pmid: "3730a" }).field).toBe("pmid");
    expect(fails({ pmid: "12345678901" }).field).toBe("pmid");
  });

  it("stores arXiv IDs without prefix or version, and rejects anything else", () => {
    expect(ok({ arxivId: "arXiv:2401.01234v2" }).arxivId).toBe("2401.01234");
    expect(ok({ arxivId: "q-bio.GN/0601001" }).arxivId).toBe("q-bio.GN/0601001");
    expect(fails({ arxivId: "2401" })).toMatchObject({ field: "arxivId", error: "Enter an arXiv ID like 2401.01234." });
  });

  it("accepts only http(s) source links", () => {
    expect(ok({ sourceUrl: " https://www.cell.com/cell/fulltext/S0092-8674(23)00412-3 " }).sourceUrl).toBe(
      "https://www.cell.com/cell/fulltext/S0092-8674(23)00412-3",
    );
    expect(fails({ sourceUrl: "ftp://example.com/paper.pdf" }).field).toBe("sourceUrl");
    expect(fails({ sourceUrl: "www.example.com" }).field).toBe("sourceUrl");
    expect(fails({ sourceUrl: "https://" }).field).toBe("sourceUrl");
  });

  it("reads the published date's precision from how much of it is given", () => {
    expect(ok({ publishedOn: "2023" }).publishedOn).toEqual({ on: "2023-01-01", precision: "year" });
    expect(ok({ publishedOn: "2023-06" }).publishedOn).toEqual({ on: "2023-06-01", precision: "month" });
    expect(ok({ publishedOn: " 2024-02-29 " }).publishedOn).toEqual({ on: "2024-02-29", precision: "day" });
    expect(fails({ publishedOn: "08/06/2023" }).errors.publishedOn).toMatch(/YYYY, YYYY-MM or YYYY-MM-DD/);
    expect(fails({ publishedOn: "2023-02-29" }).errors.publishedOn).toBe("That date doesn’t exist.");
    expect(fails({ publishedOn: "2023-13" }).field).toBe("publishedOn");
    expect(fails({ publishedOn: "0000" }).field).toBe("publishedOn");
  });

  it("drops empty author rows and limits name lengths", () => {
    const d = ok({
      authors: [{ family: " Lee ", given: "Jae-min" }, { family: " ", given: null }, { literal: "PINK1 Consortium" }],
    });
    expect(d.authors).toEqual([
      { family: "Lee", given: "Jae-min", literal: null },
      { family: null, given: null, literal: "PINK1 Consortium" },
    ]);
    expect(fails({ authors: [{ family: "x".repeat(201) }] })).toMatchObject({
      field: "authors",
      error: "Author names are limited to 200 characters.",
    });
  });

  it("reports the first problem, and one message per field", () => {
    const result = fails({ title: "", doi: "nope", pmid: "x" });
    expect(result.field).toBe("title");
    expect(result.error).toBe("A title is required.");
    expect(Object.keys(result.errors).sort()).toEqual(["doi", "pmid", "title"]);
  });
});

describe("paper details columns and messages", () => {
  it("maps to the papers columns, with the DOI's link when there is no source link", () => {
    const columns = detailsColumns(ok({ doi: "10.1016/j.cell.2023.04.112", publishedOn: "2023-06" }));
    expect(columns).toMatchObject({
      doi: "10.1016/j.cell.2023.04.112",
      published_on: "2023-06-01",
      published_precision: "month",
      source_url: "https://doi.org/10.1016/j.cell.2023.04.112",
    });
    expect(
      detailsColumns(ok({ doi: "10.1016/j.cell.2023.04.112", sourceUrl: "https://example.com/a" })).source_url,
    ).toBe("https://example.com/a");
    expect(detailsColumns(ok({})).source_url).toBeNull();
  });

  it("names the paper that already has the DOI or PMID", () => {
    expect(duplicateMessage("doi", "PINK1 builds up")).toBe("This DOI is already in your library: “PINK1 builds up”.");
    expect(duplicateMessage("pmid", "x".repeat(200))).toMatch(/^This PMID is already in your library: “x{119}…”\.$/);
  });
});

describe("paper details form", () => {
  const stored = {
    title: "PINK1 builds up",
    authors: [{ family: "Lee", given: "Jae-min" }, { literal: "PINK1 Consortium" }],
    journal: "Cell",
    volume: "186",
    issue: "12",
    pages: "2567-2582",
    publishedOn: "2023-06-01",
    publishedPrecision: "month" as const,
    doi: "10.1016/j.cell.2023.04.112",
    pmid: "37301234",
    arxivId: null,
    sourceUrl: null,
  };

  it("writes the date at its precision", () => {
    expect(publishedText("2023-01-01", "year")).toBe("2023");
    expect(publishedText("2023-06-01", "month")).toBe("2023-06");
    expect(publishedText("2023-06-08", "day")).toBe("2023-06-08");
    expect(publishedText(null, "day")).toBe("");
  });

  it("prefills from a paper and round-trips through validation unchanged", () => {
    const form = detailsToForm(stored, "https://fallback.example/");
    expect(form).toMatchObject({
      authorsText: "Lee, Jae-min\nPINK1 Consortium",
      publishedOn: "2023-06",
      arxivId: "",
      sourceUrl: "https://fallback.example/",
    });
    const d = ok(formToDetails({ ...form, sourceUrl: "" }));
    expect(d).toMatchObject({
      title: stored.title,
      journal: "Cell",
      publishedOn: { on: "2023-06-01", precision: "month" },
      doi: stored.doi,
      pmid: stored.pmid,
    });
  });

  it("keeps authors whose lines weren't changed exactly as saved (group names, lone given names)", () => {
    const authors = [
      { literal: "ENCODE Project Consortium" },
      { family: "Lee", given: "Jae-min" },
      { given: "Madonna", family: null },
    ];
    const form = detailsToForm({ ...stored, authors });
    expect(ok(formToDetails(form, authors)).authors).toEqual([
      { literal: "ENCODE Project Consortium", given: null, family: null },
      { family: "Lee", given: "Jae-min", literal: null },
      { given: "Madonna", family: null, literal: null },
    ]);
    // Without the saved list, the same text would turn the group into a person.
    expect(ok(formToDetails(form)).authors[0]).toMatchObject({ given: "ENCODE Project", family: "Consortium" });
    // Edited and new lines are read as usual; an unchanged line can move.
    const edited = { ...form, authorsText: "Okafor, Ngozi\nENCODE Project Consortium\nLee, J." };
    expect(ok(formToDetails(edited, authors)).authors).toEqual([
      { family: "Okafor", given: "Ngozi", literal: null },
      { literal: "ENCODE Project Consortium", given: null, family: null },
      { family: "Lee", given: "J.", literal: null },
    ]);
  });

  it("lets a doi.org source link follow a changed DOI, and leaves any other link alone", () => {
    const saved = "10.1016/j.cell.2023.04.112";
    const form: DetailsForm = { ...EMPTY_DETAILS, title: "t", doi: saved, sourceUrl: `https://doi.org/${saved}` };
    const fixed = "10.1016/j.cell.2023.04.113";
    expect(followDoiLink({ ...form, doi: fixed }, saved).sourceUrl).toBe(`https://doi.org/${fixed}`);
    expect(followDoiLink({ ...form, doi: `https://doi.org/${fixed.toUpperCase()}` }, saved).sourceUrl).toBe(
      `https://doi.org/${fixed}`,
    );
    expect(
      followDoiLink({ ...form, sourceUrl: `http://dx.doi.org/${saved.toUpperCase()}`, doi: fixed }, saved),
    ).toEqual({ ...form, doi: fixed, sourceUrl: `https://doi.org/${fixed}` });
    // Unchanged, removed or invalid DOIs, and links typed by hand, stay as they are.
    expect(followDoiLink(form, saved)).toEqual(form);
    expect(followDoiLink({ ...form, doi: "" }, saved).sourceUrl).toBe(form.sourceUrl);
    expect(followDoiLink({ ...form, doi: "not a doi" }, saved).sourceUrl).toBe(form.sourceUrl);
    const publisher = { ...form, doi: fixed, sourceUrl: "https://www.cell.com/cell/fulltext/S0092-8674(23)00412-3" };
    expect(followDoiLink(publisher, saved)).toEqual(publisher);
    expect(followDoiLink({ ...form, doi: fixed }, null).sourceUrl).toBe(form.sourceUrl);
  });

  it("merges a fetched record for the same paper, keeping fields it leaves empty", () => {
    const current: DetailsForm = { ...detailsToForm(stored), arxivId: "2401.01234" };
    const fetched: DetailsForm = { ...EMPTY_DETAILS, title: "PINK1 builds up (corrected)", doi: stored.doi };
    expect(mergeFetched(current, fetched)).toEqual({ ...current, title: "PINK1 builds up (corrected)" });
    // A hand-entered paper without identifiers takes the record over what was typed.
    const typed: DetailsForm = { ...EMPTY_DETAILS, title: "typed", journal: "Typed journal" };
    expect(mergeFetched(typed, { ...fetched, journal: "" })).toEqual({ ...fetched, journal: "Typed journal" });
  });

  it("replaces everything with a record for another paper", () => {
    const current = detailsToForm(stored);
    const other: DetailsForm = { ...EMPTY_DETAILS, title: "Another paper", doi: "10.1126/science.adh1234" };
    expect(mergeFetched(current, other)).toEqual(other);
  });
});
