import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Icon } from "@/components/icons/Icon";
import { AddPaperButton } from "@/components/add-paper/AddPaperProvider";
import { GlobalSearch } from "./GlobalSearch";
import { NavLinks, NavLinksFallback } from "./NavLinks";

/** Dark global header (brief §6.1, design node 34:1705). */
export function GlobalHeader({ account }: { account: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 flex h-10 shrink-0 items-center gap-4 bg-chrome pr-3 pl-4">
      <Link href="/library" className="flex items-center gap-2" aria-label="Research Atlas — Library">
        <span className="flex size-[22px] items-center justify-center bg-teal text-tag text-on-accent">RA</span>
        <span className="text-title text-chrome-fg">Research Atlas</span>
      </Link>
      <div className="h-5 w-px bg-chrome-line" aria-hidden />
      <Suspense fallback={<NavLinksFallback />}>
        <NavLinks />
      </Suspense>
      <Suspense fallback={<div className="h-7 w-[400px] border border-chrome-line bg-chrome-2" />}>
        <GlobalSearch />
      </Suspense>
      <div className="min-w-px flex-1" />
      <button
        type="button"
        disabled
        className="text-chrome-fg/90 disabled:cursor-default"
        title="Help (coming later)"
        aria-label="Help"
      >
        <Icon name="help" size={16} />
      </button>
      <button
        type="button"
        disabled
        className="text-chrome-fg/90 disabled:cursor-default"
        title="Notifications (coming later)"
        aria-label="Notifications"
      >
        <Icon name="bell" size={16} />
      </button>
      <AddPaperButton />
      {account}
    </header>
  );
}
