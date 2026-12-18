"use client";

import { formatDateTime, formatDay, formatModifiedLong, formatModifiedShort, formatRelative } from "@/lib/format";

const formats = {
  short: formatModifiedShort,
  long: formatModifiedLong,
  datetime: formatDateTime,
  day: formatDay,
  relative: formatRelative,
};

/**
 * A timestamp shown in the viewer's local time zone. The server renders its best guess; the
 * browser re-renders with its own zone (hydration warnings for the text are expected).
 */
export function LocalDate({
  iso,
  format,
  className,
}: {
  iso: string;
  format: keyof typeof formats;
  className?: string;
}) {
  return (
    <time dateTime={iso} title={formatDateTime(iso)} className={className} suppressHydrationWarning>
      {formats[format](iso)}
    </time>
  );
}
