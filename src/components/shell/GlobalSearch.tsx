"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";

/** True when the user is typing somewhere, so single-key shortcuts should be ignored. */
export function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)));
}

/**
 * Global search (titles, authors, DOIs, notes, captions). Press "/" anywhere to focus it.
 * Submitting opens the Library filtered by the query (server-side full-text search).
 */
export function GlobalSearch() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const inputRef = useRef<HTMLInputElement>(null);
  const urlQuery = pathname === "/library" ? (params.get("q") ?? "") : "";
  const [value, setValue] = useState(urlQuery);
  const [lastUrlQuery, setLastUrlQuery] = useState(urlQuery);

  // Keep the field in sync when the query changes elsewhere (e.g. the Library keyword filter).
  if (urlQuery !== lastUrlQuery) {
    setLastUrlQuery(urlQuery);
    setValue(urlQuery);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form
      role="search"
      className="flex h-7 w-[400px] min-w-[180px] shrink items-center gap-1.5 border border-chrome-line bg-chrome-2 pr-1.5 pl-2 focus-within:border-chrome-muted"
      onSubmit={(e) => {
        e.preventDefault();
        const q = value.trim();
        router.push(q ? `/library?q=${encodeURIComponent(q)}` : "/library");
        inputRef.current?.blur();
      }}
    >
      <Icon name="search" size={14} className="text-chrome-muted" />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && inputRef.current?.blur()}
        placeholder="Search papers, authors, DOIs, notes"
        aria-label="Search papers, authors, DOIs, notes and captions"
        className="min-w-0 flex-1 bg-transparent text-body-sm text-chrome-fg placeholder:text-chrome-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd className="border border-chrome-line px-[5px] font-mono text-mono-sm text-chrome-muted">/</kbd>
    </form>
  );
}
