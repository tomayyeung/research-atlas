import { formatDay } from "@/lib/format";

/** Shape of an IANA zone name ("UTC", "Europe/London", "America/Argentina/Buenos_Aires", "Etc/GMT+5"). */
const ZONE = /^[A-Za-z][A-Za-z0-9_+-]{0,40}(\/[A-Za-z0-9_+-]{1,40}){0,2}$/;

/** A time zone name Intl accepts (from a `?tz=` parameter), or undefined. */
export function parseTimeZone(value: string | null | undefined): string | undefined {
  if (!value || !ZONE.test(value)) return undefined;
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/** "15 Dec 2026": the calendar day of `date` in `timeZone` (UTC when unset). */
export function formatDayInZone(date: Date, timeZone = "UTC"): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  // Same wording as the app's dates: formatDay on that calendar day (as a local date).
  return formatDay(new Date(part("year"), part("month") - 1, part("day")).toISOString());
}
