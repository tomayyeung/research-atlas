import "server-only";

import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpRequest, type IncomingHttpHeaders, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { MAX_PDF_BYTES } from "./rects";
import { PdfValidationError } from "./extract";

/**
 * Finding and downloading an open-access PDF for a paper (brief §6.3): arXiv for arXiv papers,
 * otherwise Unpaywall by DOI. Unpaywall requires a contact email (METADATA_CONTACT_EMAIL); without
 * one only arXiv is tried. URLs come from these services, never from the client.
 */

export type OpenAccessPdf = {
  source: "arXiv" | "Unpaywall";
  pdfUrl: string;
  landingUrl: string | null;
  /** Host shown to the user ("europepmc.org"). */
  host: string;
  license: string | null;
};

export type OpenAccessLookup =
  | { found: true; pdf: OpenAccessPdf }
  | { found: false; reason: "not_found" | "no_identifier" | "not_configured" | "unavailable"; message: string };

const USER_AGENT = "ResearchAtlas/0.1 (open-access PDF lookup)";
const contactEmail = () => process.env.METADATA_CONTACT_EMAIL?.trim() || undefined;

/** arXiv id from an arXiv DOI ("10.48550/arXiv.2301.01234"). */
function arxivFromDoi(doi: string | null): string | null {
  const m = doi?.match(/^10\.48550\/arxiv\.(.+)$/i);
  return m ? m[1] : null;
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export async function findOpenAccessPdf(ids: {
  doi: string | null;
  arxivId: string | null;
}): Promise<OpenAccessLookup> {
  const arxivId = ids.arxivId?.trim() || arxivFromDoi(ids.doi);
  if (arxivId && /^[\w./-]{4,40}$/.test(arxivId)) {
    const pdfUrl = `https://export.arxiv.org/pdf/${arxivId}`;
    return {
      found: true,
      pdf: {
        source: "arXiv",
        pdfUrl,
        landingUrl: `https://arxiv.org/abs/${arxivId}`,
        host: "arxiv.org",
        license: null,
      },
    };
  }

  const doi = ids.doi?.trim();
  if (!doi) {
    return { found: false, reason: "no_identifier", message: "Open-access lookup needs a DOI or arXiv ID." };
  }
  const email = contactEmail();
  if (!email) {
    return {
      found: false,
      reason: "not_configured",
      message: "Open-access lookup by DOI is off. Set METADATA_CONTACT_EMAIL in .env.local to turn it on.",
    };
  }

  try {
    const res = await fetch(
      `https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(email)}`,
      {
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (res.status === 404) return { found: false, reason: "not_found", message: "No open-access PDF was found." };
    if (!res.ok) throw new Error(`Unpaywall ${res.status}`);
    const data = (await res.json()) as {
      best_oa_location?: UnpaywallLocation | null;
      oa_locations?: UnpaywallLocation[] | null;
    };
    const locations = [data.best_oa_location, ...(data.oa_locations ?? [])].filter((l): l is UnpaywallLocation =>
      Boolean(l?.url_for_pdf && /^https?:\/\//i.test(l.url_for_pdf)),
    );
    const best = locations[0];
    if (!best) return { found: false, reason: "not_found", message: "No open-access PDF was found." };
    return {
      found: true,
      pdf: {
        source: "Unpaywall",
        pdfUrl: best.url_for_pdf!,
        landingUrl: best.url_for_landing_page ?? null,
        host: hostOf(best.url_for_pdf!),
        license: best.license ?? null,
      },
    };
  } catch (err) {
    console.error("findOpenAccessPdf", err);
    return {
      found: false,
      reason: "unavailable",
      message: "The open-access lookup isn't responding. Try again later.",
    };
  }
}

type UnpaywallLocation = {
  url_for_pdf?: string | null;
  url_for_landing_page?: string | null;
  license?: string | null;
};

// ---------------------------------------------------------------------------
// Download with SSRF guards: public http(s) hosts only. The address check runs inside the socket's
// DNS lookup, so the address actually connected to is the one checked (no DNS-rebinding window),
// on every redirect hop. Size-capped and time-limited.
// ---------------------------------------------------------------------------

/** Private, loopback, link-local, multicast, documentation and translation ranges. */
const BLOCKED = (() => {
  const list = new BlockList();
  for (const [net, prefix] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
  ] as const) {
    list.addSubnet(net, prefix, "ipv4");
  }
  for (const [net, prefix] of [
    // IPv4-mapped addresses (::ffff:a.b.c.d) need no rule: BlockList checks them against the IPv4 rules.
    ["::", 96], // unspecified, loopback and IPv4-compatible
    ["64:ff9b::", 96], // NAT64
    ["64:ff9b:1::", 48],
    ["100::", 64], // discard
    ["2001::", 32], // Teredo
    ["2001:db8::", 32], // documentation
    ["2002::", 16], // 6to4
    ["fc00::", 7], // unique local
    ["fe80::", 10], // link-local
    ["fec0::", 10], // site-local (deprecated)
    ["ff00::", 8], // multicast
  ] as const) {
    list.addSubnet(net, prefix, "ipv6");
  }
  return list;
})();

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !BLOCKED.check(address, "ipv4");
  if (family === 6) return !BLOCKED.check(address, "ipv6");
  return false;
}

/** dns.lookup that refuses non-public addresses (used by the socket itself). */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as LookupAddress[];
    const bad = list.find((a) => !isPublicAddress(a.address));
    if (bad || list.length === 0) {
      return callback(Object.assign(new Error("Blocked address"), { code: "EBLOCKED" }), "", 0);
    }
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

function checkUrl(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new PdfValidationError("Unsupported link.");
  if (url.username || url.password) throw new PdfValidationError("Unsupported link.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // IP literals skip DNS, so check them here; names are checked by guardedLookup on connect.
  if (isIP(host) && !isPublicAddress(host)) throw new PdfValidationError("Unsupported link.");
  return url;
}

const PAGE_INSTEAD =
  "The open-access PDF couldn't be downloaded automatically (the site returned a web page instead). Open it, download the PDF and upload it here.";

type Response = { status: number; headers: IncomingHttpHeaders; body: IncomingMessage };

function get(url: URL, signal: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      {
        method: "GET",
        lookup: guardedLookup,
        signal,
        headers: { Accept: "application/pdf,*/*;q=0.5", "User-Agent": USER_AGENT },
      },
      (res) => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: res }),
    );
    request.on("error", reject);
    request.end();
  });
}

