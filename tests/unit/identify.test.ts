import { describe, expect, it } from "vitest";
import { cleanDoi, extractDoi, formatPii, normalizeDoi, parseIdentifier } from "@/lib/metadata/identify";

describe("parseIdentifier", () => {
  it.each([
    ["10.1016/j.cell.2023.04.112", { kind: "doi", value: "10.1016/j.cell.2023.04.112" }],
    ["doi:10.1038/S41586-024-07211-X", { kind: "doi", value: "10.1038/s41586-024-07211-x" }],
    ["https://doi.org/10.7554/eLife.68213", { kind: "doi", value: "10.7554/elife.68213" }],
    ["https://dx.doi.org/10.1083/jcb.202203045", { kind: "doi", value: "10.1083/jcb.202203045" }],
    [
      "https://onlinelibrary.wiley.com/doi/full/10.1002/anie.202301234",
      { kind: "doi", value: "10.1002/anie.202301234" },
    ],
    ["see 10.1000/xyz123.", { kind: "doi", value: "10.1000/xyz123" }],
  ])("detects DOI %s", (input, expected) => {
    expect(parseIdentifier(input)).toEqual(expected);
  });

  it.each([
    ["37301234", { kind: "pmid", value: "37301234" }],
    ["PMID: 37301234", { kind: "pmid", value: "37301234" }],
    ["https://pubmed.ncbi.nlm.nih.gov/37301234/", { kind: "pmid", value: "37301234" }],
    ["https://www.ncbi.nlm.nih.gov/pubmed/37301234", { kind: "pmid", value: "37301234" }],
  ])("detects PMID %s", (input, expected) => {
    expect(parseIdentifier(input)).toEqual(expected);
  });

  it.each([
    ["2401.01234", { kind: "arxiv", value: "2401.01234" }],
    ["arXiv:2401.01234v2", { kind: "arxiv", value: "2401.01234" }],
    ["q-bio.GN/0601001", { kind: "arxiv", value: "q-bio.GN/0601001" }],
    ["https://arxiv.org/abs/2401.01234v3", { kind: "arxiv", value: "2401.01234" }],
    ["https://arxiv.org/pdf/2401.01234.pdf", { kind: "arxiv", value: "2401.01234" }],
  ])("detects arXiv ID %s", (input, expected) => {
    expect(parseIdentifier(input)).toEqual(expected);
  });

  it.each([
    [
      "https://www.biorxiv.org/content/10.1101/2020.03.22.002386v3.full",
      { kind: "doi", value: "10.1101/2020.03.22.002386" },
    ],
    [
      "https://www.biorxiv.org/content/10.1101/2020.03.22.002386v1.full.pdf+html",
      { kind: "doi", value: "10.1101/2020.03.22.002386" },
    ],
    [
      "https://www.medrxiv.org/content/10.1101/2020.04.14.20062463v2.full.pdf",
      { kind: "doi", value: "10.1101/2020.04.14.20062463" },
    ],
    [
      "https://www.biorxiv.org/content/10.1101/2020.03.22.002386v2.article-info",
      { kind: "doi", value: "10.1101/2020.03.22.002386" },
    ],
    ["https://www.biorxiv.org/content/10.1101/123456v1", { kind: "doi", value: "10.1101/123456" }],
    [
      "https://www.biorxiv.org/content/biorxiv/early/2020/03/23/2020.03.22.002386.full.pdf",
      { kind: "doi", value: "10.1101/2020.03.22.002386" },
    ],
    ["https://doi.org/10.1101/2020.03.22.002386v3", { kind: "doi", value: "10.1101/2020.03.22.002386" }],
    ["10.1101/2020.03.22.002386v2", { kind: "doi", value: "10.1101/2020.03.22.002386" }],
  ])("strips preprint version and format suffixes from %s", (input, expected) => {
    expect(parseIdentifier(input)).toEqual(expected);
  });

  it.each([
    [
      "https://link.springer.com/content/pdf/10.1007/s00401-020-02123-5.pdf",
      { kind: "doi", value: "10.1007/s00401-020-02123-5" },
    ],
    [
      "https://onlinelibrary.wiley.com/doi/10.1111/j.1365-2958.2006.05172.x/abstract",
      { kind: "doi", value: "10.1111/j.1365-2958.2006.05172.x" },
    ],
    [
      "https://www.frontiersin.org/articles/10.3389/fnins.2020.00123/full",
      { kind: "doi", value: "10.3389/fnins.2020.00123" },
    ],
    ["https://www.science.org/doi/10.1126/science.abc1234/", { kind: "doi", value: "10.1126/science.abc1234" }],
    [
      "https://link.springer.com/article/10.1007/s00401-020-02123-5/tables/1",
      { kind: "doi", value: "10.1007/s00401-020-02123-5" },
    ],
    [
      "https://www.tandfonline.com/doi/full/10.1080/14786435.2020.1234567?scroll=top&needAccess=true",
      { kind: "doi", value: "10.1080/14786435.2020.1234567" },
    ],
    [
      "https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0230416",
      { kind: "doi", value: "10.1371/journal.pone.0230416" },
    ],
    [
      "https://journals.plos.org/plosone/article/file?id=10.1371/journal.pone.0230416&type=printable",
      { kind: "doi", value: "10.1371/journal.pone.0230416" },
    ],
  ])("takes the DOI out of publisher link %s", (input, expected) => {
    expect(parseIdentifier(input)).toEqual(expected);
  });

  it.each([
    ["https://www.nature.com/articles/s41586-020-2649-2", { kind: "doi", value: "10.1038/s41586-020-2649-2" }],
    ["https://www.nature.com/articles/s41586-020-2649-2.pdf", { kind: "doi", value: "10.1038/s41586-020-2649-2" }],
    [
      "https://www.nature.com/articles/s41586-020-2649-2/figures/1",
      { kind: "doi", value: "10.1038/s41586-020-2649-2" },
    ],
    ["https://elifesciences.org/articles/83442", { kind: "doi", value: "10.7554/elife.83442" }],
    ["https://elifesciences.org/articles/83442/figures", { kind: "doi", value: "10.7554/elife.83442" }],
  ])("derives the DOI from %s", (input, expected) => {
    expect(parseIdentifier(input)).toEqual(expected);
  });

  it.each([
    ["PMC7759461", { kind: "pmcid", value: "PMC7759461" }],
    ["pmcid: pmc7759461", { kind: "pmcid", value: "PMC7759461" }],
    ["https://pmc.ncbi.nlm.nih.gov/articles/PMC7759461/", { kind: "pmcid", value: "PMC7759461" }],
    ["https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7759461/", { kind: "pmcid", value: "PMC7759461" }],
    [
      "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7759461/pdf/nihms-1654321.pdf",
      { kind: "pmcid", value: "PMC7759461" },
    ],
    ["https://europepmc.org/article/PMC/PMC7759461", { kind: "pmcid", value: "PMC7759461" }],
    ["https://europepmc.org/article/MED/32939066", { kind: "pmid", value: "32939066" }],
  ])("detects PubMed Central ID %s", (input, expected) => {
    expect(parseIdentifier(input)).toEqual(expected);
  });

  it.each([
    ["https://www.cell.com/cell/fulltext/S0092-8674(20)30229-4", { kind: "pii", value: "S0092867420302294" }],
    [
      "https://www.sciencedirect.com/science/article/pii/S0092867420302294",
      { kind: "pii", value: "S0092867420302294" },
    ],
    ["https://linkinghub.elsevier.com/retrieve/pii/S0092867420302294", { kind: "pii", value: "S0092867420302294" }],
    [
      "https://www.thelancet.com/journals/lancet/article/PIIS0140-6736(20)30183-5/fulltext",
      { kind: "pii", value: "S0140673620301835" },
    ],
    ["S0092-8674(20)30229-4", { kind: "pii", value: "S0092867420302294" }],
  ])("detects Elsevier PII %s", (input, expected) => {
    expect(parseIdentifier(input)).toEqual(expected);
  });

  it("prints a PII the way PubMed stores it", () => {
    expect(formatPii("S0092867420302294")).toBe("S0092-8674(20)30229-4");
    expect(formatPii("s014067362030183x")).toBe("S0140-6736(20)30183-X");
    expect(formatPii("not-a-pii")).toBe("not-a-pii");
  });

  it("looks arXiv DOIs up as arXiv IDs", () => {
    expect(parseIdentifier("10.48550/arXiv.2103.00020")).toEqual({ kind: "arxiv", value: "2103.00020" });
    expect(parseIdentifier("https://doi.org/10.48550/arXiv.2103.00020")).toEqual({
      kind: "arxiv",
      value: "2103.00020",
    });
  });

  it("doesn't throw on malformed percent-escapes", () => {
    expect(parseIdentifier("https://example.org/doi/10.1000/abc%zz")).toEqual({
      kind: "doi",
      value: "10.1000/abc%zz",
    });
    expect(() => normalizeDoi("10.1000/%E0%A4%A")).not.toThrow();
  });

  it("keeps other URLs as URLs", () => {
    expect(parseIdentifier("https://www.example.org/article/123")).toEqual({
      kind: "url",
      value: "https://www.example.org/article/123",
    });
  });

  it("rejects empty and unrecognized input", () => {
    expect(parseIdentifier("   ")).toBeNull();
    expect(parseIdentifier("not an identifier")).toBeNull();
    expect(parseIdentifier("javascript:alert(1)")).toBeNull();
  });
});

