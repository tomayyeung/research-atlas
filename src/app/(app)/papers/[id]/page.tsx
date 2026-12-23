import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Icon } from "@/components/icons/Icon";
import { NotesRenderer, writtenAutoSections, type RenderFigure } from "@/components/notes/NotesRenderer";
import { figuresHref } from "@/lib/figures/view";
import { BackToLibrary } from "@/components/paper/BackToLibrary";
import { CreateNotesMenu } from "@/components/paper/CreateNotesMenu";
import { EntryBody } from "@/components/paper/EntryBody";
import { Outline, type OutlineEntry } from "@/components/paper/Outline";
import { PaperHeader } from "@/components/paper/PaperHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/bits";
import { LocalDate } from "@/components/ui/LocalDate";
import { requireUser } from "@/lib/auth";
import { getPaperDetail, getTemplate, type PaperDetail } from "@/lib/data/papers";
import { DEFAULT_TEMPLATE } from "@/lib/domain";
import { formatCount, shortCitation, yearOf } from "@/lib/format";
import { deriveNotes } from "@/lib/notes/derive";
import { viewerHref } from "@/lib/pdf/links";

export const metadata: Metadata = { title: "Paper" };

/** Back to the Library (keeps its filters), the paper's short citation, previous/next. */
function EntryNav({ paper }: { paper: PaperDetail }) {
  const { index, total, prevId, nextId } = paper.position;
  const navLink = "flex items-center gap-1.5 text-body-sm";
  return (
    <div className="flex h-10 items-center gap-3 px-6">
      <BackToLibrary />
      <span aria-current="page" className="min-w-0 truncate text-body-sm text-fg-2">
        {shortCitation(paper.authors, yearOf(paper.publishedOn))}
      </span>
      <div className="flex-1" />
      <nav aria-label="Previous and next paper" className="flex items-center gap-1.5">
        {prevId ? (
          <Link href={`/papers/${prevId}`} className={`${navLink} text-link hover:underline`}>
            <Icon name="chevron-left" size={12} />
            Previous
          </Link>
        ) : (
          <span className={`${navLink} text-fg-3`} aria-disabled>
            <Icon name="chevron-left" size={12} />
            Previous
          </span>
        )}
        <span className="font-mono text-mono-sm text-fg-3">
          Paper {index} of {total}
        </span>
        {nextId ? (
          <Link href={`/papers/${nextId}`} className={`${navLink} text-link hover:underline`}>
            Next
            <Icon name="chevron-right" size={12} />
          </Link>
        ) : (
          <span className={`${navLink} text-fg-3`} aria-disabled>
            Next
            <Icon name="chevron-right" size={12} />
          </span>
        )}
      </nav>
    </div>
  );
}

