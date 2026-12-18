import { describe, expect, it } from "vitest";
import { dayLabel, formatWords, groupByDay, REASONS, sameJson, timeOf } from "@/components/history/versions";

// Local-time dates, so the tests pass in any time zone.
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const NOW = new Date(2026, 11, 15, 14, 30);

describe("dayLabel", () => {
  it("says Today and Yesterday by local calendar day", () => {
    expect(dayLabel(at(2026, 12, 15, 0, 5), NOW)).toBe("Today");
    expect(dayLabel(at(2026, 12, 14, 23, 59), NOW)).toBe("Yesterday");
  });

  it("shows weekday and date, with the year only for other years", () => {
    expect(dayLabel(at(2026, 12, 13), NOW)).toBe("Sun 13 Dec");
    expect(dayLabel(at(2025, 12, 31), NOW)).toBe("Wed 31 Dec 2025");
  });

  it("handles Yesterday across a month boundary", () => {
    expect(dayLabel(at(2026, 11, 30, 9), new Date(2026, 11, 1, 8))).toBe("Yesterday");
  });
});

describe("groupByDay", () => {
  it("groups newest-first versions by day and keeps their order", () => {
    const versions = [
      { id: "a", createdAt: at(2026, 12, 15, 10, 42) },
      { id: "b", createdAt: at(2026, 12, 15, 9, 0) },
      { id: "c", createdAt: at(2026, 12, 14, 18, 0) },
      { id: "d", createdAt: at(2026, 12, 1, 8, 0) },
    ];
    const groups = groupByDay(versions, NOW);
    expect(groups.map((g) => g.label)).toEqual(["Today", "Yesterday", "Tue 1 Dec"]);
    expect(groups.map((g) => g.items.map((v) => v.id))).toEqual([["a", "b"], ["c"], ["d"]]);
  });

  it("returns no groups for no versions", () => {
    expect(groupByDay([], NOW)).toEqual([]);
  });
});

describe("formatting", () => {
  it("formats local times with leading zeros", () => {
    expect(timeOf(at(2026, 12, 15, 9, 5))).toBe("09:05");
  });

  it("formats word counts", () => {
    expect(formatWords(1840)).toBe("1,840 words");
    expect(formatWords(1)).toBe("1 word");
    expect(formatWords(0)).toBe("0 words");
    expect(formatWords(null)).toBeNull();
  });

  it("labels every reason", () => {
    expect(Object.fromEntries(Object.entries(REASONS).map(([reason, r]) => [reason, r.label]))).toEqual({
      done: "Done",
      leave: "Left the editor",
      auto: "Autosave",
      restore: "Restored",
      before_restore: "Before restore",
      discard: "Discarded edits",
      overwritten: "Replaced by another session",
      legacy: "Earlier version",
    });
    // Seeded and pre-editor versions don't claim to come from the editor.
    expect(REASONS.legacy.description).not.toMatch(/Done|editor\./);
  });
});

describe("sameJson", () => {
  it("ignores key order but not values", () => {
    const doc = { type: "doc", content: [{ type: "paragraph", attrs: { id: "x" }, content: [] }] };
    const reordered = { content: [{ content: [], attrs: { id: "x" }, type: "paragraph" }], type: "doc" };
    expect(sameJson(doc, reordered)).toBe(true);
    expect(sameJson(doc, { ...doc, content: [] })).toBe(false);
  });

  it("treats missing and undefined keys alike, and arrays as ordered", () => {
    expect(sameJson({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(sameJson([1, 2], [2, 1])).toBe(false);
    expect(sameJson([], {})).toBe(false);
    expect(sameJson(null, {})).toBe(false);
  });
});