describe("normalizeDoi", () => {
  it("lowercases and strips prefixes and trailing punctuation", () => {
    expect(normalizeDoi("DOI: 10.1016/J.CELL.2023.04.112,")).toBe("10.1016/j.cell.2023.04.112");
  });

  it("drops an unbalanced trailing parenthesis but keeps balanced ones", () => {
    expect(normalizeDoi("10.1016/S0092-8674(23)00412-2")).toBe("10.1016/s0092-8674(23)00412-2");
    expect(normalizeDoi("10.1000/abc)")).toBe("10.1000/abc");
  });
});

describe("cleanDoi", () => {
  it("strips format suffixes only from DOIs taken out of links", () => {
    expect(cleanDoi("10.1007/s00401-020-02123-5.pdf", true)).toBe("10.1007/s00401-020-02123-5");
    expect(cleanDoi("10.1002/anie.202301234/epdf", true)).toBe("10.1002/anie.202301234");
    expect(cleanDoi("10.1080/123;jsessionid=ABC123", true)).toBe("10.1080/123");
    expect(cleanDoi("10.1007/s00401-020-02123-5.pdf")).toBe("10.1007/s00401-020-02123-5.pdf");
  });

  it("leaves Cold Spring Harbor journal DOIs (also 10.1101) alone", () => {
    expect(cleanDoi("10.1101/gad.1234567.111")).toBe("10.1101/gad.1234567.111");
    expect(cleanDoi("10.1101/gr.276651.122", true)).toBe("10.1101/gr.276651.122");
  });

  it("keeps SICI DOIs that contain semicolons", () => {
    expect(cleanDoi("10.1002/(SICI)1097-4636(199706)35:4<493::AID-JBM10>3.0.CO;2-9", true)).toBe(
      "10.1002/(sici)1097-4636(199706)35:4<493::aid-jbm10>3.0.co;2-9",
    );
  });

  it("extracts DOIs written as links or with prefixes", () => {
    expect(extractDoi("https://doi.org/10.1038/S41586-020-2649-2")).toBe("10.1038/s41586-020-2649-2");
    expect(extractDoi("info:doi/10.7554/eLife.83442")).toBe("10.7554/elife.83442");
    expect(extractDoi("ISSN 1234-5678")).toBeNull();
  });
});
