import "server-only";

import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { pipeline, type Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { isPublicAddress } from "@/lib/pdf/open-access";
import { decodeHtml } from "./page";

/**
 * Fetching an article landing page that the user linked to, to read its citation tags. The link
 * comes from the client, so the same SSRF guards as the open-access PDF download apply: public
 * http(s) hosts only, the address check runs inside the socket's DNS lookup (so the address
 * connected to is the one checked) on every redirect hop. HTML only, at most 2 MB read, 8 s.
 */

export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 8;
const TIMEOUT_MS = 8_000;
const USER_AGENT = "Mozilla/5.0 (compatible; ResearchAtlas/0.1; metadata lookup)";

/** dns.lookup that refuses non-public addresses (used by the socket itself). */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as LookupAddress[];
    if (list.length === 0 || list.some((a) => !isPublicAddress(a.address))) {
      return callback(Object.assign(new Error("Blocked address"), { code: "EBLOCKED" }), "", 0);
    }
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

/** A fetchable public http(s) URL, or null. */
function checkUrl(raw: string, base?: URL): URL | null {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // IP literals skip DNS, so check them here; names are checked by guardedLookup on connect.
  if (isIP(host) && !isPublicAddress(host)) return null;
  return url;
}

// Some publishers set a cookie and redirect to themselves before serving the page; keep cookies
// for the length of one fetch (never stored), sent only back to the domain that set them.
export type Cookie = { domain: string; name: string; value: string };

export function storeCookies(jar: Cookie[], url: URL, setCookie: string[] | undefined) {
  for (const line of setCookie ?? []) {
    const [pair, ...attributes] = line.split(";");
    const eq = pair?.indexOf("=") ?? -1;
    if (!pair || eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    const domainAttr = attributes
      .map((a) =>
        a
          .trim()
          .match(/^domain=\.?(.+)$/i)?.[1]
          ?.toLowerCase(),
      )
      .find(Boolean);
    const host = url.hostname.toLowerCase();
    // A Domain attribute may only widen to a parent of the host that set it.
    const domain = domainAttr && (host === domainAttr || host.endsWith(`.${domainAttr}`)) ? domainAttr : host;
    const existing = jar.findIndex((c) => c.domain === domain && c.name === name);
    if (existing >= 0) jar.splice(existing, 1);
    jar.push({ domain, name, value });
  }
}

export function cookieHeader(jar: Cookie[], url: URL): string | undefined {
  const host = url.hostname.toLowerCase();
  const matching = jar.filter((c) => host === c.domain || host.endsWith(`.${c.domain}`));
  return matching.length ? matching.map((c) => `${c.name}=${c.value}`).join("; ") : undefined;
}

function get(url: URL, signal: AbortSignal, cookie: string | undefined): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      {
        method: "GET",
        lookup: guardedLookup,
        signal,
        headers: {
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
          "Accept-Encoding": "gzip, deflate, br",
          "Accept-Language": "en",
          "User-Agent": USER_AGENT,
          ...(cookie ? { Cookie: cookie } : {}),
        },
      },
      resolve,
    );
    request.on("error", reject);
    request.end();
  });
}

/** The (decompressed) body, cut off at MAX_PAGE_BYTES: the citation tags are in the <head>. */
async function readBody(res: IncomingMessage): Promise<Uint8Array | null> {
  const encoding = String(res.headers["content-encoding"] ?? "identity")
    .trim()
    .toLowerCase();
  const decoder =
    encoding === "gzip" || encoding === "x-gzip"
      ? createGunzip()
      : encoding === "deflate"
        ? createInflate()
        : encoding === "br"
          ? createBrotliDecompress()
          : null;
  if (!decoder && encoding !== "identity") {
    res.destroy();
    return null;
  }
  // pipeline() passes an aborted or failed response on to the decoder, ending the loop below.
  const stream: Readable = decoder ? pipeline(res, decoder, () => {}) : res;
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      const room = MAX_PAGE_BYTES - total;
      chunks.push(chunk.byteLength > room ? chunk.subarray(0, room) : chunk);
      total += Math.min(chunk.byteLength, room);
      if (total >= MAX_PAGE_BYTES) break;
    }
  } finally {
    stream.destroy();
    res.destroy();
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export type FetchedPage = { html: string; url: string };

/**
 * GET an article page. Null when it can't be read: a blocked or private address, a site that
 * turns automated requests away (403, 429, bot challenges), a non-HTML response, too many
 * redirects or too slow.
 */
export async function fetchArticlePage(rawUrl: string): Promise<FetchedPage | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const jar: Cookie[] = [];
  let url = checkUrl(rawUrl);
  try {
    for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
      const res = await get(url, signal, cookieHeader(jar, url));
      storeCookies(jar, url, res.headers["set-cookie"]);
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy();
        url = checkUrl(res.headers.location, url);
        continue;
      }
      const type = String(res.headers["content-type"] ?? "");
      if (status < 200 || status >= 300 || (type && !/text\/html|application\/xhtml\+xml/i.test(type))) {
        res.destroy();
        return null;
      }
      const bytes = await readBody(res);
      return bytes ? { html: decodeHtml(bytes, type), url: url.toString() } : null;
    }
  } catch {
    // Network error, blocked address, timeout or a corrupt compressed body.
    return null;
  }
  return null;
}
