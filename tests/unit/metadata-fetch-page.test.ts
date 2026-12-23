import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// The fetcher's mechanics are tested against a local server, so 127.0.0.1 can be let through
// (only inside the "reading pages" tests); every other private address stays blocked.
const network = vi.hoisted(() => ({ allowLoopback: false }));
vi.mock("@/lib/pdf/open-access", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/pdf/open-access")>();
  return {
    ...real,
    isPublicAddress: (address: string) =>
      (network.allowLoopback && address === "127.0.0.1") || real.isPublicAddress(address),
  };
});

const { cookieHeader, fetchArticlePage, MAX_PAGE_BYTES, storeCookies } = await import("@/lib/metadata/fetch-page");
type Cookie = import("@/lib/metadata/fetch-page").Cookie;

describe("fetchArticlePage", () => {
  let server: Server;
  let port: number;
  let hits = 0;

  beforeAll(async () => {
    server = createServer((_req, res) => {
      hits++;
      res.writeHead(200, { "content-type": "text/html" });
      res.end(`<meta name="citation_title" content="internal">`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("refuses private and loopback hosts however they are written, without connecting", async () => {
    for (const host of ["127.0.0.1", "[::ffff:127.0.0.1]", "[::1]", "localhost", "0.0.0.0", "169.254.169.254"]) {
      expect(await fetchArticlePage(`http://${host}:${port}/article`), host).toBeNull();
    }
    expect(hits).toBe(0);
  });

  it("refuses other schemes and credentials in the link", async () => {
    expect(await fetchArticlePage("file:///etc/passwd")).toBeNull();
    expect(await fetchArticlePage("ftp://example.org/a")).toBeNull();
    expect(await fetchArticlePage(`http://user:pass@127.0.0.1:${port}/`)).toBeNull();
    expect(await fetchArticlePage("not a url")).toBeNull();
    expect(hits).toBe(0);
  });
});

describe("reading pages", () => {
  let server: Server;
  let base: string;
  const paths: string[] = [];
  const TITLE = `<meta name="citation_title" content="A paper">`;

  beforeAll(async () => {
    network.allowLoopback = true;
    server = createServer((req, res) => {
      paths.push(req.url ?? "");
      switch (req.url) {
        case "/start": // A publisher's cookie check: set a cookie, redirect, then require it.
          res.writeHead(302, { location: "/article", "set-cookie": "visited=1; Path=/" });
          return res.end();
        case "/article":
          if (req.headers.cookie !== "visited=1") res.writeHead(403).end();
          else res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(TITLE);
          return;
        case "/gzip":
          res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
          return res.end(gzipSync(TITLE));
        case "/huge": // 5 MB, sent in chunks.
          res.writeHead(200, { "content-type": "text/html" });
          res.write(TITLE);
          for (let i = 0; i < 80; i++) res.write(" ".repeat(64 * 1024));
          return res.end();
        case "/bomb": // 50 MB of spaces, compressed to a few kB.
          res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
          return res.end(gzipSync(TITLE + " ".repeat(50 * 1024 * 1024)));
        case "/pdf":
          return res.writeHead(200, { "content-type": "application/pdf" }).end("%PDF-1.7");
        case "/to-private":
          return res.writeHead(302, { location: "http://10.0.0.1/admin" }).end();
        case "/to-metadata":
          return res.writeHead(301, { location: "http://169.254.169.254/latest/meta-data/" }).end();
        case "/loop":
          return res.writeHead(302, { location: "/loop" }).end();
        default:
          return res.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    network.allowLoopback = false;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("follows redirects, sending back cookies set on the way", async () => {
    expect(await fetchArticlePage(`${base}/start`)).toEqual({ html: TITLE, url: `${base}/article` });
  });

  it("decompresses gzip", async () => {
    expect((await fetchArticlePage(`${base}/gzip`))?.html).toBe(TITLE);
  });

  it("reads at most 2 MB, compressed or not", async () => {
    for (const path of ["/huge", "/bomb"]) {
      const page = await fetchArticlePage(`${base}${path}`);
      expect(page?.html.startsWith(TITLE), path).toBe(true);
      expect(page!.html.length, path).toBeLessThanOrEqual(MAX_PAGE_BYTES);
    }
  });

  it("refuses non-HTML responses and error statuses", async () => {
    expect(await fetchArticlePage(`${base}/pdf`)).toBeNull();
    expect(await fetchArticlePage(`${base}/missing`)).toBeNull();
  });

  it("re-checks every redirect target and gives up on redirect loops", async () => {
    paths.length = 0;
    expect(await fetchArticlePage(`${base}/to-private`)).toBeNull();
    expect(await fetchArticlePage(`${base}/to-metadata`)).toBeNull();
    expect(paths).toEqual(["/to-private", "/to-metadata"]);

    paths.length = 0;
    expect(await fetchArticlePage(`${base}/loop`)).toBeNull();
    expect(paths.length).toBe(9);
  });
});

describe("cookies across redirects", () => {
  const at = (url: string) => new URL(url);

  it("sends cookies back only to the domain that set them", () => {
    const jar: Cookie[] = [];
    storeCookies(jar, at("https://www.publisher.example/a"), ["session=abc; Path=/; HttpOnly", "bad"]);
    storeCookies(jar, at("https://idp.publisher.example/login"), ["idp=1; Domain=.publisher.example"]);
    expect(cookieHeader(jar, at("https://www.publisher.example/a"))).toBe("session=abc; idp=1");
    expect(cookieHeader(jar, at("https://cdn.publisher.example/x"))).toBe("idp=1");
    expect(cookieHeader(jar, at("https://elsewhere.example/"))).toBeUndefined();
  });

  it("ignores a Domain attribute for an unrelated domain and replaces cookies by name", () => {
    const jar: Cookie[] = [];
    storeCookies(jar, at("https://a.example/"), ["x=1; Domain=b.example"]);
    storeCookies(jar, at("https://a.example/"), ["x=2"]);
    expect(cookieHeader(jar, at("https://b.example/"))).toBeUndefined();
    expect(cookieHeader(jar, at("https://a.example/"))).toBe("x=2");
  });
});
