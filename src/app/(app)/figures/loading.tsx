import { FiguresSkeleton } from "@/components/figures/FiguresSkeleton";

export default function FiguresLoading() {
  return (
    <div className="flex h-[calc(100vh-40px)] flex-col">
      <FiguresSkeleton />
    </div>
  );
}