async function EntryContent({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const [paper, template] = await Promise.all([getPaperDetail(id), getTemplate()]);
  if (!paper) notFound();

  const derived = paper.notes ? deriveNotes(paper.notes.doc) : null;
  // Auto sections (Paper details, Tags) appear in the notes, and so in the outline, only when
  // something is written under them.
  const writtenAuto = paper.notes ? writtenAutoSections(paper.notes.doc.content) : new Set<string>();
  const visibleSections = derived?.sections.filter((s) => !s.auto || writtenAuto.has(s.id)) ?? [];
  const outline: OutlineEntry[] = visibleSections.map((s) => ({ id: s.id, title: s.title, filled: s.filled }));
  if (derived?.footnotes.length) outline.push({ id: "footnotes", title: "Footnotes", filled: true });

  const figures = new Map<string, RenderFigure>(
    [...paper.figures.values()].map((f) => [f.id, { url: f.url, label: f.label, caption: f.caption }]),
  );
  const citation = shortCitation(paper.authors, yearOf(paper.publishedOn));
  const filledCount = derived?.sections.filter((s) => s.filled).length ?? 0;

  const notesCard = (
    <section aria-label="Notes" className="mx-auto max-w-[880px] border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line py-2.5 pr-4 pl-6">
        <h2 className="text-heading">Notes</h2>
        <p className="text-caption text-fg-3">
          {paper.notes ? (
            <>
              {formatCount(paper.notes.wordCount)} words · edited{" "}
              <LocalDate iso={paper.notes.lastEditedAt} format="relative" />
            </>
          ) : (
            "No notes yet"
          )}
        </p>
        <div className="flex-1" />
        {paper.notes ? (
          <>
            <ButtonLink href={`/papers/${paper.id}/history`} variant="ghost" icon="clock">
              History
            </ButtonLink>
            <ButtonLink href={`/papers/${paper.id}/edit`} variant="primary" icon="edit">
              Edit notes
            </ButtonLink>
          </>
        ) : (
          <>
            <Button
              variant="ghost"
              icon="clock"
              disabled
              title="No history yet: versions are saved once you edit notes"
            >
              History
            </Button>
            <CreateNotesMenu paperId={paper.id} template={template.length ? template : DEFAULT_TEMPLATE} />
          </>
        )}
      </div>
      {paper.notes && derived ? (
        <div className="px-8 pt-[22px] pb-7">
          <NotesRenderer
            doc={paper.notes.doc}
            footnotes={derived.footnotes}
            ctx={{
              figures,
              citation,
              // Page chips open the PDF viewer, only here in the owner's own view and only with a PDF.
              pageHref: paper.pdf ? (page) => viewerHref(paper.id, { page }) : undefined,
              figureHref: (figureId) => figuresHref({ figure: figureId }),
              emptySectionHint: (title) => (
                <Link href={`/papers/${paper.id}/edit`} className="text-link hover:underline">
                  Add {title.toLowerCase()}
                </Link>
              ),
            }}
          />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 px-8 py-[72px] text-center">
          <Icon name="file" size={32} className="text-fg-2" />
          <p className="text-heading">No notes for this paper yet</p>
          <p className="max-w-[380px] text-body-sm text-fg-2">
            Use Create notes to start from your template ({template.length || DEFAULT_TEMPLATE.length} sections) or a
            blank page. The PDF stays open on the right while you write.
          </p>
        </div>
      )}
    </section>
  );

  return (
    <>
      <EntryNav paper={paper} />
      <PaperHeader
        paper={{
          id: paper.id,
          title: paper.title,
          authors: paper.authors,
          journal: paper.journal,
          volume: paper.volume,
          issue: paper.issue,
          pages: paper.pages,
          publishedOn: paper.publishedOn,
          publishedPrecision: paper.publishedPrecision,
          doi: paper.doi,
          pmid: paper.pmid,
          arxivId: paper.arxivId,
          sourceUrl: paper.sourceUrl,
          status: paper.status,
          starred: paper.starred,
          recommended: paper.recommended,
          myResearch: paper.myResearch,
          createdAt: paper.createdAt,
          modifiedAt: paper.modifiedAt,
          coverUrl: paper.cover?.url ?? null,
          coverLabel: paper.cover?.label ?? null,
          coverFigureId: paper.cover?.figureId ?? null,
          tags: paper.tags,
          sectionsFilled: derived ? { filled: filledCount, total: derived.sections.length } : null,
          highlightCount: paper.highlights.length,
          figureCount: paper.figures.size,
          hasPdf: paper.hasPdf,
        }}
      />
      <EntryBody
        outline={
          <>
            <p className="eyebrow">On this page</p>
            <div className="mt-2">
              <Outline entries={outline} emptyMessage="No sections yet. They appear here once you create notes." />
            </div>
            {paper.notes && (
              <div className="mt-3 border-t border-line pt-2">
                <p className="text-caption text-fg-3">Sections come from your entry template.</p>
                <p className="text-caption text-fg-3" title="The template editor arrives in M5">
                  Edit template
                </p>
              </div>
            )}
          </>
        }
        notes={notesCard}
        paper={{
          id: paper.id,
          sourceUrl: paper.sourceUrl,
          pdf: paper.pdf,
          canFindOpenAccess: Boolean(paper.doi || paper.arxivId),
          highlights: paper.highlights,
        }}
      />
    </>
  );
}

function EntrySkeleton() {
  return (
    <>
      <div className="flex h-10 items-center gap-3 px-6">
        <Skeleton className="h-6 w-[128px]" />
        <Skeleton className="h-4 w-28" />
      </div>
      <div className="flex gap-5 border-y border-line bg-surface px-6 py-[18px]">
        <Skeleton className="h-[138px] w-[220px]" />
        <div className="flex flex-1 flex-col gap-3">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-[26px] w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-8 w-2/3" />
        </div>
      </div>
      <div className="flex flex-1 gap-4 px-[236px] pt-5">
        <Skeleton className="h-[480px] flex-1" />
      </div>
    </>
  );
}

export default function PaperEntryPage({ params }: PageProps<"/papers/[id]">) {
  return (
    <div className="flex min-h-[calc(100vh-40px)] flex-col">
      <Suspense fallback={<EntrySkeleton />}>
        <EntryContent params={params} />
      </Suspense>
    </div>
  );
}
