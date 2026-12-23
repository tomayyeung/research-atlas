"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { addPaperTag, removePaperTag } from "@/app/actions/papers";
import { Icon } from "@/components/icons/Icon";
import { Button } from "@/components/ui/Button";
import { KeyValue } from "@/components/ui/bits";
import { CoverImage } from "@/components/ui/CoverImage";
import { FlagToggle } from "@/components/ui/FlagToggle";
import { LocalDate } from "@/components/ui/LocalDate";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLinkItem,
  MenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/overlays";
import { Tag } from "@/components/ui/Tag";
import { useToast } from "@/components/ui/toast";
import type { PaperStatus, Tag as TagT } from "@/lib/domain";
import {
  authorFullName,
  doiUrl,
  formatCitation,
  formatJournalVolume,
  formatPages,
  formatPublished,
  sourceHost,
  type Author,
  type DatePrecision,
} from "@/lib/format";
import { TagPicker, type PickedTag } from "@/components/tags/TagPicker";
import { CoverReplaceButton } from "./CoverReplaceButton";
import { PaperActionsMenu } from "./PaperActionsMenu";
import { StatusSelect } from "./StatusSelect";
import { useFlags } from "./usePaperActions";

export type HeaderPaper = {
  id: string;
  title: string;
  authors: Author[];
  journal: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  publishedOn: string | null;
  publishedPrecision: DatePrecision;
  doi: string | null;
  pmid: string | null;
  arxivId: string | null;
  sourceUrl: string | null;
  status: PaperStatus;
  starred: boolean;
  recommended: boolean;
  myResearch: boolean;
  createdAt: string;
  modifiedAt: string;
  coverUrl: string | null;
  coverLabel: string | null;
  /** The cover's figure (marked in the cover picker), or null. */
  coverFigureId?: string | null;
  tags: TagT[];
  sectionsFilled: { filled: number; total: number } | null;
  /** For the delete confirmation. */
  highlightCount: number;
  figureCount: number;
  hasPdf: boolean;
};

const AUTHOR_PREVIEW = 7;

function Authors({ authors }: { authors: Author[] }) {
  const [expanded, setExpanded] = useState(false);
  if (authors.length === 0) return <p className="text-body text-fg-3">Authors unknown</p>;
  const shown = expanded ? authors : authors.slice(0, AUTHOR_PREVIEW);
  const hidden = authors.length - shown.length;
  return (
    <p className="text-body text-fg-2">
      {shown.map(authorFullName).join(", ")}
      {hidden > 0 && (
        <>
          {" "}
          <button type="button" onClick={() => setExpanded(true)} className="text-link underline underline-offset-2">
            +{hidden} more
          </button>
        </>
      )}
      {expanded && authors.length > AUTHOR_PREVIEW && (
        <>
          {" "}
          <button type="button" onClick={() => setExpanded(false)} className="text-link underline underline-offset-2">
            Show fewer
          </button>
        </>
      )}
    </p>
  );
}

type TagChange = { kind: "add" | "remove"; tag: PickedTag };

const sameTag = (a: PickedTag, b: PickedTag) => a.typeId === b.typeId && a.name.toLowerCase() === b.name.toLowerCase();

