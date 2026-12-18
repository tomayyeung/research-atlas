import { XMLParser } from "fast-xml-parser";
import type { Author } from "@/lib/format";
import { cleanText, nullable, type PaperMetadata } from "./types";

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", removeNSPrefix: true });

type AtomEntry = {
  id?: string;
  title?: string;
  published?: string;
  author?: { name?: string } | { name?: string }[];
  doi?: string;
  journal_ref?: string;
  link?:
    | { "@_href"?: string; "@_rel"?: string; "@_type"?: string }
    | { "@_href"?: string; "@_rel"?: string; "@_type"?: string }[];
};

function toArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/** "Jane Q. Doe" → { given: "Jane Q.", family: "Doe" } */
export function splitName(name: string): Author {
  const parts = cleanText(name).split(" ");
  if (parts.length === 1) return { family: parts[0]!, given: null };
  return { given: parts.slice(0, -1).join(" "), family: parts[parts.length - 1]! };
}

/** Parse an arXiv API Atom feed and map the first entry to PaperMetadata. */
export function parseArxivFeed(xml: string): PaperMetadata | null {
  const feed = parser.parse(xml)?.feed;
  const entry = toArray<AtomEntry>(feed?.entry)[0];
  if (!entry || !entry.title || /^error$/i.test(cleanText(entry.title))) return null;

  const idMatch = String(entry.id ?? "").match(/arxiv\.org\/abs\/(.+?)(v\d+)?$/);
  const arxivId = idMatch ? idMatch[1]! : null;
  const published = entry.published?.slice(0, 10) ?? null;
  const absLink = toArray(entry.link).find((l) => l["@_rel"] === "alternate")?.["@_href"];

  return {
    title: cleanText(entry.title),
    authors: toArray(entry.author)
      .map((a) => a.name)
      .filter((n): n is string => Boolean(n))
      .map(splitName),
    journal: nullable(entry.journal_ref) ?? "arXiv",
    volume: null,
    issue: null,
    pages: null,
    publishedOn: published && /^\d{4}-\d{2}-\d{2}$/.test(published) ? published : null,
    publishedPrecision: "day",
    doi: entry.doi ? String(entry.doi).toLowerCase() : null,
    pmid: null,
    arxivId,
    sourceUrl: absLink ?? (arxivId ? `https://arxiv.org/abs/${arxivId}` : null),
  };
}

export async function fetchArxiv(id: string): Promise<PaperMetadata | null> {
  const url = new URL("https://export.arxiv.org/api/query");
  url.searchParams.set("id_list", id);
  url.searchParams.set("max_results", "1");

  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`arXiv responded ${res.status}`);
  return parseArxivFeed(await res.text());
}
