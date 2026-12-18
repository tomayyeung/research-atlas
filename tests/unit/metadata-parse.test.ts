import { describe, expect, it } from "vitest";
import { parseArxivFeed, splitName } from "@/lib/metadata/arxiv";
import { parseCrossrefWork } from "@/lib/metadata/crossref";
import { parsePubmedAuthor, parsePubmedDate, parsePubmedSummary } from "@/lib/metadata/pubmed";
import { cleanText, dateFromParts } from "@/lib/metadata/types";

describe("Crossref", () => {
  it("maps a /works message", () => {
    const meta = parseCrossrefWork({
      DOI: "10.1016/J.CELL.2023.04.112",
      URL: "https://doi.org/10.1016/j.cell.2023.04.112",
      title: ["Genome-wide <i>CRISPR</i> screens identify regulators of PINK1-dependent mitophagy"],
      author: [
        { given: "Jae-min", family: "Lee" },
        { given: "Ngozi", family: "Okafor" },
        { name: "The Mitophagy Consortium" },
      ],
      "container-title": ["Cell"],
      volume: "186",
      issue: "12",
      page: "2541-2558",
      published: { "date-parts": [[2023, 6, 8]] },
      resource: { primary: { URL: "https://www.cell.com/cell/fulltext/S0092-8674(23)00412-2" } },
    });

    expect(meta).toEqual({
      title: "Genome-wide CRISPR screens identify regulators of PINK1-dependent mitophagy",
      authors: [
        { given: "Jae-min", family: "Lee" },
        { given: "Ngozi", family: "Okafor" },
        { literal: "The Mitophagy Consortium" },
      ],
      journal: "Cell",
      volume: "186",
      issue: "12",
      pages: "2541–2558",
      publishedOn: "2023-06-08",
      publishedPrecision: "day",
      doi: "10.1016/j.cell.2023.04.112",
      pmid: null,
      arxivId: null,
      sourceUrl: "https://www.cell.com/cell/fulltext/S0092-8674(23)00412-2",
    });
  });

  it("falls back through date fields and handles year-only dates", () => {
    const meta = parseCrossrefWork({ title: ["X"], issued: { "date-parts": [[2021]] } });
    expect(meta.publishedOn).toBe("2021-01-01");
    expect(meta.publishedPrecision).toBe("year");
    expect(meta.journal).toBeNull();
  });
});

describe("PubMed", () => {
  it("parses author names in 'Family Initials' form", () => {
    expect(parsePubmedAuthor("Lee J")).toEqual({ family: "Lee", given: "J" });
    expect(parsePubmedAuthor("van der Berg AB")).toEqual({ family: "van der Berg", given: "A B" });
    expect(parsePubmedAuthor("Mitophagy Consortium")).toEqual({ literal: "Mitophagy Consortium" });
  });

  it("parses PubMed dates of varying precision", () => {
    expect(parsePubmedDate("2023 Jun 8")).toEqual({ publishedOn: "2023-06-08", publishedPrecision: "day" });
    expect(parsePubmedDate("2023 Jun")).toEqual({ publishedOn: "2023-06-01", publishedPrecision: "month" });
    expect(parsePubmedDate("2023 Spring")).toEqual({ publishedOn: "2023-01-01", publishedPrecision: "year" });
  });

  it("maps an esummary record", () => {
    const meta = parsePubmedSummary({
      uid: "37301234",
      title: "Genome-wide CRISPR screens identify regulators of PINK1-dependent mitophagy.",
      authors: [
        { name: "Lee J", authtype: "Author" },
        { name: "Okafor N", authtype: "Author" },
        { name: "Some Group", authtype: "CollectiveName" },
      ],
      source: "Cell",
      volume: "186",
      issue: "12",
      pages: "2541-2558",
      pubdate: "2023 Jun 8",
      articleids: [
        { idtype: "pubmed", value: "37301234" },
        { idtype: "doi", value: "10.1016/j.cell.2023.04.112" },
      ],
    });
    expect(meta.title).toBe("Genome-wide CRISPR screens identify regulators of PINK1-dependent mitophagy");
    expect(meta.authors).toEqual([
      { family: "Lee", given: "J" },
      { family: "Okafor", given: "N" },
    ]);
    expect(meta.doi).toBe("10.1016/j.cell.2023.04.112");
    expect(meta.pmid).toBe("37301234");
    expect(meta.pages).toBe("2541–2558");
    expect(meta.sourceUrl).toBe("https://pubmed.ncbi.nlm.nih.gov/37301234/");
  });
});

describe("arXiv", () => {
  const feed = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2401.01234v2</id>
    <published>2024-01-03T18:00:00Z</published>
    <title>Learning   protein
      dynamics from cryo-EM</title>
    <author><name>Jane Q. Doe</name></author>
    <author><name>Kenji Fujimoto</name></author>
    <arxiv:doi>10.1000/EXAMPLE.1</arxiv:doi>
    <link href="http://arxiv.org/abs/2401.01234v2" rel="alternate" type="text/html"/>
    <link title="pdf" href="http://arxiv.org/pdf/2401.01234v2" rel="related" type="application/pdf"/>
  </entry>
</feed>`;

  it("parses the first Atom entry", () => {
    const meta = parseArxivFeed(feed);
    expect(meta).not.toBeNull();
    expect(meta!.title).toBe("Learning protein dynamics from cryo-EM");
    expect(meta!.authors).toEqual([
      { given: "Jane Q.", family: "Doe" },
      { given: "Kenji", family: "Fujimoto" },
    ]);
    expect(meta!.arxivId).toBe("2401.01234");
    expect(meta!.publishedOn).toBe("2024-01-03");
    expect(meta!.doi).toBe("10.1000/example.1");
    expect(meta!.journal).toBe("arXiv");
    expect(meta!.sourceUrl).toBe("http://arxiv.org/abs/2401.01234v2");
  });

  it("returns null for an empty or error feed", () => {
    expect(parseArxivFeed(`<feed xmlns="http://www.w3.org/2005/Atom"></feed>`)).toBeNull();
    expect(
      parseArxivFeed(`<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Error</title></entry></feed>`),
    ).toBeNull();
  });

  it("splits names on the last space", () => {
    expect(splitName("Madonna")).toEqual({ family: "Madonna", given: null });
  });
});

describe("helpers", () => {
  it("cleans markup and entities", () => {
    expect(cleanText("  CO<sub>2</sub> &amp; <b>you</b>\n ")).toBe("CO2 & you");
  });

  it("validates date parts", () => {
    expect(dateFromParts([2023, 13, 1]).publishedPrecision).toBe("year");
    expect(dateFromParts([2023, 2, 40])).toEqual({ publishedOn: "2023-02-01", publishedPrecision: "month" });
    expect(dateFromParts([12]).publishedOn).toBeNull();
  });
});
