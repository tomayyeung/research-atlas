"use client";

import clsx from "clsx";
import Link from "next/link";
import { Fragment } from "react";
import { Icon } from "@/components/icons/Icon";
import { CoverReplaceButton } from "@/components/paper/CoverReplaceButton";
import { PaperActionsMenu } from "@/components/paper/PaperActionsMenu";
import { ButtonLink, IconButton } from "@/components/ui/Button";
import { KeyValue, Overline, StatusLabel } from "@/components/ui/bits";
import { CoverImage } from "@/components/ui/CoverImage";
import { FlagToggle } from "@/components/ui/FlagToggle";
import { LocalDate } from "@/components/ui/LocalDate";
import { Tag } from "@/components/ui/Tag";
import type { FindingFigure, LibraryPaper } from "@/lib/data/papers";
import { detailTagRows, type Flag, type TagType } from "@/lib/domain";
import { figuresHref } from "@/lib/figures/view";
import { doiUrl, formatAuthorsShort } from "@/lib/format";

export function coverCaption(cover: LibraryPaper["cover"]): string | null {
  if (!cover) return null;
  const parts = [cover.label, cover.caption].filter(Boolean).join(", ");
  const withType = cover.figureType ? `${parts}${parts ? " " : ""}(${cover.figureType})` : parts;
  return withType || null;
}

function Completeness({ sections }: { sections: LibraryPaper["sections"] }) {
  if (sections === null) {
    return (
      <div className="flex items-center gap-2">
        <span className="text-label text-fg-2">Sections</span>
        <span className="text-caption text-fg-3">No notes yet</span>
      </div>
    );
  }
  const filled = sections.filter((s) => s.filled).length;
  const empty = sections.filter((s) => !s.filled).map((s) => s.title);
  return (
    <div className="flex items-center gap-2">
      <span className="text-label text-fg-2">Sections</span>
      <div className="flex shrink-0 gap-0.5" aria-hidden>
        {sections.map((s) => (
          <span
            key={s.id}
            title={`${s.title}: ${s.filled ? "has notes" : "empty"}`}
            className={clsx("h-2.5 w-3.5", s.filled ? "bg-ok" : "border border-draft")}
          />
        ))}
      </div>
      <span className="min-w-0 flex-1 text-caption text-fg-3">
        {filled}/{sections.length}
        {empty.length > 0 && ` · empty: ${empty.join(", ")}`}
      </span>
    </div>
  );
}

/** Tooltip for a finding's figure link: "Fig 2B — PINK1 builds up… · Open on the Figures page". */
function findingFigureTitle(figure: FindingFigure): string {
  const name = figure.title && figure.title !== figure.name ? `${figure.name} — ${figure.title}` : figure.name;
  return `${name} · Open on the Figures page`;
}

const iconLink =
  "inline-flex size-[26px] items-center justify-center border border-line-strong bg-surface text-fg-2 hover:bg-subtle hover:text-fg";

