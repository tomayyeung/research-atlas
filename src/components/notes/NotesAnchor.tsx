"use client";

import type { ReactNode } from "react";
import { flashElement } from "@/lib/flash";

/**
 * A link to another place in the same rendered notes: a finding's figure, a footnote and back.
 *
 * A plain `#id` link adds a history entry the App Router can't restore: after leaving the page
 * from it, Back showed the URL of this page over the next page's content. This adds the entry with
 * `history.pushState` instead (Next copies its state into it), then scrolls to the target inside
 * these notes, not to an element with the same id in a page Next keeps hidden. Modified clicks
 * (new tab) and targets that aren't rendered fall back to the plain link.
 */
export function NotesAnchor({
  target,
  emphasize = false,
  className,
  title,
  "aria-label": ariaLabel,
  children,
}: {
  /** The id of the element to go to, inside the same `.notes-doc`. */
  target: string;
  /** Center the target and flash it, as links to a block of the notes do (EntryBody). */
  emphasize?: boolean;
  className?: string;
  title?: string;
  "aria-label"?: string;
  children: ReactNode;
}) {
  const hash = `#${encodeURIComponent(target)}`;
  return (
    <a
      href={hash}
      title={title}
      aria-label={ariaLabel}
      className={className}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const el = e.currentTarget.closest(".notes-doc")?.querySelector(`[id="${CSS.escape(target)}"]`);
        if (!el || el.getClientRects().length === 0) return;
        e.preventDefault();
        if (window.location.hash !== hash) window.history.pushState(null, "", hash);
        el.scrollIntoView({ block: emphasize ? "center" : "start" });
        if (emphasize) flashElement(el);
      }}
    >
      {children}
    </a>
  );
}
