import { describe, expect, it } from "vitest";
import { normalizeDoi, parseIdentifier } from "@/lib/metadata/identify";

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
