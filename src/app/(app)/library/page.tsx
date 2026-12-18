import type { Metadata } from "next";
import { Suspense } from "react";
import { LibraryView } from "@/components/library/LibraryView";
import { Skeleton } from "@/components/ui/bits";
import { requireUser } from "@/lib/auth";
import { listLibraryPapers, searchPaperIds } from "@/lib/data/papers";
import { listTagTypes } from "@/lib/data/tags";

export const metadata: Metadata = { title: "Library" };

async function LibraryContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 200) : "";

  const [papers, tagTypes, searchMatches] = await Promise.all([
    listLibraryPapers(),
    listTagTypes(),
    query ? searchPaperIds(query) : Promise.resolve(null),
  ]);

  return <LibraryView papers={papers} tagTypes={tagTypes} query={query} searchMatches={searchMatches} />;
}

function LibrarySkeleton() {
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex-1 px-5 pt-3.5">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="mt-4 h-[26px] w-64" />
        <Skeleton className="mt-3 h-[42px] w-full" />
        <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-[230px]" />
          ))}
        </div>
      </div>
      <div className="hidden w-[420px] border-l border-line bg-surface lg:block" />
    </div>
  );
}

export default function LibraryPage({ searchParams }: PageProps<"/library">) {
  return (
    <div className="flex h-[calc(100vh-40px)] flex-col">
      <Suspense fallback={<LibrarySkeleton />}>
        <LibraryContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