/** Download a PDF from a public URL (max 50 MB, 5 redirects, 30 s). */
export async function downloadPdf(rawUrl: string): Promise<Uint8Array> {
  const signal = AbortSignal.timeout(30_000);
  let url = checkUrl(rawUrl);
  try {
    for (let hop = 0; hop <= 5; hop++) {
      const res = await get(url, signal);
      if (res.status >= 300 && res.status < 400) {
        res.body.resume();
        const location = res.headers.location;
        if (!location) break;
        url = checkUrl(new URL(location, url).toString());
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        res.body.resume();
        throw new PdfValidationError(`The open-access PDF couldn't be downloaded (HTTP ${res.status}).`);
      }
      if (Number(res.headers["content-length"] ?? 0) > MAX_PDF_BYTES) {
        res.body.destroy();
        throw new PdfValidationError("The open-access PDF is larger than 50 MB.");
      }
      if (/text\/html/i.test(String(res.headers["content-type"] ?? ""))) {
        res.body.destroy();
        throw new PdfValidationError(PAGE_INSTEAD);
      }

      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of res.body as AsyncIterable<Buffer>) {
        total += chunk.byteLength;
        if (total > MAX_PDF_BYTES) {
          res.body.destroy();
          throw new PdfValidationError("The open-access PDF is larger than 50 MB.");
        }
        chunks.push(chunk);
      }
      const bytes = new Uint8Array(Buffer.concat(chunks));
      const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
      if (!head.includes("%PDF-")) throw new PdfValidationError(PAGE_INSTEAD);
      return bytes;
    }
  } catch (err) {
    if (err instanceof PdfValidationError) throw err;
    const code = (err as { code?: string }).code;
    if (code === "EBLOCKED") throw new PdfValidationError("Unsupported link.");
    if (signal.aborted) throw new PdfValidationError("The open-access PDF took too long to download.");
    throw new PdfValidationError("The open-access PDF couldn't be downloaded.");
  }
  throw new PdfValidationError("The open-access PDF couldn't be downloaded (too many redirects).");
}
