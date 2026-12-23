import { Skeleton } from "@/components/ui/bits";

/** Loading state for the Figures page: title row, filter bar, one paper group of tiles, panel. */
export function FiguresSkeleton() {
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex-1 px-5 pt-3.5">
        <Skeleton className="h-4 w-36" />
        <div className="mt-3 flex items-center gap-2">
          <Skeleton className="h-[26px] w-72" />
          <div className="flex-1" />
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-7 w-28" />
        </div>
        <Skeleton className="mt-3 h-[42px] w-full" />
        <Skeleton className="mt-4 h-7 w-full" />
        <div className="mt-3 flex flex-wrap gap-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-[214px] w-[190px]" />
          ))}
        </div>
      </div>
      <div className="hidden w-[400px] border-l border-line bg-surface lg:block" />
    </div>
  );
}
