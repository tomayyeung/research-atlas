import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));
vi.mock("@/lib/metadata/fetch-page", () => ({ fetchArticlePage: vi.fn() }));

const { lookupMetadata } = await import("@/lib/metadata");
const { fetchArticlePage } = await import("@/lib/metadata/fetch-page");
const { parseCrossrefWork, pickWorkByPii } = await import("@/lib/metadata/crossref");
const { parseEsearchPmid, parseIdconv } = await import("@/lib/metadata/pubmed");

const DOI = "10.1038/s41586-020-2649-2";
const WORK = {
  DOI: "10.1038/S41586-020-2649-2",
  title: ["Array programming with NumPy"],
  author: [
    { given: "Charles R.", family: "Harris" },
    { given: "K. Jarrod", family: "Millman" },
  ],
  "container-title": ["Nature"],
  volume: "585",
  issue: "7825",
  page: "357-362",
  published: { "date-parts": [[2020, 9, 16]] },
  resource: { primary: { URL: "https://www.nature.com/articles/s41586-020-2649-2" } },
  "alternative-id": ["S0092867420302294"],
};
const SUMMARY = {
  uid: "32939066",
  title: "Array programming with NumPy.",
  authors: [
    { name: "Harris CR", authtype: "Author" },
    { name: "Millman KJ", authtype: "Author" },
  ],
  source: "Nature",
  volume: "585",
  issue: "7825",
  pages: "357-362",
  pubdate: "2020 Sep",
  articleids: [
    { idtype: "pubmed", value: "32939066" },
    { idtype: "doi", value: DOI },
  ],
};

type Route = (url: URL) => Response | Promise<Response> | null;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let routes: Route[];
const fetchMock = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  for (const route of routes) {
    const res = await route(url);
    if (res) return res;
  }
  return new Response("not found", { status: 404 });
});

const crossref: Route = (url) =>
  url.host === "api.crossref.org" && decodeURIComponent(url.pathname) === `/works/${DOI}`
    ? json({ message: WORK })
    : null;
const esearch: Route = (url) =>
  url.pathname.endsWith("/esearch.fcgi") ? json({ esearchresult: { count: "1", idlist: ["32939066"] } }) : null;

beforeEach(() => {
  routes = [crossref, esearch];
  fetchMock.mockClear();
  vi.mocked(fetchArticlePage).mockReset();
  vi.stubGlobal("fetch", fetchMock);
  delete process.env.METADATA_CONTACT_EMAIL;
});
afterEach(() => vi.unstubAllGlobals());

const requested = () => fetchMock.mock.calls.map(([input]) => new URL(String(input)));