/** Selected-paper panel on the Library page (design 34:2137). */
export function DetailPanel({
  paper,
  tagTypes,
  onClose,
  onToggleFlag,
  onDeleted,
}: {
  paper: LibraryPaper | null;
  /** The user's tag types (decides whether the Organism and Methods rows appear). */
  tagTypes: TagType[];
  onClose: () => void;
  onToggleFlag: (flag: Flag) => void;
  /** The selected paper was deleted (from the "…" menu). */
  onDeleted: (paperId: string) => void;
}) {
  const header = (
    <div className="flex items-center gap-1.5 border-b border-line py-2.5 pr-3 pl-4">
      <Overline className="flex-1">Selected paper</Overline>
      {paper && (
        <>
          <Link href={`/papers/${paper.id}`} aria-label="Open full entry" title="Open full entry" className={iconLink}>
            <Icon name="external" size={14} />
          </Link>
          <Link href={`/papers/${paper.id}/edit`} aria-label="Edit notes" title="Edit notes" className={iconLink}>
            <Icon name="edit" size={14} />
          </Link>
          <PaperActionsMenu
            size={26}
            paper={paper}
            deletable={{
              id: paper.id,
              title: paper.title,
              hasNotes: paper.sections !== null,
              highlights: paper.highlightCount,
              figures: paper.figureCount,
              hasCover: paper.cover !== null,
              hasPdf: paper.hasPdf,
            }}
            onDeleted={() => onDeleted(paper.id)}
          />
          <IconButton icon="x" label="Close panel" size={26} onClick={onClose} />
        </>
      )}
    </div>
  );

  if (!paper) {
    return (
      <aside aria-label="Selected paper" className="flex h-full flex-col bg-surface">
        {header}
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center">
          <Icon name="file" size={32} className="text-fg-3" />
          <p className="text-title">No paper selected</p>
          <p className="text-body-sm text-fg-3">
            Click a tile to see its details here. Double-click to open the full entry.
          </p>
        </div>
      </aside>
    );
  }

  const caption = coverCaption(paper.cover);
  const tagRows = detailTagRows(paper.tags, tagTypes);

  return (
    <aside aria-label="Selected paper" className="flex h-full flex-col bg-surface">
      {header}
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 py-3.5">
        <figure className="flex flex-col gap-1.5">
          <div className="aspect-[388/236] w-full overflow-hidden border border-line">
            <CoverImage
              url={paper.cover?.url}
              alt={caption ? `Cover image: ${caption}` : "Cover image"}
              className="size-full"
            />
          </div>
          <figcaption className="flex items-start gap-2">
            <span className="min-w-0 flex-1 text-caption text-fg-2">
              {paper.cover ? `Cover image${caption ? ` · ${caption}` : ""}` : "No cover image yet"}
            </span>
            <CoverReplaceButton
              paperId={paper.id}
              currentCoverId={paper.cover?.figureId ?? null}
              label={paper.cover ? "Replace" : "Add"}
              className="text-body-sm"
            />
          </figcaption>
        </figure>

        <div className="flex flex-col gap-[3px]">
          <h2 className="text-heading">{paper.title}</h2>
          <p className="text-body-sm text-fg-2">{formatAuthorsShort(paper.authors)}</p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <FlagToggle flag="starred" on={paper.starred} onClick={() => onToggleFlag("starred")} />
          <FlagToggle flag="recommended" on={paper.recommended} onClick={() => onToggleFlag("recommended")} />
          <FlagToggle flag="my_research" on={paper.myResearch} onClick={() => onToggleFlag("my_research")} />
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          <KeyValue label="Journal">{paper.journal ?? "—"}</KeyValue>
          <KeyValue label="Year">{paper.year ?? "—"}</KeyValue>
          <KeyValue label="DOI" mono>
            {paper.doi ? (
              <a
                href={doiUrl(paper.doi)}
                target="_blank"
                rel="noreferrer"
                className="break-all text-link hover:underline"
              >
                {paper.doi}
              </a>
            ) : (
              "—"
            )}
          </KeyValue>
          <KeyValue label="Status">
            <StatusLabel status={paper.status} className="text-body text-fg" />
          </KeyValue>
          {tagRows.map((row) => (
            <KeyValue key={row.label} label={row.label}>
              {row.values.join(", ") || "—"}
            </KeyValue>
          ))}
          <KeyValue label="Last modified">
            <LocalDate iso={paper.modifiedAt} format="datetime" />
          </KeyValue>
          <KeyValue label="Added">
            <LocalDate iso={paper.createdAt} format="day" />
          </KeyValue>
        </dl>

        {paper.tags.length > 0 && (
          <ul className="flex flex-wrap gap-1" aria-label="Tags">
            {paper.tags.map((t) => (
              <li key={t.id}>
                <Tag color={t.type.color} typeName={t.type.name} name={t.name} />
              </li>
            ))}
          </ul>
        )}

        <section aria-label="Key findings" className="flex flex-col">
          <div className="flex items-center border-b border-line-strong pb-1">
            <h3 className="flex-1 text-title">Key findings ({paper.findings.length})</h3>
            <Link href={`/papers/${paper.id}/edit`} className="text-body-sm text-link hover:underline">
              Add
            </Link>
          </div>
          {paper.findings.length === 0 ? (
            <p className="py-1.5 text-body-sm text-fg-3">No findings yet. Add Finding blocks to the notes.</p>
          ) : (
            <ol>
              {paper.findings.map((f) => (
                <li key={f.id} className="flex items-start gap-2 border-b border-line py-[5px]">
                  <span className="pt-px font-mono text-mono-sm text-fg-3">{f.label}</span>
                  <span className="min-w-0 flex-1 text-body-sm">{f.summary}</span>
                  {f.figures.length > 0 && (
                    <span className="max-w-[45%] shrink-0 pt-px text-right font-mono text-mono-sm text-fg-3">
                      {f.figures.map((fig, i) => (
                        <Fragment key={fig.id}>
                          {i > 0 && ", "}
                          <Link
                            href={figuresHref({ figure: fig.id })}
                            title={findingFigureTitle(fig)}
                            className="inline-block max-w-full truncate align-top text-link hover:underline"
                          >
                            {fig.name}
                          </Link>
                        </Fragment>
                      ))}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>

        <Completeness sections={paper.sections} />
      </div>
      <div className="flex items-center gap-2 border-t border-line bg-subtle px-4 py-2.5">
        <ButtonLink href={`/papers/${paper.id}`} variant="primary" icon="external">
          Open full entry
        </ButtonLink>
        <ButtonLink href={`/papers/${paper.id}/edit`} icon="edit">
          Edit
        </ButtonLink>
        <div className="flex-1" />
        <span className="text-caption text-fg-3">
          Last modified <LocalDate iso={paper.modifiedAt} format="long" />
        </span>
      </div>
    </aside>
  );
}
