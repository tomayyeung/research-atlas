import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { HistoryView } from "@/components/history/HistoryView";
import { Icon } from "@/components/icons/Icon";
import { ButtonLink } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/bits";
import { requireUser } from "@/lib/auth";
import { getEditorData, readNoteVersion, readNoteVersions, type EditorPageData } from "@/lib/data/notes";

export const metadata: Metadata = { title: "Version history" };

function HistoryHeader({ paper }: { paper: EditorPageData["paper"] }) {
  return (
    <>
      <div className="flex h-10 items-center gap-3 px-6">
        <ButtonLink href={`/papers/${paper.id}`} icon="arrow-left" className="py-[3px]!">
          Back to entry
        </ButtonLink>
        <p className="min-w-0 truncate text-body-sm text-fg-2">
          {paper.citation}
          <span className="px-1.5 text-fg-3" aria-hidden>
            ›
          </span>
          <span aria-current="page">Version history</span>
        </p>
      </div>
      <header className="flex flex-col gap-0.5 border-y border-line bg-surface px-6 py-3.5">
        <p className="eyebrow">Version history</p>
        <h1 className="text-page-title">{paper.title}</h1>
        <p className="text-caption text-fg-3">
          Restoring a version replaces your notes with it. The notes it replaces are kept here too, so nothing is lost.
        </p>
      </header>
    </>
  );
}

function EmptyHistory({ paperId, hasNotes }: { paperId: string; hasNotes: boolean }) {
  return (
    <div className="flex-1 px-6 pt-5 pb-8">
      <section
        aria-label="Version history"
        className="mx-auto flex max-w-[880px] flex-col items-center gap-2 border border-line bg-surface px-8 py-[72px] text-center"
      >
        <Icon name="clock" size={32} className="text-fg-2" />
        <p className="text-heading">{hasNotes ? "No saved versions yet" : "No notes for this paper yet"}</p>
        <p className="max-w-[400px] text-body-sm text-fg-2">
          {hasNotes
            ? "A version is saved every few minutes while you edit, and each time you click Done. They appear here so you can look back and restore one."
            : "Create notes on the entry page first. Once you edit them, versions are saved here every few minutes and each time you click Done."}
        </p>
        <div className="mt-2 flex gap-2">
          <ButtonLink href={`/papers/${paperId}`} icon="arrow-left">
            Back to entry
          </ButtonLink>
          {hasNotes && (
            <ButtonLink href={`/papers/${paperId}/edit`} variant="primary" icon="edit">
              Edit notes
            </ButtonLink>
          )}
        </div>
      </section>
    </div>
  );
}

async function HistoryContent({ params, searchParams }: PageProps<"/papers/[id]/history">) {
  await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const requested = typeof query.version === "string" ? query.version : null;

  const [data, versions, requestedVersion] = await Promise.all([
    getEditorData(id),
    readNoteVersions(id),
    requested ? readNoteVersion(requested) : null,
  ]);
  if (!data) notFound();

  const hasNotes = data.notes.exists;
  if (!hasNotes || versions.length === 0) {
    return (
      <>
        <HistoryHeader paper={data.paper} />
        <EmptyHistory paperId={id} hasNotes={hasNotes} />
      </>
    );
  }

  // Open the version in the URL if it belongs to this paper, otherwise the newest one.
  const initial = requestedVersion?.paperId === id ? requestedVersion : await readNoteVersion(versions[0]!.id);

  return (
    <>
      <HistoryHeader paper={data.paper} />
      {/* Next keeps this page's state when it's left and shown again; a new version (after a
          restore, Done or Cancel) should reopen on the server's selection, not the old one. */}
      <HistoryView
        key={versions[0]!.id}
        paper={{ id, citation: data.paper.citation }}
        current={{ revision: data.notes.revision, doc: data.notes.doc }}
        versions={versions}
        initial={initial ? { id: initial.id, doc: initial.doc } : null}
        figures={data.figures}
      />
    </>
  );
}

function HistorySkeleton() {
  return (
    <>
      <div className="flex h-10 items-center gap-3 px-6">
        <Skeleton className="h-6 w-[120px]" />
        <Skeleton className="h-4 w-40" />
      </div>
      <div className="flex flex-col gap-1.5 border-y border-line bg-surface px-6 py-3.5">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-[26px] w-2/3" />
        <Skeleton className="h-3.5 w-1/2" />
      </div>
      <div className="flex flex-1">
        <div className="w-[300px] shrink-0 border-r border-line bg-surface p-4">
          <Skeleton className="h-[320px]" />
        </div>
        <div className="flex-1 px-6 pt-5">
          <Skeleton className="mx-auto h-[480px] max-w-[880px]" />
        </div>
      </div>
    </>
  );
}

export default function VersionHistoryPage(props: PageProps<"/papers/[id]/history">) {
  return (
    <div className="flex min-h-[calc(100vh-40px)] flex-col">
      <Suspense fallback={<HistorySkeleton />}>
        <HistoryContent {...props} />
      </Suspense>
    </div>
  );
}