describe("lookupMetadata", () => {
  it("fills the PMID of a DOI record from PubMed", async () => {
    const result = await lookupMetadata(DOI);
    expect(result).toMatchObject({ ok: true, source: "crossref", metadata: { doi: DOI, pmid: "32939066" } });
    const search = requested().find((u) => u.pathname.endsWith("/esearch.fcgi"))!;
    expect(search.searchParams.get("term")).toBe(`"${DOI}"[doi]`);
    expect(search.searchParams.get("tool")).toBe("research-atlas");
    expect(search.searchParams.has("email")).toBe(false);
  });

  it("sends the contact email to NCBI only when it is configured", async () => {
    process.env.METADATA_CONTACT_EMAIL = "lab@example.org";
    await lookupMetadata(DOI);
    const search = requested().find((u) => u.pathname.endsWith("/esearch.fcgi"))!;
    expect(search.searchParams.get("email")).toBe("lab@example.org");
  });

  it("still succeeds when the PMID search fails or is ambiguous", async () => {
    routes = [crossref, (url) => (url.pathname.endsWith("/esearch.fcgi") ? json({}, 503) : null)];
    expect(await lookupMetadata(DOI)).toMatchObject({ ok: true, metadata: { doi: DOI, pmid: null } });

    routes = [
      crossref,
      (url) =>
        url.pathname.endsWith("/esearch.fcgi") ? json({ esearchresult: { count: "2", idlist: ["1", "2"] } }) : null,
    ];
    expect(await lookupMetadata(DOI)).toMatchObject({ ok: true, metadata: { pmid: null } });
  });

  it("resolves a PMC ID through the ID converter and PubMed", async () => {
    routes = [
      (url) =>
        url.host === "pmc.ncbi.nlm.nih.gov"
          ? json({ status: "ok", records: [{ pmcid: "PMC7759461", pmid: 32939066, doi: DOI }] })
          : null,
      (url) => (url.pathname.endsWith("/esummary.fcgi") ? json({ result: { "32939066": SUMMARY } }) : null),
      crossref,
    ];
    const result = await lookupMetadata("https://pmc.ncbi.nlm.nih.gov/articles/PMC7759461/");
    expect(result).toMatchObject({
      ok: true,
      source: "pubmed",
      metadata: { title: "Array programming with NumPy", doi: DOI, pmid: "32939066", journal: "Nature" },
    });
    // Full names from Crossref, not PubMed initials.
    expect(result.ok && result.metadata.authors[0]).toEqual({ given: "Charles R.", family: "Harris" });
  });

  const crossrefByPii: Route = (url) =>
    url.host === "api.crossref.org" && url.searchParams.get("filter") === "alternative-id:S0092867420302294"
      ? json({ message: { items: [WORK] } })
      : null;

  it("resolves an Elsevier link by its PII through PubMed, without Crossref's slow search", async () => {
    routes = [
      crossrefByPii,
      (url) =>
        url.pathname.endsWith("/esearch.fcgi") && url.searchParams.get("term") === `"S0092-8674(20)30229-4"[aid]`
          ? json({ esearchresult: { count: "1", idlist: ["32939066"] } })
          : null,
      (url) => (url.pathname.endsWith("/esummary.fcgi") ? json({ result: { "32939066": SUMMARY } }) : null),
      crossref,
    ];
    const result = await lookupMetadata("https://www.cell.com/cell/fulltext/S0092-8674(20)30229-4");
    expect(result).toMatchObject({ ok: true, source: "pubmed", metadata: { doi: DOI, pmid: "32939066" } });
    expect(requested().some((u) => u.searchParams.has("filter"))).toBe(false);
    expect(fetchArticlePage).not.toHaveBeenCalled();
  });

  it("falls back to Crossref's alternative-ID search for a PII PubMed doesn't know", async () => {
    routes = [
      crossrefByPii,
      (url) =>
        url.pathname.endsWith("/esearch.fcgi") && url.searchParams.get("term")?.endsWith("[aid]")
          ? json({ esearchresult: { count: "0", idlist: [] } })
          : null,
      esearch,
    ];
    const result = await lookupMetadata("https://www.sciencedirect.com/science/article/pii/S0092867420302294");
    expect(result).toMatchObject({ ok: true, source: "crossref", metadata: { doi: DOI, pmid: "32939066" } });
  });

  it("says a bare PII wasn't found without promising to keep a link", async () => {
    routes = [() => json({ esearchresult: { count: "0", idlist: [] }, message: { items: [] } })];
    const result = await lookupMetadata("S0092-8674(23)00412-3");
    expect(result).toEqual({
      ok: false,
      error: "No record found for this Elsevier article ID (PII).",
      identifier: { kind: "pii", value: "S0092867423004123" },
    });
    expect(fetchArticlePage).not.toHaveBeenCalled();
  });

  it("reads the DOI from the page of a link that doesn't contain one", async () => {
    vi.mocked(fetchArticlePage).mockResolvedValue({
      url: "https://publisher.example.org/a/1",
      html: `<meta name="citation_title" content="Array programming"><meta name="citation_doi" content="${DOI}">`,
    });
    const result = await lookupMetadata("https://publisher.example.org/a/1");
    expect(fetchArticlePage).toHaveBeenCalledWith("https://publisher.example.org/a/1");
    expect(result).toMatchObject({ ok: true, source: "crossref", metadata: { doi: DOI, pmid: "32939066" } });
  });

  it("returns the page's own citation details when it lists no identifier", async () => {
    vi.mocked(fetchArticlePage).mockResolvedValue({
      url: "https://proceedings.example.org/v1/paper.html",
      html: `<meta name="citation_title" content="A conference paper"><meta name="citation_author" content="Ada Lovelace">
        <meta name="citation_conference_title" content="Some Conference"><meta name="citation_publication_date" content="2021/07/01">`,
    });
    const result = await lookupMetadata("https://proceedings.example.org/v1/paper.html");
    expect(result).toMatchObject({
      ok: false,
      identifier: { kind: "url", value: "https://proceedings.example.org/v1/paper.html" },
      partial: {
        title: "A conference paper",
        authors: [{ given: "Ada", family: "Lovelace" }],
        journal: "Some Conference",
        publishedOn: "2021-07-01",
        sourceUrl: "https://proceedings.example.org/v1/paper.html",
      },
    });
    expect(result.ok === false && result.error).toMatch(/link is kept as the source/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to the friendly message, keeping the link, when the site blocks the request", async () => {
    vi.mocked(fetchArticlePage).mockResolvedValue(null);
    expect(await lookupMetadata("https://www.blocked.example.com/article/abc")).toEqual({
      ok: false,
      error:
        "This link doesn't contain a DOI, PMID or arXiv ID. Fill in the details by hand; the link is kept as the source.",
      identifier: { kind: "url", value: "https://www.blocked.example.com/article/abc" },
    });
  });

  it("reads the page when the DOI in a link isn't registered, keeping what the page says", async () => {
    routes = [];
    vi.mocked(fetchArticlePage).mockResolvedValue({
      url: "https://repo.example.org/doi/10.5555/unknown",
      html: `<meta name="citation_title" content="Dataset paper"><meta name="citation_doi" content="10.5555/unknown">`,
    });
    const result = await lookupMetadata("https://repo.example.org/doi/10.5555/unknown");
    expect(result).toMatchObject({
      ok: false,
      error: "No record found for this DOI.",
      identifier: { kind: "url", value: "https://repo.example.org/doi/10.5555/unknown" },
      partial: { title: "Dataset paper", doi: "10.5555/unknown" },
    });
  });

  it("tries the doi.org landing page for a DOI Crossref doesn't know", async () => {
    routes = [];
    vi.mocked(fetchArticlePage).mockResolvedValue(null);
    const result = await lookupMetadata("10.5281/zenodo.123");
    expect(fetchArticlePage).toHaveBeenCalledWith("https://doi.org/10.5281/zenodo.123");
    expect(result).toEqual({
      ok: false,
      error: "No record found for this DOI.",
      identifier: { kind: "doi", value: "10.5281/zenodo.123" },
    });
  });

  it("doesn't read registry pages (PubMed, arXiv) when their ID isn't found", async () => {
    routes = [(url) => (url.pathname.endsWith("/esummary.fcgi") ? json({ result: {} }) : null)];
    const result = await lookupMetadata("https://pubmed.ncbi.nlm.nih.gov/99999999/");
    expect(result).toMatchObject({ ok: false, identifier: { kind: "url" } });
    expect(fetchArticlePage).not.toHaveBeenCalled();
  });

  it("reports an unavailable service without losing the pasted link", async () => {
    routes = [() => json({}, 500)];
    const result = await lookupMetadata("https://www.biorxiv.org/content/10.1101/2020.03.22.002386v3.full");
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringMatching(/unavailable/),
      identifier: { kind: "url", value: "https://www.biorxiv.org/content/10.1101/2020.03.22.002386v3.full" },
    });
    expect(decodeURIComponent(requested()[0]!.pathname)).toBe("/works/10.1101/2020.03.22.002386");
  });
});

