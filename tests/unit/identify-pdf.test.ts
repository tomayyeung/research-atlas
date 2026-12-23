import { describe, expect, it } from "vitest";
import {
  cleanText,
  findArxivIds,
  findArxivStamp,
  findDois,
  identifierText,
  identifyPdf,
  pdfTitle,
  type PdfFacts,
  textFromItems,
  usableTitle,
} from "@/lib/pdf/identify-pdf";

describe("textFromItems", () => {
  it("joins items on a line and ends lines at hasEOL, skipping marked content", () => {
    const items = [
      { str: "https://doi.org/", hasEOL: false },
      { str: "10.1016/j.cell.2023.04.112", hasEOL: true },
      { type: "beginMarkedContent", id: "mc0" },
      { str: "Received 1 March", hasEOL: false },
    ];
    expect(textFromItems(items)).toBe("https://doi.org/10.1016/j.cell.2023.04.112\nReceived 1 March");
  });
});

describe("cleanText", () => {
  it("undoes ligatures, typographic hyphens and invisible characters", () => {
    expect(cleanText("10.1016/S0092\u20108674(23)00412\u20112 e\ufb03cient\u200b soft\u00adhyphen")).toBe(
      "10.1016/S0092-8674(23)00412-2 efficient softhyphen",
    );
  });
});

describe("findDois", () => {
  it.each([
    ["doi:10.1038/S41586-024-07211-X", "10.1038/s41586-024-07211-x"],
    ["DOI: 10.1126/science.abc1234", "10.1126/science.abc1234"],
    ["DOI 10.1126/science.abc1234", "10.1126/science.abc1234"],
    ["https://doi.org/10.7554/eLife.68213.", "10.7554/elife.68213"],
    ["http://dx.doi.org/10.1083/jcb.202203045;", "10.1083/jcb.202203045"],
    ["(https://doi.org/10.1016/S0092-8674(23)00412-2)", "10.1016/s0092-8674(23)00412-2"],
    ["Digital Object Identifier 10.1109/TPAMI.2023.1234567", "10.1109/tpami.2023.1234567"],
    ["doi.org/10.1073/pnas.2301234120,", "10.1073/pnas.2301234120"],
  ])("finds the labelled DOI in %s", (text, doi) => {
    expect(findDois(text)).toEqual([{ doi, labelled: true }]);
  });

  it("marks DOIs without a label", () => {
    expect(findDois("Cell 186, 1234 (2023) 10.1016/j.cell.2023.04.112")).toEqual([
      { doi: "10.1016/j.cell.2023.04.112", labelled: false },
    ]);
  });

  it("stops at characters that aren't part of a DOI", () => {
    expect(findDois("doi:10.1000/xyz123, published")[0]?.doi).toBe("10.1000/xyz123");
    expect(findDois("“doi:10.1000/xyz123”")[0]?.doi).toBe("10.1000/xyz123");
  });

  it("ignores numbers that only look like the start of a DOI", () => {
    expect(findDois("110.1234/abc and 3.10.2020/x and 10.12/short")).toEqual([]);
  });

  it("joins a DOI broken across lines after a URL break point", () => {
    expect(findDois("https://doi.org/10.1016/j.cell.2023.\n04.112\nReceived")[0]?.doi).toBe(
      "10.1016/j.cell.2023.04.112",
    );
    expect(findDois("https://doi.org/10.1016/S0092-\n8674(23)00412-2")[0]?.doi).toBe("10.1016/s0092-8674(23)00412-2");
  });

  it("doesn't join the next line after a sentence-ending DOI", () => {
    expect(findDois("doi:10.1000/xyz123.\n2023 The Authors")[0]?.doi).toBe("10.1000/xyz123");
    expect(findDois("doi:10.1000/xyz123.\nThe results")[0]?.doi).toBe("10.1000/xyz123");
    expect(findDois("doi:10.1000/xyz123.\n2Department of Biology")[0]?.doi).toBe("10.1000/xyz123");
  });
});

