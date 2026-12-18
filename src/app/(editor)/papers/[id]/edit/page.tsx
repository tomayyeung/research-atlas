import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EditorSkeleton } from "@/components/editor/chrome/EditorSkeleton";
import { NotesEditor } from "@/components/editor/NotesEditor";
import { requireUser } from "@/lib/auth";
import { getEditorData } from "@/lib/data/notes";

export const metadata: Metadata = { title: "Edit notes" };

async function EditorLoader({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const data = await getEditorData(id);
  if (!data) notFound();
  return <NotesEditor data={data} />;
}

/** The notes editor. A paper without notes opens on the user's template, saved on the first edit. */
export default function EditNotesPage({ params }: PageProps<"/papers/[id]/edit">) {
  return (
    <Suspense fallback={<EditorSkeleton />}>
      <EditorLoader params={params} />
    </Suspense>
  );
}
