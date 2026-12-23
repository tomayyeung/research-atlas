import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EditorSkeleton } from "@/components/editor/chrome/EditorSkeleton";
import { NotesEditor } from "@/components/editor/NotesEditor";
import { requireUser } from "@/lib/auth";
import { getEditorData } from "@/lib/data/notes";

export const metadata: Metadata = { title: "Edit notes" };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function EditorLoader({ params, searchParams }: PageProps<"/papers/[id]/edit">) {
  await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const data = await getEditorData(id);
  if (!data) notFound();
  const block = first(query.block);
  return <NotesEditor data={data} focusBlock={block && block.length <= 100 ? block : null} />;
}

/**
 * The notes editor. A paper without notes opens on the user's template, saved on the first edit.
 * `?block={id}` ("Open in notes" on the Figures page) selects that block once loaded.
 */
export default function EditNotesPage(props: PageProps<"/papers/[id]/edit">) {
  return (
    <Suspense fallback={<EditorSkeleton />}>
      <EditorLoader {...props} />
    </Suspense>
  );
}
