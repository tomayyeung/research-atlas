import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-10 shrink-0 items-center gap-2 bg-chrome pl-4">
        <span className="flex size-[22px] items-center justify-center bg-teal text-tag text-on-accent">RA</span>
        <span className="text-title text-chrome-fg">Research Atlas</span>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-[12vh]">
        <div className="w-full max-w-[360px] border border-line bg-surface">{children}</div>
      </main>
    </div>
  );
}
