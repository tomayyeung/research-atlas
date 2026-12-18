import type { NoteVersionReason } from "@/lib/data/notes";
import { formatCount } from "@/lib/format";

/**
 * Pure helpers for the History page: reason labels, grouping versions by local day, and deciding
 * whether a version is the same as the current notes.
 */

export const REASONS: Record<NoteVersionReason, { label: string; description: string }> = {
  done: { label: "Done", description: "Saved when you clicked Done in the editor." },
  leave: { label: "Left the editor", description: "Your notes when you went back to the entry from the editor." },
  auto: {
    label: "Autosave",
    description: "Kept automatically while you were editing (at most one every 5 minutes).",
  },
  restore: { label: "Restored", description: "An earlier version you restored." },
  before_restore: {
    label: "Before restore",
    description: "Your notes just before you restored an earlier version.",
  },
  discard: { label: "Discarded edits", description: "Edits you threw away with Cancel in the editor." },
  overwritten: {
    label: "Replaced by another session",
    description: "Notes saved from another tab or device, kept when you chose Keep mine to save over them.",
  },
  legacy: { label: "Earlier version", description: "A version saved before the notes editor existed." },
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const pad = (n: number) => String(n).padStart(2, "0");

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "10:42" in local time. */
export function timeOf(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** "Today", "Yesterday", "Mon 14 Dec", or "Mon 14 Dec 2025" for other years (local time). */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(date) === dayKey(now)) return "Today";
  if (dayKey(date) === dayKey(yesterday)) return "Yesterday";
  const label = `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return date.getFullYear() === now.getFullYear() ? label : `${label} ${date.getFullYear()}`;
}

export type DayGroup<T> = { key: string; label: string; items: T[] };

/** Group newest-first items into local calendar days, keeping their order. */
export function groupByDay<T extends { createdAt: string }>(items: T[], now: Date = new Date()): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  for (const item of items) {
    const key = dayKey(new Date(item.createdAt));
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, label: dayLabel(item.createdAt, now), items: [item] });
  }
  return groups;
}

/** "1,840 words", "1 word"; null for versions saved before word counts were recorded. */
export function formatWords(count: number | null): string | null {
  if (count === null) return null;
  return `${formatCount(count)} ${count === 1 ? "word" : "words"}`;
}

/** Structural equality for JSON values (key order doesn't matter). */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameJson(item, b[i]));
  }
  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const aKeys = Object.keys(aRecord).filter((k) => aRecord[k] !== undefined);
  const bKeys = Object.keys(bRecord).filter((k) => bRecord[k] !== undefined);
  return aKeys.length === bKeys.length && aKeys.every((k) => sameJson(aRecord[k], bRecord[k]));
}
