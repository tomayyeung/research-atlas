import { describe, expect, it } from "vitest";
import { authorsToText, textToAuthors } from "@/lib/authors-text";
import {
  formatAuthorsShort,
  formatCitation,
  formatJournalVolume,
  formatModifiedShort,
  formatPages,
  formatPublished,
  shortCitation,
  sourceHost,
} from "@/lib/format";

const authors = [
  { given: "Jae-min", family: "Lee" },
  { given: "Ngozi", family: "Okafor" },
  { given: "Martin", family: "Brandt" },
  { given: "Rosa", family: "Castillo" },
  { given: "Yi", family: "Wu" },
];

describe("authors", () => {
  it("formats short author lists", () => {
    expect(formatAuthorsShort(authors)).toBe("Lee JM., Okafor N., Brandt M., Castillo R., et al.");
    expect(formatAuthorsShort(authors.slice(0, 2))).toBe("Lee JM., Okafor N.");
    expect(formatAuthorsShort([])).toBe("Unknown authors");
  });

  it("builds short citations", () => {
    expect(shortCitation(authors, 2023)).toBe("Lee et al. 2023");
    expect(shortCitation(authors.slice(0, 2), 2023)).toBe("Lee & Okafor 2023");
    expect(shortCitation(authors.slice(0, 1), null)).toBe("Lee");
  });

  it("round-trips the Family, Given text format", () => {
    const list = [
      { family: "van der Berg", given: "Anna" },
      { family: "Lee", given: "Jae-min" },
    ];
    expect(textToAuthors(authorsToText(list))).toEqual(list);
    expect(textToAuthors("Jane Q. Doe\n\nPlato")).toEqual([
      { given: "Jane Q.", family: "Doe" },
      { family: "Plato", given: null },
    ]);
  });
});

describe("dates and fields", () => {
  it("formats published dates by precision", () => {
    expect(formatPublished("2023-06-08")).toBe("8 Jun 2023");
    expect(formatPublished("2023-06-01", "month")).toBe("Jun 2023");
    expect(formatPublished("2023-01-01", "year")).toBe("2023");
    expect(formatPublished(null)).toBe("—");
  });

  it("formats the tile modified date relative to now", () => {
    const now = new Date(2026, 11, 10, 15, 0);
    expect(formatModifiedShort(new Date(2026, 11, 10, 10, 42).toISOString(), now)).toBe("Today 10:42");
    expect(formatModifiedShort(new Date(2026, 11, 2, 9, 0).toISOString(), now)).toBe("2 Dec");
    expect(formatModifiedShort(new Date(2025, 11, 2, 9, 0).toISOString(), now)).toBe("2 Dec 2025");
  });

  it("formats journal, pages and source host", () => {
    expect(formatJournalVolume("Cell", "186", "12")).toBe("Cell · 186(12)");
    expect(formatJournalVolume("eLife", "10", null)).toBe("eLife · 10");
    expect(formatPages("2541-2558")).toBe("2541–2558");
    expect(sourceHost("https://www.cell.com/cell/fulltext/x")).toBe("cell.com");
    expect(sourceHost("not a url")).toBeNull();
  });
});

describe("formatCitation", () => {
  it("produces an AMA-style citation", () => {
    expect(
      formatCitation({
        title: "Genome-wide CRISPR screens identify regulators of PINK1-dependent mitophagy",
        authors,
        journal: "Cell",
        volume: "186",
        issue: "12",
        pages: "2541–2558",
        publishedOn: "2023-06-08",
        doi: "10.1016/j.cell.2023.04.112",
        pmid: "37301234",
      }),
    ).toBe(
      "Lee JM, Okafor N, Brandt M, Castillo R, Wu Y. Genome-wide CRISPR screens identify regulators of PINK1-dependent mitophagy. Cell. 2023;186(12):2541-2558. doi:10.1016/j.cell.2023.04.112. PMID: 37301234",
    );
  });

  it("abbreviates long author lists", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ given: "A", family: `Author${i}` }));
    expect(
      formatCitation({
        title: "T",
        authors: many,
        journal: null,
        volume: null,
        issue: null,
        pages: null,
        publishedOn: null,
        doi: null,
        pmid: null,
      }),
    ).toBe("Author0 A, Author1 A, Author2 A, et al. T.");
  });
});
