import type { Metadata } from "next";
import { Suspense } from "react";
import { FiguresSkeleton } from "@/components/figures/FiguresSkeleton";
import { FiguresView } from "@/components/figures/FiguresView";
import { requireUser } from "@/lib/auth";
import { getFiguresPageData } from "@/lib/data/figures";
import { idParam } from "@/lib/figures/view";

export const metadata: Metadata = { title: "Figures" };

async function FiguresContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const [params, data] = await Promise.all([searchParams, getFiguresPageData()]);
  return <FiguresView data={data} paperParam={idParam(params.paper)} figureParam={idParam(params.figure)} />;
}

/** Figures (brief §6.8, design 73:2138). `?paper=` filters to a paper; `?figure=` selects a figure. */
export default function FiguresPage({ searchParams }: PageProps<"/figures">) {
  return (
    <div className="flex h-[calc(100vh-40px)] flex-col">
      <Suspense fallback={<FiguresSkeleton />}>
        <FiguresContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
