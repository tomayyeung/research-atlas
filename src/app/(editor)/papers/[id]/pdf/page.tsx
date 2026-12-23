import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PdfViewerScreen } from "@/components/viewer/PdfViewerScreen";
import { ViewerSkeleton } from "@/components/viewer/ViewerSkeleton";
import { requireUser } from "@/lib/auth";
import { getViewerData } from "@/lib/data/pdf";
import { parseViewerOrigin, parseViewerTool } from "@/lib/pdf/links";

export const metadata: Metadata = { title: "PDF" };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function ViewerLoader({ params, searchParams }: PageProps<"/papers/[id]/pdf">) {
  await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const data = await getViewerData(id, { figureId: first(query.figure) });
  if (!data) notFound();

  const page = Number(first(query.page));
  const highlight = first(query.highlight);
  return (
    <PdfViewerScreen
      data={data}
      from={parseViewerOrigin(first(query.from))}
      initialPage={Number.isInteger(page) && page >= 1 ? page : (data.figure?.page ?? null)}
      initialHighlightId={highlight && /^[0-9a-f-]{36}$/i.test(highlight) ? highlight : null}
      initialTool={parseViewerTool(first(query.tool))}
      openFind={first(query.find) === "1"}
    />
  );
}

/**
 * Full-screen PDF viewer (brief §6.7): read the paper, highlight passages, insert quotes into the
 * notes, capture figures. Query: page, highlight, figure (Show in PDF), tool=capture, from, find.
 */
export default function PdfViewerPage(props: PageProps<"/papers/[id]/pdf">) {
  return (
    <Suspense fallback={<ViewerSkeleton />}>
      <ViewerLoader {...props} />
    </Suspense>
  );
}
