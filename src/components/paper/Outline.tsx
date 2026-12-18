"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";

export type OutlineEntry = { id: string; title: string; filled: boolean };

/**
 * "On this page" outline with scroll-spy (design 52:807). The current section is the last
 * heading that has scrolled past the top of the viewport (below the sticky header).
 */
export function Outline({ entries, emptyMessage }: { entries: OutlineEntry[]; emptyMessage?: string }) {
  const [current, setCurrent] = useState<string | null>(entries[0]?.id ?? null);

  useEffect(() => {
    if (entries.length === 0) return;
    const OFFSET = 120;
    const update = () => {
      let active = entries[0]!.id;
      for (const entry of entries) {
        const el = document.getElementById(entry.id);
        if (el && el.getBoundingClientRect().top - OFFSET <= 0) active = entry.id;
      }
      // At the very bottom, the last section is current even if its heading can't reach the top.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        active = entries[entries.length - 1]!.id;
      }
      setCurrent(active);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [entries]);

  if (entries.length === 0) {
    return <p className="text-caption text-fg-3">{emptyMessage}</p>;
  }

  return (
    <ol className="flex flex-col gap-0.5">
      {entries.map((entry) => {
        const isCurrent = entry.id === current;
        return (
          <li key={entry.id}>
            <a
              href={`#${entry.id}`}
              aria-current={isCurrent ? "location" : undefined}
              onClick={(e) => {
                const el = document.getElementById(entry.id);
                if (!el) return;
                e.preventDefault();
                el.scrollIntoView({ behavior: "smooth", block: "start" });
                history.replaceState(null, "", `#${entry.id}`);
                setCurrent(entry.id);
              }}
              className={clsx(
                "flex h-[26px] items-center gap-2 py-1 pr-2 pl-2.5",
                isCurrent
                  ? "border-l-2 border-neutral-strong bg-selected pl-2 text-label text-fg"
                  : "text-body-sm hover:bg-selected/60",
                !isCurrent && (entry.filled ? "text-fg" : "text-fg-3"),
              )}
            >
              <span
                aria-hidden
                className={clsx("size-[7px] shrink-0", entry.filled ? "bg-ok" : "border border-draft")}
              />
              <span className="min-w-0 flex-1 truncate">{entry.title}</span>
              <span className="sr-only">{entry.filled ? "(has notes)" : "(empty)"}</span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
