import { describe, expect, it } from "vitest";
import {
  decodeEntities,
  decodeHtml,
  parseArticlePage,
  parseCitationAuthor,
  parseCitationDate,
  readMetaTags,
} from "@/lib/metadata/page";

const URL = "https://journal.example.org/article/123";

/** A Highwire-style landing page (the tags most publishers emit for Google Scholar). */
const HIGHWIRE = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<title>Ignored title | Journal</title>
<meta property="og:title" content="Not this one">
<meta name="citation_title" content="Mitochondrial &lt;i&gt;quality&lt;/i&gt; control in   neurons">
<meta name="citation_author" content="M&#252;ller, Anna">
<meta name="citation_author" content="Jos&eacute; P. García">
<meta name="citation_author" content="The Mito Consortium">
<meta content="Journal of Cell Things" name="citation_journal_title">
<meta name="citation_volume" content="12">
<meta name="citation_issue" content="3">
<meta name="citation_firstpage" content="101">
<meta name="citation_lastpage" content="118">
<meta name="citation_publication_date" content="2021/07/09">
<!-- <meta name="citation_doi" content="10.9999/commented.out"> -->
<script>document.write('<meta name="citation_doi" content="10.9999/from.script">')</script>
</head><body><h1>Mitochondrial quality control</h1></body></html>`;

describe("readMetaTags", () => {
  it("collects name/property tags in order, whatever the attribute order and quoting", () => {
    const tags = readMetaTags(
      `<meta name='citation_author' content='A'><META NAME=citation_author CONTENT="B > C"/><meta property="og:title" content="T">`,
    );
    expect(tags.get("citation_author")).toEqual(["A", "B > C"]);
    expect(tags.get("og:title")).toEqual(["T"]);
  });

  it("ignores commented-out tags and tags inside scripts", () => {
    const tags = readMetaTags(HIGHWIRE);
    expect(tags.has("citation_doi")).toBe(false);
  });
});

describe("parseArticlePage", () => {
  it("builds a record from citation tags when the page lists no identifier", () => {
    const page = parseArticlePage(HIGHWIRE, URL);
    expect(page.identifier).toBeNull();
    expect(page.metadata).toEqual({
      title: "Mitochondrial quality control in neurons",
      authors: [
        { family: "Müller", given: "Anna" },
        { given: "José P.", family: "García" },
        { literal: "The Mito Consortium" },
      ],
      journal: "Journal of Cell Things",
      volume: "12",
      issue: "3",
      pages: "101–118",
      publishedOn: "2021-07-09",
      publishedPrecision: "day",
      doi: null,
      pmid: null,
      arxivId: null,
      sourceUrl: URL,
    });
  });

  it("prefers citation_doi, then PMID, then arXiv ID as the identifier", () => {
    const tags = `<meta name="citation_title" content="T">
      <meta name="citation_arxiv_id" content="2103.00020v2">
      <meta name="citation_pmid" content="32939066">
      <meta name="citation_doi" content="doi:10.1038/S41586-020-2649-2">`;
    const page = parseArticlePage(tags, URL);
    expect(page.identifier).toEqual({ kind: "doi", value: "10.1038/s41586-020-2649-2" });
    expect(page.metadata).toMatchObject({ doi: "10.1038/s41586-020-2649-2", pmid: "32939066", arxivId: "2103.00020" });

    expect(parseArticlePage(`<meta name="citation_pmid" content="32939066">`, URL)).toEqual({
      identifier: { kind: "pmid", value: "32939066" },
      metadata: null,
    });
    expect(parseArticlePage(`<meta name="citation_arxiv_id" content="2103.00020">`, URL).identifier).toEqual({
      kind: "arxiv",
      value: "2103.00020",
    });
  });

  it("finds DOIs in Dublin Core and PRISM tags, skipping non-DOI identifiers", () => {
    const dc = `<meta name="DC.Identifier" content="ISSN:1234-5678"><meta name="DC.Identifier" scheme="doi" content="https://doi.org/10.7554/eLife.83442">`;
    expect(parseArticlePage(dc, URL).identifier).toEqual({ kind: "doi", value: "10.7554/elife.83442" });
    expect(parseArticlePage(`<meta name="prism.doi" content="10.1016/j.cell.2020.02.052">`, URL).identifier).toEqual({
      kind: "doi",
      value: "10.1016/j.cell.2020.02.052",
    });
  });

  it("treats a bioRxiv DOI with a version suffix and an arXiv DOI properly", () => {
    expect(
      parseArticlePage(`<meta name="citation_doi" content="10.1101/2020.03.22.002386v3">`, URL).identifier,
    ).toEqual({ kind: "doi", value: "10.1101/2020.03.22.002386" });
    const arxiv = parseArticlePage(
      `<meta name="citation_title" content="T"><meta name="citation_doi" content="10.48550/arXiv.2103.00020">`,
      URL,
    );
    expect(arxiv.identifier).toEqual({ kind: "arxiv", value: "2103.00020" });
    expect(arxiv.metadata).toMatchObject({ doi: null, arxivId: "2103.00020" });
  });

  it("reads conference papers (PMLR) and author lists in one tag", () => {
    const pmlr = `<meta name="citation_title" content="Learning Transferable Visual Models">
      <meta name="citation_authors" content="Radford, Alec; Kim, Jong Wook">
      <meta name="citation_firstpage" content="8748"><meta name="citation_lastpage" content="8748">
      <meta name="citation_conference_title" content="International Conference on Machine Learning">
      <meta name="citation_publication_date" content="2021">`;
    expect(parseArticlePage(pmlr, URL).metadata).toMatchObject({
      authors: [
        { family: "Radford", given: "Alec" },
        { family: "Kim", given: "Jong Wook" },
      ],
      journal: "International Conference on Machine Learning",
      pages: "8748",
      publishedOn: "2021-01-01",
      publishedPrecision: "year",
    });
  });

  it("falls back to og:title for the title, and to nothing without one", () => {
    const og = parseArticlePage(`<meta property="og:title" content="A page title">`, URL);
    expect(og.metadata).toMatchObject({ title: "A page title", authors: [], journal: null, sourceUrl: URL });
    expect(parseArticlePage(`<html><head><title>Just a moment...</title></head></html>`, URL)).toEqual({
      identifier: null,
      metadata: null,
    });
  });
});

describe("titles", () => {
  it("strips inline markup but keeps comparison signs", () => {
    const html = `<meta name="citation_title" content="CO&lt;sub&gt;2&lt;/sub&gt; at x &lt; 5 and y &gt; 3">`;
    expect(parseArticlePage(html, URL).metadata?.title).toBe("CO2 at x < 5 and y > 3");
  });

  it("stays fast on a large malformed page", () => {
    const title = `<meta name="citation_title" content="T">`;
    for (const junk of [`<meta content="${"x".repeat(1000)}`, "<!--", "<script", "<script>"]) {
      const html = title + junk.repeat(Math.floor(2_000_000 / junk.length));
      const start = performance.now();
      expect(parseArticlePage(html, URL).metadata?.title).toBe("T");
      expect(performance.now() - start, junk.slice(0, 20)).toBeLessThan(1000);
    }
  });
});

