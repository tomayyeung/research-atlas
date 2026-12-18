import { describe, expect, it } from "vitest";
import type { Tag } from "@/lib/domain";
import {
  NO_FILTERS,
  applyFilters,
  filtersToSearch,
  hasActiveFilters,
  parseFilters,
  tagUsage,
} from "@/lib/library-filters";

const TYPES = {
  topic: { id: "type-topic", name: "Topic", color: "gray", position: 0 },
  gene: { id: "type-gene", name: "Gene", color: "blue", position: 1 },
  organism: { id: "type-organism", name: "Organism", color: "violet", position: 2 },
} as const satisfies Record<string, Tag["type"]>;
const T = (id: string, name: string, type: Tag["type"] = TYPES.topic): Tag => ({ id: id.padEnd(36, "0"), name, type });
const tags = {
  mito: T("a", "Mitophagy"),
  pink1: T("b", "PINK1", TYPES.gene),
  human: T("c", "Human", TYPES.organism),
};

const papers = [
  {
    id: "p1",
    starred: true,
    recommended: true,
    myResearch: false,
    year: 2023,
    status: "complete" as const,
    tags: [tags.mito, tags.pink1, tags.human],
  },
  {
    id: "p2",
    starred: false,
    recommended: false,
    myResearch: true,
    year: 2021,
    status: "draft" as const,
    tags: [tags.human],
  },
  {
    id: "p3",
    starred: true,
    recommended: false,
    myResearch: false,
    year: null,
    status: "in_progress" as const,
    tags: [tags.mito],
  },
];

const ids = (list: { id: string }[]) => list.map((p) => p.id);

describe("applyFilters", () => {
  it("returns everything with no filters", () => {
    expect(ids(applyFilters(papers, NO_FILTERS, null))).toEqual(["p1", "p2", "p3"]);
  });

  it("filters by quick flag", () => {
    expect(ids(applyFilters(papers, { ...NO_FILTERS, flag: "starred" }, null))).toEqual(["p1", "p3"]);
    expect(ids(applyFilters(papers, { ...NO_FILTERS, flag: "my_research" }, null))).toEqual(["p2"]);
  });

  it("requires every selected tag", () => {
    expect(ids(applyFilters(papers, { ...NO_FILTERS, tagIds: [tags.mito.id] }, null))).toEqual(["p1", "p3"]);
    expect(ids(applyFilters(papers, { ...NO_FILTERS, tagIds: [tags.mito.id, tags.human.id] }, null))).toEqual(["p1"]);
  });

  it("matches any selected status", () => {
    expect(ids(applyFilters(papers, { ...NO_FILTERS, statuses: ["draft", "complete"] }, null))).toEqual(["p1", "p2"]);
  });

  it("filters by year range and excludes undated papers", () => {
    expect(ids(applyFilters(papers, { ...NO_FILTERS, yearFrom: 2022 }, null))).toEqual(["p1"]);
    expect(ids(applyFilters(papers, { ...NO_FILTERS, yearTo: 2022 }, null))).toEqual(["p2"]);
  });

  it("restricts to search matches in rank order", () => {
    expect(ids(applyFilters(papers, NO_FILTERS, ["p3", "p1"]))).toEqual(["p3", "p1"]);
    expect(ids(applyFilters(papers, { ...NO_FILTERS, flag: "starred" }, ["p2", "p3"]))).toEqual(["p3"]);
    expect(ids(applyFilters(papers, NO_FILTERS, []))).toEqual([]);
  });
});

describe("URL round trip", () => {
  it("serializes and parses filters", () => {
    const filters = {
      flag: "starred" as const,
      tagIds: [tags.mito.id],
      yearFrom: 2020,
      yearTo: 2023,
      statuses: ["complete" as const],
    };
    const search = filtersToSearch(filters, { q: "pink1", paper: "p1" });
    const parsed = parseFilters(new URLSearchParams(search));
    expect(parsed).toEqual(filters);
    expect(new URLSearchParams(search).get("q")).toBe("pink1");
  });

  it("ignores invalid values", () => {
    expect(parseFilters(new URLSearchParams("flag=bogus&tag=x&from=20&status=done"))).toEqual(NO_FILTERS);
  });

  it("reports whether anything is active", () => {
    expect(hasActiveFilters(NO_FILTERS)).toBe(false);
    expect(hasActiveFilters(NO_FILTERS, "x")).toBe(true);
    expect(hasActiveFilters({ ...NO_FILTERS, statuses: ["draft"] })).toBe(true);
  });
});

describe("tagUsage", () => {
  it("counts papers per tag, most used first", () => {
    expect(tagUsage(papers).map((t) => [t.name, t.count])).toEqual([
      ["Human", 2],
      ["Mitophagy", 2],
      ["PINK1", 1],
    ]);
  });
});