describe("NCBI and Crossref responses", () => {
  it("takes a PMID only from an unambiguous esearch result", () => {
    expect(parseEsearchPmid({ esearchresult: { count: "1", idlist: ["32939066"] } })).toBe("32939066");
    expect(parseEsearchPmid({ esearchresult: { count: "0", idlist: [] } })).toBeNull();
    expect(parseEsearchPmid({ esearchresult: { count: "3", idlist: ["1"] } })).toBeNull();
    expect(parseEsearchPmid(null)).toBeNull();
  });

  it("reads PMC ID Converter records", () => {
    expect(parseIdconv({ records: [{ pmcid: "PMC7759461", pmid: 32939066, doi: "10.1038/X" }] }, "PMC7759461")).toEqual(
      {
        pmid: "32939066",
        doi: "10.1038/x",
      },
    );
    expect(
      parseIdconv({ records: [{ pmcid: "PMC1", status: "error", errmsg: "Identifier not found in PMC" }] }, "PMC1"),
    ).toBeNull();
    expect(parseIdconv({ records: [{ pmcid: "PMC2", doi: "10.1/a" }] }, "PMC2")).toEqual({ pmid: null, doi: "10.1/a" });
  });

  it("names the preprint server as the journal of a Crossref preprint", () => {
    const preprint = {
      title: ["P"],
      type: "posted-content",
      institution: [{ name: "bioRxiv" }],
      "container-title": [],
    };
    expect(parseCrossrefWork(preprint).journal).toBe("bioRxiv");
    expect(parseCrossrefWork({ ...preprint, type: "journal-article" }).journal).toBeNull();
  });

  it("matches a Crossref work by its PII exactly", () => {
    expect(pickWorkByPii([WORK], "S0092867420302294")).toBe(WORK);
    expect(
      pickWorkByPii([{ ...WORK, "alternative-id": ["S0092-8674(20)30229-4"] }], "S0092867420302294"),
    ).not.toBeNull();
    expect(pickWorkByPii([{ ...WORK, "alternative-id": ["other"] }], "S0092867420302294")).toBeNull();
    expect(pickWorkByPii([WORK, WORK], "S0092867420302294")).toBeNull();
  });
});