describe("arXiv IDs", () => {
  it("finds arXiv IDs without their version", () => {
    expect(findArxivIds("see arXiv:2101.01234v2 and arxiv.org/abs/1706.03762")).toEqual(["2101.01234", "1706.03762"]);
    expect(findArxivIds("arXiv: hep-th/9901001v1")).toEqual(["hep-th/9901001"]);
    expect(findArxivIds("https://arxiv.org/pdf/2401.12345v3")).toEqual(["2401.12345"]);
  });

  it("rejects new-style IDs with an impossible month or too many digits, and bare numbers", () => {
    expect(findArxivIds("arXiv:2113.01234")).toEqual([]);
    expect(findArxivIds("arXiv:2101.012345")).toEqual([]);
    expect(findArxivIds("2101.01234 on its own")).toEqual([]);
  });

  it("recognizes arXiv's margin stamp", () => {
    expect(findArxivStamp("arXiv:2101.01234v2  [cs.LG]  5 Feb 2021")).toBe("2101.01234");
    expect(findArxivStamp("arXiv:2101.01234v2\n[q-bio.NC]\n5 Feb 2021")).toBe("2101.01234");
    expect(findArxivStamp("arXiv:hep-th/9711200v3  22 Jan 1998")).toBe("hep-th/9711200");
    expect(findArxivStamp("as shown in arXiv:2101.01234, the")).toBeNull();
  });

  it("doesn't take a reference written like the stamp (no version and date) for it", () => {
    expect(findArxivStamp("[12] A. Vaswani et al., arXiv:1706.03762 [cs.CL] (2017).")).toBeNull();
    expect(findArxivStamp("[12] A. Vaswani et al., arXiv:1706.03762v5 [cs.CL].")).toBeNull();
  });
});

describe("usableTitle", () => {
  it.each([
    "PINK1 stabilization on depolarized mitochondria requires TOM complex remodeling",
    "Attention is all you need",
    "  Spatial   transcriptomics of the\nmouse cortex  ",
  ])("accepts the real title %s", (title) => {
    expect(usableTitle(title)).toBe(title.replace(/\s+/g, " ").trim());
  });

  it.each([
    "",
    "Untitled",
    "untitled document",
    "Document1",
    "Microsoft Word - final_manuscript_v3.docx",
    "Word - paper draft",
    "PowerPoint Presentation",
    "Layout 1",
    "Accepted Manuscript",
    "Research Article",
    "1-s2.0-S0092867423004120-main",
    "paper_final v3",
    "nature12345 1..8",
    "pone.0123456 1..12",
    "JCB_202203045 1..14",
    "main.tex",
    "doi:10.1016/j.cell.2023.04.112",
    "10.1016/j.cell.2023.04.112",
    "PII: S0092-8674(23)00412-2",
    "Cell",
    "12345 67890",
  ])("rejects %j", (title) => {
    expect(usableTitle(title)).toBeNull();
  });

  it("rejects a title that is the file's name", () => {
    expect(usableTitle("lee okafor 2023 mitophagy", "Lee_Okafor-2023 mitophagy.pdf")).toBeNull();
    expect(usableTitle("Mitophagy in neurons", "lee2023.pdf")).toBe("Mitophagy in neurons");
  });

  it("ignores values that aren't strings", () => {
    expect(usableTitle(undefined)).toBeNull();
    expect(usableTitle(42)).toBeNull();
  });
});

const XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:prism="http://prismstandard.org/namespaces/basic/2.0/">
      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">Mitochondrial quality control &amp; PINK1</rdf:li></rdf:Alt></dc:title>
      <prism:doi>10.1016/j.cell.2023.04.112</prism:doi>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>`;

describe("identifyPdf", () => {
  const identifierOf = (facts: PdfFacts) => identifyPdf(facts).identifier;

  it("prefers a DOI in the XMP metadata", () => {
    expect(identifierOf({ xmp: XMP, pages: ["https://doi.org/10.1000/other"] })).toEqual({
      kind: "doi",
      value: "10.1016/j.cell.2023.04.112",
      from: "metadata",
    });
  });

  it("reads XMP DOIs written as attributes and dc:identifier", () => {
    expect(identifierOf({ xmp: `<rdf:Description crossmark:DOI="10.1038/s41586-024-07211-x"/>` })).toMatchObject({
      kind: "doi",
      value: "10.1038/s41586-024-07211-x",
    });
    expect(identifierOf({ xmp: "<dc:identifier>doi:10.7554/eLife.68213</dc:identifier>", pages: [] })).toMatchObject({
      kind: "doi",
      value: "10.7554/elife.68213",
    });
  });

  it("reads a DOI from the document info", () => {
    expect(identifierOf({ info: { Subject: "Cell, 186 (2023) 1234-1245. doi:10.1016/j.cell.2023.04.112" } })).toEqual({
      kind: "doi",
      value: "10.1016/j.cell.2023.04.112",
      from: "metadata",
    });
    expect(identifierOf({ info: { Custom: { doi: "10.1083/jcb.202203045" } } })).toMatchObject({
      kind: "doi",
      value: "10.1083/jcb.202203045",
    });
  });

  it("takes a labelled DOI on page 1 over a bare one", () => {
    const page1 = "Cites 10.1000/cited123 in the abstract.\nCell 186 · https://doi.org/10.1016/j.cell.2023.04.112";
    expect(identifierOf({ pages: [page1] })).toEqual({
      kind: "doi",
      value: "10.1016/j.cell.2023.04.112",
      from: "text",
    });
  });

  it("looks at page 2 when page 1 has nothing labelled", () => {
    expect(identifierOf({ pages: ["A title\nSome authors", "Header · DOI: 10.1126/science.abc1234\nText"] })).toEqual({
      kind: "doi",
      value: "10.1126/science.abc1234",
      from: "text",
    });
  });

  it("falls back to an unlabelled DOI", () => {
    expect(identifierOf({ pages: ["Journal 12 (2023) 10.1234/journal.5678"] })).toMatchObject({
      kind: "doi",
      value: "10.1234/journal.5678",
    });
  });

  it("uses arXiv's stamp over DOIs on the page", () => {
    const page1 = "A preprint\nPublished as doi:10.1145/1234567.1234568\narXiv:2101.01234v2 [cs.LG] 5 Feb 2021";
    expect(identifierOf({ pages: [page1] })).toEqual({ kind: "arxiv", value: "2101.01234", from: "text" });
  });

  it("takes a labelled DOI over an arXiv reference on page 1", () => {
    const page1 = "Phys. Rev. Lett. 130, 123456 · DOI: 10.1103/PhysRevLett.130.123456\n[1] arXiv:1706.03762 [cs.CL].";
    expect(identifierOf({ pages: [page1] })).toEqual({
      kind: "doi",
      value: "10.1103/physrevlett.130.123456",
      from: "text",
    });
  });

  it("finds an arXiv ID mentioned without the stamp", () => {
    expect(identifierOf({ pages: ["Preprint, arXiv:2401.12345v1"] })).toMatchObject({
      kind: "arxiv",
      value: "2401.12345",
    });
  });

  it("turns arXiv's DataCite DOIs into arXiv IDs", () => {
    expect(identifierOf({ pages: ["https://doi.org/10.48550/arXiv.2101.01234"] })).toEqual({
      kind: "arxiv",
      value: "2101.01234",
      from: "text",
    });
    expect(identifierOf({ pages: ["https://doi.org/10.48550/arXiv.not-an-id"] })).toMatchObject({ kind: "doi" });
  });

  it("survives malformed XMP character references", () => {
    expect(identifyPdf({ xmp: "<dc:title>&#x110000; &#99999999;</dc:title>", pages: ["doi:10.1000/abc123"] })).toEqual({
      identifier: { kind: "doi", value: "10.1000/abc123", from: "text" },
      title: null,
    });
  });

  it("only reads the first two pages", () => {
    expect(identifyPdf({ pages: ["", "", "doi:10.1000/page3"] })).toEqual({ identifier: null, title: null });
  });

  it("returns the PDF's title when it is usable, with or without an identifier", () => {
    expect(
      identifyPdf({
        info: { Title: "PINK1 stabilization requires TOM complex remodeling" },
        pages: ["No identifiers here"],
        filename: "paper.pdf",
      }),
    ).toEqual({ identifier: null, title: "PINK1 stabilization requires TOM complex remodeling" });
    expect(identifyPdf({ info: { Title: "Microsoft Word - draft.docx" }, pages: [] })).toEqual({
      identifier: null,
      title: null,
    });
    expect(identifyPdf({ xmp: XMP })).toEqual({
      identifier: { kind: "doi", value: "10.1016/j.cell.2023.04.112", from: "metadata" },
      title: "Mitochondrial quality control & PINK1",
    });
  });
});

describe("pdfTitle", () => {
  it("falls back to the XMP title when the info Title is a placeholder", () => {
    expect(pdfTitle({ info: { Title: "untitled" }, xmp: XMP })).toBe("Mitochondrial quality control & PINK1");
  });
});

describe("identifierText", () => {
  it("prefixes arXiv IDs so the Identifier box reads clearly", () => {
    expect(identifierText({ kind: "arxiv", value: "2101.01234", from: "text" })).toBe("arXiv:2101.01234");
    expect(identifierText({ kind: "doi", value: "10.1000/x", from: "text" })).toBe("10.1000/x");
  });
});
