import { Skeleton } from "@/components/ui/bits";

/** Loading state of the editor screen: same frame as the editor (bar, toolbar, three columns, status bar). */
export function EditorSkeleton() {
  return (
    <div className="flex h-screen flex-col overflow-hidden" aria-busy aria-label="Loading the editor">
      <div className="flex h-[52px] shrink-0 items-center gap-3 bg-chrome pr-4 pl-3">
        <div className="h-4 w-24 animate-pulse bg-chrome-2" />
        <span aria-hidden className="h-[22px] w-px bg-chrome-line" />
        <div className="flex flex-col gap-1">
          <div className="h-2.5 w-20 animate-pulse bg-chrome-2" />
          <div className="h-3.5 w-[360px] animate-pulse bg-chrome-2" />
        </div>
        <div className="flex-1" />
        <div className="h-7 w-[86px] animate-pulse bg-chrome-2" />
        <div className="h-7 w-[60px] animate-pulse bg-chrome-2" />
        <div className="h-7 w-[71px] animate-pulse bg-chrome-2" />
      </div>
      <div className="flex h-[39px] shrink-0 items-center gap-2 border-b border-line bg-surface px-3">
        <Skeleton className="h-5 w-14" />
        <Skeleton className="h-7 w-[118px]" />
        <Skeleton className="h-5 w-[420px]" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex w-[200px] shrink-0 flex-col gap-2 border-r border-line bg-surface px-3.5 py-4">
          <Skeleton className="mb-1 h-3 w-24" />
          {Array.from({ length: 9 }, (_, i) => (
            <Skeleton key={i} className="h-4" />
          ))}
        </div>
        <div className="min-w-0 flex-1 bg-canvas">
          <div className="mx-auto my-6 flex w-[calc(100%-48px)] max-w-[720px] flex-col gap-3 border border-line bg-surface px-10 pt-9 pb-[60px]">
            <Skeleton className="h-[26px] w-1/3" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="mt-3 h-[26px] w-1/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
        <div className="flex w-[340px] shrink-0 flex-col gap-3 border-l border-line bg-surface px-4 py-3">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      </div>
      <div className="h-[27px] shrink-0 border-t border-line bg-surface" />
    </div>
  );
}
