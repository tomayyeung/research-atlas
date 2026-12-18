import { formatCount } from "@/lib/format";
import { clockTime } from "./shortcuts";

/** Status bar (design 52:1920): counts on the left, a writing tip on the right. */
export function StatusBar({
  words,
  sectionsFilled,
  sectionsTotal,
  savedAt,
}: {
  words: number;
  sectionsFilled: number;
  sectionsTotal: number;
  /** Last autosave in this session, if any. */
  savedAt: string | null;
}) {
  const parts = [
    `${formatCount(words)} ${words === 1 ? "word" : "words"}`,
    sectionsTotal > 0 ? `${sectionsFilled} of ${sectionsTotal} sections filled` : null,
    savedAt ? `autosaved ${clockTime(savedAt)}` : null,
  ].filter(Boolean);
  return (
    <footer className="flex h-[27px] shrink-0 items-center gap-3 border-t border-line bg-surface px-4 text-caption text-fg-3">
      <p className="shrink-0" suppressHydrationWarning>
        {parts.join(" · ")}
      </p>
      <span className="flex-1" />
      <p className="min-w-0 truncate">
        Tip: type / to add a block. Markdown shortcuts like **bold**, # heading and - list also work.
      </p>
    </footer>
  );
}