function TagEditor({ paperId, tags }: { paperId: string; tags: TagT[] }) {
  const toast = useToast();
  const [, startTransition] = useTransition();
  const saved = useMemo(() => tags.map((t) => ({ id: t.id, name: t.name, typeId: t.type.id, type: t.type })), [tags]);
  // Show adds and removes straight away; the picker stays usable (and focused) while they save.
  const [shown, applyChange] = useOptimistic(saved, (state: PickedTag[], change: TagChange) =>
    change.kind === "add" ? [...state, change.tag] : state.filter((t) => !sameTag(t, change.tag)),
  );

  // Resolves once the change is saved, so the picker can refresh its suggestions.
  const run = (change: TagChange, fn: () => Promise<{ ok: boolean; error?: string }>) =>
    new Promise<void>((resolve) =>
      startTransition(async () => {
        applyChange(change);
        try {
          const result = await fn();
          if (!result.ok) toast.error("Couldn't update tags", "error" in result ? result.error : undefined);
        } catch {
          toast.error("Couldn't update tags", "Check your connection and try again.");
        } finally {
          resolve();
        }
      }),
    );

  return (
    <Popover>
      <PopoverTrigger className="inline-flex items-center gap-1 px-1 text-caption text-link hover:underline">
        <Icon name="edit" size={11} />
        {tags.length ? "Edit tags" : "Add tags"}
      </PopoverTrigger>
      <PopoverContent className="w-[440px] p-3">
        <p className="mb-2 text-title">Tags</p>
        <TagPicker
          tags={shown}
          onAdd={(tag) =>
            // No id on the optimistic chip, so it can't be removed before the link exists.
            run({ kind: "add", tag: { ...tag, id: undefined } }, () => addPaperTag(paperId, tag.name, tag.typeId))
          }
          onRemove={(tag) => {
            // Optimistic chips have no id yet; they can be removed once saved.
            if (!tag.id) return;
            const id = tag.id;
            return run({ kind: "remove", tag }, () => removePaperTag(paperId, id));
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The PDF download link, with the viewer's time zone (?tz=Area/City) so "Exported <date>" is their
 * date. Only rendered inside the open menu, i.e. in the browser.
 */
function pdfExportHref(paperId: string): string {
  const base = `/papers/${paperId}/export/pdf`;
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz ? `${base}?tz=${encodeURIComponent(tz)}` : base;
  } catch {
    return base;
  }
}

/** Export ▾: downloads the notes as Markdown or PDF (served by /papers/[id]/export/[format]). */
function ExportMenu({ paperId, hasNotes }: { paperId: string; hasNotes: boolean }) {
  if (!hasNotes) {
    return (
      <Button icon="download" disabled title="Create notes first, then export them">
        Export
      </Button>
    );
  }
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button icon="download" iconRight="chevron-down">
          Export
        </Button>
      </MenuTrigger>
      <MenuContent align="end" className="w-[260px]">
        <MenuLinkItem
          href={`/papers/${paperId}/export/md`}
          download
          icon="markdown"
          title="Markdown (.md)"
          description="Plain text that opens in any editor"
        />
        <MenuLinkItem
          href={pdfExportHref(paperId)}
          download
          icon="file"
          title="PDF"
          description="Formatted for reading and printing"
        />
      </MenuContent>
    </Menu>
  );
}

/** Entry page header (design 52:705). */
export function PaperHeader({ paper }: { paper: HeaderPaper }) {
  const toast = useToast();
  const { flags, toggle } = useFlags(paper.id, {
    starred: paper.starred,
    recommended: paper.recommended,
    myResearch: paper.myResearch,
  });
  const host = sourceHost(paper.sourceUrl);

  async function copy(text: string, title: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(title);
    } catch {
      toast.error("Couldn't copy to the clipboard", "Your browser blocked clipboard access.");
    }
  }

  const citation = () =>
    formatCitation({
      title: paper.title,
      authors: paper.authors,
      journal: paper.journal,
      volume: paper.volume,
      issue: paper.issue,
      pages: paper.pages,
      publishedOn: paper.publishedOn,
      doi: paper.doi,
      pmid: paper.pmid,
    });

  return (
    <section
      aria-label="Paper details"
      className="flex flex-wrap items-start gap-5 border-y border-line bg-surface px-6 py-[18px]"
    >
      <figure className="flex w-[220px] shrink-0 flex-col gap-[5px]">
        <div className="h-[138px] w-[220px] overflow-hidden border border-line">
          <CoverImage url={paper.coverUrl} alt="Cover image" className="size-full" />
        </div>
        <figcaption className="flex gap-1.5 text-caption">
          <span className="flex-1 text-fg-3">
            {paper.coverUrl ? `Cover${paper.coverLabel ? ` · ${paper.coverLabel}` : ""}` : "No cover"}
          </span>
          <CoverReplaceButton
            paperId={paper.id}
            currentCoverId={paper.coverFigureId ?? null}
            label={paper.coverUrl ? "Change" : "Add"}
          />
        </figcaption>
      </figure>

      <div className="flex min-w-[320px] flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusSelect paperId={paper.id} status={paper.status} />
          <p className="text-caption whitespace-pre-wrap text-fg-3">
            Set by you{"  ·  "}
            {paper.sectionsFilled
              ? `${paper.sectionsFilled.filled} of ${paper.sectionsFilled.total} sections have notes`
              : "no notes yet"}
            {"  ·  "}added <LocalDate iso={paper.createdAt} format="day" />
            {"  ·  "}last modified <LocalDate iso={paper.modifiedAt} format="datetime" />
          </p>
        </div>
        <h1 className="text-page-title">{paper.title}</h1>
        <Authors authors={paper.authors} />
        <dl className="flex flex-wrap gap-x-7 gap-y-2">
          <KeyValue label="Journal">{formatJournalVolume(paper.journal, paper.volume, paper.issue)}</KeyValue>
          <KeyValue label="Published">{formatPublished(paper.publishedOn, paper.publishedPrecision)}</KeyValue>
          <KeyValue label="Pages">{formatPages(paper.pages)}</KeyValue>
          <KeyValue label="DOI" mono>
            {paper.doi ? (
              <a href={doiUrl(paper.doi)} target="_blank" rel="noreferrer" className="text-link hover:underline">
                {paper.doi}
              </a>
            ) : (
              "—"
            )}
          </KeyValue>
          <KeyValue label="PMID" mono>
            {paper.pmid ? (
              <a
                href={`https://pubmed.ncbi.nlm.nih.gov/${paper.pmid}/`}
                target="_blank"
                rel="noreferrer"
                className="hover:underline"
              >
                {paper.pmid}
              </a>
            ) : (
              "—"
            )}
          </KeyValue>
          <KeyValue label="Source">
            {paper.sourceUrl && host ? (
              <a href={paper.sourceUrl} target="_blank" rel="noreferrer" className="text-link hover:underline">
                {host}
              </a>
            ) : (
              "—"
            )}
          </KeyValue>
        </dl>
        <div className="flex flex-wrap items-center gap-1">
          {paper.tags.map((t) => (
            <Tag key={t.id} color={t.type.color} typeName={t.type.name} name={t.name} />
          ))}
          <TagEditor paperId={paper.id} tags={paper.tags} />
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-2.5">
        <div className="flex gap-1.5">
          <FlagToggle flag="starred" on={flags.starred} onClick={() => toggle("starred")} />
          <FlagToggle flag="recommended" on={flags.recommended} onClick={() => toggle("recommended")} />
          <FlagToggle flag="my_research" on={flags.myResearch} onClick={() => toggle("my_research")} />
        </div>
        <div className="flex gap-1.5">
          <Button icon="link" disabled title="Share links arrive in M5">
            Share notes
          </Button>
          <Button icon="copy" onClick={() => copy(citation(), "Citation copied")}>
            Copy citation
          </Button>
          <ExportMenu paperId={paper.id} hasNotes={paper.sectionsFilled !== null} />
          <PaperActionsMenu
            paper={paper}
            deletable={{
              id: paper.id,
              title: paper.title,
              hasNotes: paper.sectionsFilled !== null,
              highlights: paper.highlightCount,
              figures: paper.figureCount,
              hasCover: Boolean(paper.coverFigureId),
              hasPdf: paper.hasPdf,
            }}
            leadingItems={
              <>
                <MenuItem
                  icon="link"
                  title="Copy link to this entry"
                  onSelect={() => copy(window.location.href.split("#")[0]!, "Link copied")}
                />
                {paper.doi && <MenuItem icon="copy" title="Copy DOI" onSelect={() => copy(paper.doi!, "DOI copied")} />}
              </>
            }
          />
        </div>
      </div>
    </section>
  );
}
