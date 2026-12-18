"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/library", label: "Library", match: (p: string) => p === "/library" || p.startsWith("/papers") },
  { href: "/figures", label: "Figures", match: (p: string) => p.startsWith("/figures") },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex items-center gap-4" aria-label="Main">
      {LINKS.map((link) => {
        const active = link.match(pathname);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={clsx("text-body", active ? "text-chrome-fg" : "text-chrome-muted hover:text-chrome-fg")}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Static links shown while the active route is resolved (no active state). */
export function NavLinksFallback() {
  return (
    <nav className="flex items-center gap-4" aria-label="Main">
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} className="text-body text-chrome-muted hover:text-chrome-fg">
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