describe("parseCitationDate", () => {
  it.each([
    ["2020/09/16", "2020-09-16", "day"],
    ["2020-09-16T08:00:00Z", "2020-09-16", "day"],
    ["2020/9", "2020-09-01", "month"],
    ["2020", "2020-01-01", "year"],
    ["16 September 2020", "2020-09-16", "day"],
    ["September 16, 2020", "2020-09-16", "day"],
    ["Sep 2020", "2020-09-01", "month"],
    ["Spring 2020", "2020-01-01", "year"],
  ])("parses %s", (input, publishedOn, publishedPrecision) => {
    expect(parseCitationDate(input)).toEqual({ publishedOn, publishedPrecision });
  });

  it("returns no date for nonsense", () => {
    expect(parseCitationDate("soon").publishedOn).toBeNull();
    expect(parseCitationDate(null).publishedOn).toBeNull();
  });
});

describe("parseCitationAuthor", () => {
  it("handles 'Family, Given', 'Given Family' and group names", () => {
    expect(parseCitationAuthor("Doe, Jane Q.")).toEqual({ family: "Doe", given: "Jane Q." });
    expect(parseCitationAuthor("Jane Q. Doe")).toEqual({ given: "Jane Q.", family: "Doe" });
    expect(parseCitationAuthor("Madonna")).toEqual({ family: "Madonna", given: null });
    expect(parseCitationAuthor("COVID-19 Genomics UK (COG-UK) Consortium")).toEqual({
      literal: "COVID-19 Genomics UK (COG-UK) Consortium",
    });
  });
});

describe("entities and charsets", () => {
  it("decodes numeric and named entities", () => {
    expect(decodeEntities("Gr&ouml;&szlig;e &#x2013; &#8212; &amp;&nbsp;&unknown; &#0;")).toBe(
      "Größe – — & &unknown; ",
    );
  });

  it("decodes in the declared charset", () => {
    const latin1 = new Uint8Array([
      ...Buffer.from('<meta name="citation_author" content="M', "latin1"),
      0xfc,
      ...Buffer.from('ller">', "latin1"),
    ]);
    expect(decodeHtml(latin1, "text/html; charset=ISO-8859-1")).toContain("Müller");
    const withMeta = new Uint8Array([...Buffer.from('<meta charset="windows-1252"><p>', "latin1"), 0x96]);
    expect(decodeHtml(withMeta, "text/html")).toContain("–");
    expect(decodeHtml(new TextEncoder().encode("Müller"), "text/html; charset=bogus")).toBe("Müller");
  });
});
