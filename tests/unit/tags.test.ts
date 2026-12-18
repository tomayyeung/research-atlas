import { describe, expect, it } from "vitest";
import {
  nextTagColor,
  normalizeName,
  sortTags,
  sortTagTypes,
  detailTagRows,
  type Tag,
  type TagType,
} from "@/lib/domain";
import { suggestTags } from "@/lib/tag-suggestions";

const type = (id: string, name: string, position: number, color: TagType["color"] = "gray"): TagType => ({
  id,
  name,
  color,
  position,
});
const topic = type("t1", "Topic", 0);
const gene = type("t2", "Gene", 1, "blue");
const organism = type("t3", "Organism", 2, "violet");
const tag = (id: string, name: string, t: TagType): Tag => ({ id, name, type: t });

describe("normalizeName", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeName("  Cell \t  line\n")).toBe("Cell line");
    expect(normalizeName("   ")).toBe("");
  });
});

describe("sorting", () => {
  it("orders types by position, then name", () => {
    const a = type("a", "Zeta", 1);
    const b = type("b", "Alpha", 1);
    expect(sortTagTypes([organism, a, topic, b]).map((t) => t.name)).toEqual(["Topic", "Alpha", "Zeta", "Organism"]);
  });

  it("orders tags by their type's position, then by name", () => {
    const tags = [
      tag("1", "Human", organism),
      tag("2", "PINK1", gene),
      tag("3", "Mitophagy", topic),
      tag("4", "Autophagy", topic),
    ];
    expect(sortTags(tags).map((t) => t.name)).toEqual(["Autophagy", "Mitophagy", "PINK1", "Human"]);
  });
});

describe("nextTagColor", () => {
  it("picks the least used color, in palette order", () => {
    expect(nextTagColor([])).toBe("gray");
    expect(nextTagColor([{ color: "gray" }])).toBe("blue");
    expect(nextTagColor([{ color: "gray" }, { color: "blue" }, { color: "amber" }])).toBe("violet");
    const all = (["gray", "blue", "amber", "violet", "teal"] as const).map((color) => ({ color }));
    expect(nextTagColor(all)).toBe("gray");
    expect(nextTagColor([...all, { color: "gray" }])).toBe("blue");
  });
});

describe("detailTagRows", () => {
  const technique = type("t4", "technique", 3, "teal");
  const tags = [tag("1", "Human", organism), tag("2", "Mouse", organism), tag("3", "PINK1", gene)];

  it("lists the paper's tags for each row the user has a matching type for (case-insensitive)", () => {
    expect(detailTagRows(tags, [topic, gene, organism, technique])).toEqual([
      { label: "Organism", values: ["Human", "Mouse"] },
      { label: "Methods", values: [] },
    ]);
  });

  it("decides by the user's types, not the paper's tags", () => {
    expect(detailTagRows([], [organism])).toEqual([{ label: "Organism", values: [] }]);
    expect(detailTagRows(tags, [topic, gene])).toEqual([]);
  });
});

describe("suggestTags", () => {
  const options = [
    { id: "a", name: "Mitophagy", count: 3 },
    { id: "b", name: "Parkinson's disease", count: 2 },
    { id: "c", name: "Autophagy", count: 5 },
    { id: "d", name: "Mitochondrial import", count: 1 },
    { id: "e", name: "Selective autophagy", count: 0 },
  ];
  const none = new Set<string>();

  it("offers every tag of the type, most used first, before anything is typed", () => {
    const list = suggestTags(options, "", none);
    expect(list.matches.map((m) => m.id)).toEqual(["c", "a", "b", "d", "e"]);
    expect(list.create).toBeNull();
    expect(list.alreadyAdded).toBe(false);
  });

  it("leaves out tags already on the paper", () => {
    const list = suggestTags(options, "", new Set(["autophagy", "mitophagy"]));
    expect(list.matches.map((m) => m.id)).toEqual(["b", "d", "e"]);
  });

  it("ranks exact, then prefix, then word-start, then substring matches, ahead of usage", () => {
    const ranked = [
      { id: "contains", name: "Macroautophagy", count: 9 },
      { id: "word", name: "Selective autophagy", count: 7 },
      { id: "prefix", name: "Autophagy flux", count: 5 },
      { id: "exact", name: "Autophagy", count: 0 },
    ];
    expect(suggestTags(ranked, "autophagy", none).matches.map((m) => m.id)).toEqual([
      "exact",
      "prefix",
      "word",
      "contains",
    ]);
    expect(suggestTags(ranked, "AUTO", none).matches.map((m) => m.id)).toEqual(["prefix", "exact", "word", "contains"]);
  });

  it("orders matches of the same rank by usage", () => {
    expect(suggestTags(options, "auto", none).matches.map((m) => m.id)).toEqual(["c", "e"]);
    expect(suggestTags(options, "mito", none).matches.map((m) => m.id)).toEqual(["a", "d"]);
    expect(suggestTags(options, "phagy", none).matches.map((m) => m.id)).toEqual(["c", "a", "e"]);
    expect(suggestTags(options, "autophagy", none).matches.map((m) => m.id)).toEqual(["c", "e"]);
  });

  it("offers to create a new tag unless the name exists or is already added", () => {
    expect(suggestTags(options, "  Lysosome  biology ", none).create).toBe("Lysosome biology");
    expect(suggestTags(options, "mitophagy", none).create).toBeNull();
    const added = suggestTags([], "Yeast", new Set(["yeast"]));
    expect(added.create).toBeNull();
    expect(added.alreadyAdded).toBe(true);
  });

  it("caps the list", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ id: String(i), name: `Tag ${i}`, count: 0 }));
    expect(suggestTags(many, "", none).matches).toHaveLength(50);
  });
});
