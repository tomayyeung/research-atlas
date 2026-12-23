import { Skeleton } from "@/components/ui/bits";

/** Loading state of the PDF viewer: same frame (bar, tools, thumbnails · page · highlights). */
export function ViewerSkeleton() {
  return (
    <div className="flex h-screen flex-col overflow-hidden" aria-busy aria-label="Loading the PDF viewer">
      <div className="flex h-[52px] shrink-0 items-center gap-3 bg-chrome pr-4 pl-3">
        <div className="h-4 w-36 animate-pulse bg-chrome-2" />
        <span aria-hidden className="h-[22px] w-px bg-chrome-line" />
        <div className="flex flex-col gap-1">
          <div className="h-2.5 w-28 animate-pulse bg-chrome-2" />
          <div className="h-3.5 w-[360px] animate-pulse bg-chrome-2" />
        </div>
        <div className="flex-1" />
        <div className="h-7 w-[92px] animate-pulse bg-chrome-2" />
        <div className="h-7 w-[64px] animate-pulse bg-chrome-2" />
      </div>
      <div className="flex h-[39px] shrink-0 items-center gap-2 border-b border-line bg-surface px-3">
        <Skeleton className="h-5 w-[420px]" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex w-[150px] shrink-0 flex-col items-center gap-3 border-r border-line bg-surface py-3.5">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-[128px] w-[100px]" />
          ))}
        </div>
        <div className="flex flex-1 justify-center bg-canvas pt-5">
          <div className="h-[880px] w-[680px] animate-pulse bg-surface" />
        </div>
        <div className="flex w-[340px] shrink-0 flex-col gap-2 border-l border-line bg-surface px-4 py-3">
          <Skeleton className="h-5 w-32" />
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      </div>
    </div>
  );
}
