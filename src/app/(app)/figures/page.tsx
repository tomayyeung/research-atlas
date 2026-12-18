import type { Metadata } from "next";
import { Icon } from "@/components/icons/Icon";
import { ButtonLink } from "@/components/ui/Button";

export const metadata: Metadata = { title: "Figures" };

/** Placeholder until milestone M4 (Figures page, design 73:2138). */
export default function FiguresPage() {
  return (
    <div className="px-5 pt-3.5">
      <h1 className="mt-6 text-page-title">Figures</h1>
      <div className="mt-4 flex flex-col items-center gap-2 border border-line bg-surface px-6 py-16 text-center">
        <Icon name="image" size={32} className="text-fg-3" />
        <p className="text-title">The Figures page arrives in milestone M4</p>
        <p className="max-w-[420px] text-body-sm text-fg-3">
          It will show every figure across your papers, grouped by paper, with captions, interpretations and linked
          findings.
        </p>
        <ButtonLink href="/library" icon="arrow-left" className="mt-2">
          Back to Library
        </ButtonLink>
      </div>
    </div>
  );
}
