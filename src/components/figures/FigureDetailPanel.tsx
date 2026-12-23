"use client";

import clsx from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, useTransition } from "react";
import { Icon } from "@/components/icons/Icon";
import { Button, ButtonLink, IconButton } from "@/components/ui/Button";
import { KeyValue, Overline } from "@/components/ui/bits";
import { CoverImage } from "@/components/ui/CoverImage";
import { textareaClass } from "@/components/ui/form";
import {
  Dialog,
  DialogClose,
  DialogContent,
  Menu,
  MenuContent,
  MenuHeader,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/overlays";
import { useEscapeToCancel } from "@/components/ui/useEscapeToCancel";
import {
  MAX_FIGURE_INTERPRETATION,
  figureHeading,
  figureSourceText,
  type FigureItem,
  type FigurePaper,
  type FigureType,
} from "@/lib/figures/model";
import { figureUseLabel } from "@/lib/figures/usage";
import { figureDownloadUrl, figureFileName, findingOptionLabel, paperLinkText } from "@/lib/figures/view";
import { viewerHref } from "@/lib/pdf/links";
import { queueFigure } from "@/lib/pending-insert";
import { FigureDetailsFields, emptyFigureDetails, type FigureDetailsValue } from "./FigureDetailsFields";
import type { FigureUsageState } from "./useFigureUsage";

const iconLink =
  "inline-flex size-[26px] items-center justify-center border border-line-strong bg-surface text-fg-2 hover:bg-subtle hover:text-fg";
const textLink = "text-body-sm text-link hover:underline";

function detailsOf(figure: FigureItem): FigureDetailsValue {
  return emptyFigureDetails({
    label: figure.label ?? "",
    title: figure.title,
    caption: figure.caption,
    typeId: figure.typeId,
    source: figure.source,
    sourcePage: figure.sourcePage ? String(figure.sourcePage) : "",
  });
}

function LinkedFindingMenu({
  figure,
  paper,
  onChange,
}: {
  figure: FigureItem;
  paper: FigurePaper | null;
  onChange: (findingId: string | null) => void;
}) {
  const findings = paper?.findings ?? [];
  const linked = figure.findingId ? findings.find((f) => f.id === figure.findingId) : undefined;
  if (findings.length === 0 && !linked) {
    return <span className="text-body-sm text-fg-3">No findings in the notes yet</span>;
  }
  return (
    <Menu>
      <MenuTrigger
        aria-label={`Linked finding: ${linked ? findingOptionLabel(linked) : "None"}. Change`}
        title={linked ? findingOptionLabel(linked) : undefined}
        className="flex max-w-full items-start gap-1 text-left text-body text-link outline-none hover:underline focus-visible:underline data-[state=open]:underline"
      >
        <span className="line-clamp-2 min-w-0">{linked ? findingOptionLabel(linked) : "None"}</span>
        <Icon name="chevron-down" size={12} className="mt-[3px] shrink-0" />
      </MenuTrigger>
      <MenuContent className="w-[300px]" align="end">
        <MenuHeader>Link to a finding</MenuHeader>
        <div className="max-h-[min(320px,50vh)] overflow-y-auto py-1">
          <MenuRadioGroup value={figure.findingId ?? ""} onValueChange={(id) => onChange(id || null)}>
            <MenuRadioItem value="" title="None" />
            {findings.map((f) => (
              <MenuRadioItem key={f.id} value={f.id} title={findingOptionLabel(f)} />
            ))}
          </MenuRadioGroup>
        </div>
      </MenuContent>
    </Menu>
  );
}

function InterpretationSection({ text, onSave }: { text: string; onSave: (text: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const [saving, startSaving] = useTransition();
  const ref = useRef<HTMLDivElement>(null);

  const cancel = useCallback(() => {
    setEditing(false);
    setDraft(text);
  }, [text]);
  useEscapeToCancel(ref, editing, cancel);

  const save = () =>
    startSaving(async () => {
      if (await onSave(draft)) setEditing(false);
    });

  return (
    <section aria-labelledby="figure-interpretation" className="flex flex-col gap-1">
      <div className="flex items-center">
        <h3 id="figure-interpretation" className="flex-1 text-title">
          My interpretation
        </h3>
        {!editing && (
          <button
            type="button"
            className={textLink}
            onClick={() => {
              setDraft(text);
              setEditing(true);
            }}
          >
            {text ? "Edit" : "Add"}
          </button>
        )}
      </div>
      {editing ? (
        <div ref={ref} className="flex flex-col gap-1.5">
          <textarea
            autoFocus
            aria-label="My interpretation"
            className={clsx(textareaClass, "min-h-[96px]")}
            rows={5}
            value={draft}
            maxLength={MAX_FIGURE_INTERPRETATION}
            placeholder="What does this figure show you? How does it fit with the rest of the paper?"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                save();
              }
            }}
          />
          <div className="flex justify-end gap-1.5">
            <Button onClick={cancel} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save} disabled={saving || draft.trim() === text.trim()}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      ) : text ? (
        <p className="text-body-sm whitespace-pre-line text-fg">{text}</p>
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft("");
            setEditing(true);
          }}
          className="text-left text-body-sm text-fg-3 hover:text-fg-2"
        >
          Add what this figure means to you
        </button>
      )}
    </section>
  );
}

function DeleteFigureDialog({
  open,
  onOpenChange,
  figure,
  paper,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  figure: FigureItem;
  paper: FigurePaper | null;
  onDelete: () => Promise<boolean>;
}) {
  const [deleting, startDeleting] = useTransition();
  return (
    <Dialog open={open} onOpenChange={(next) => !deleting && onOpenChange(next)}>
      <DialogContent
        title="Delete this figure?"
        className="w-[min(480px,calc(100vw-32px))]!"
        footer={
          <>
            <div className="flex-1" />
            <DialogClose asChild>
              <Button disabled={deleting}>Cancel</Button>
            </DialogClose>
            <Button
              icon="trash"
              className="text-error!"
              disabled={deleting}
              onClick={() =>
                startDeleting(async () => {
                  if (await onDelete()) onOpenChange(false);
                })
              }
            >
              {deleting ? "Deleting…" : "Delete figure"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2 px-4 py-3.5 text-body text-fg-2">
          <p>
            <span className="text-fg">{figureHeading(figure)}</span> is removed from{" "}
            {paper ? `${paper.citation}’s` : "the paper’s"} figures, along with its image and your interpretation.
          </p>
          {figure.isCover && <p>It’s the paper’s cover image, so the paper will have no cover afterwards.</p>}
          <p>Image blocks in the notes that show it will say the image is missing. This can’t be undone.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DetailsEditor({
  figure,
  paper,
  types,
  onTypesChange,
  onSave,
  onCancel,
  onDelete,
}: {
  figure: FigureItem;
  paper: FigurePaper | null;
  types: FigureType[];
  onTypesChange: (types: FigureType[]) => void;
  onSave: (value: FigureDetailsValue) => Promise<boolean>;
  onCancel: () => void;
  onDelete: () => Promise<boolean>;
}) {
  const [value, setValue] = useState(() => detailsOf(figure));
  const [saving, startSaving] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  useEscapeToCancel(ref, !saving, onCancel);

  return (
    <form
      ref={ref}
      aria-label="Edit figure details"
      className="flex flex-col gap-3 border border-line bg-subtle p-3"
      onSubmit={(e) => {
        e.preventDefault();
        startSaving(async () => {
          if (await onSave(value)) onCancel();
        });
      }}
    >
      <FigureDetailsFields
        value={value}
        onChange={setValue}
        types={types}
        onTypesChange={onTypesChange}
        idPrefix={`figure-edit-${figure.id}`}
        fixedSource={figure.captureRect && figure.sourcePage ? { source: "main", page: figure.sourcePage } : undefined}
        disabled={saving}
        autoFocus
      />
      <div className="flex items-center gap-1.5">
        <Button icon="trash" className="text-error!" onClick={() => setConfirmDelete(true)} disabled={saving}>
          Delete figure
        </Button>
        <div className="flex-1" />
        <Button onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
      <DeleteFigureDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        figure={figure}
        paper={paper}
        onDelete={onDelete}
      />
    </form>
  );
}

function UsedInNotes({ usage, paperId }: { usage: FigureUsageState; paperId: string }) {
  return (
    <section aria-labelledby="figure-used-in" className="flex flex-col gap-1">
      <h3 id="figure-used-in" className="text-title">
        Used in notes
      </h3>
      {usage.status === "loading" ? (
        <p className="text-body-sm text-fg-3">Looking…</p>
      ) : usage.status === "error" ? (
        <p className="text-body-sm text-error">{usage.error}</p>
      ) : usage.uses.length === 0 ? (
        <p className="text-body-sm text-fg-3">Not used in the notes yet</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {usage.uses.map((use) => (
            <li key={`${use.kind}-${use.nodeId}`}>
              <Link href={`/papers/${paperId}#${use.nodeId}`} className={textLink}>
                {figureUseLabel(use)}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Selected-figure panel on the Figures page (design 73:2138). */
export function FigureDetailPanel({
  figure,
  paper,
  types,
  onTypesChange,
  usage,
  onClose,
  onLinkFinding,
  onToggleCover,
  onSaveDetails,
  onSaveInterpretation,
  onDelete,
}: {
  figure: FigureItem;
  paper: FigurePaper | null;
  types: FigureType[];
  onTypesChange: (types: FigureType[]) => void;
  usage: FigureUsageState;
  onClose: () => void;
  onLinkFinding: (findingId: string | null) => void;
  onToggleCover: () => void;
  /** Resolve true when saved (the editor closes). */
  onSaveDetails: (value: FigureDetailsValue) => Promise<boolean>;
  onSaveInterpretation: (text: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const heading = figureHeading(figure);
  const type = figure.typeId ? types.find((t) => t.id === figure.typeId) : undefined;
  const firstUse = usage.status === "ready" ? usage.uses[0] : undefined;
  const pdfBlocked = !paper?.hasPdf
    ? "This paper has no PDF attached."
    : figure.source === "supplement"
      ? "Supplement pages aren’t in the paper’s PDF."
      : null;

  return (
    <aside aria-label="Selected figure" className="flex h-full flex-col bg-surface">
      <div className="flex items-center gap-1.5 border-b border-line py-2.5 pr-3 pl-4">
        <Overline className="flex-1">Selected figure</Overline>
        {figure.url ? (
          <>
            <a
              href={figure.url}
              target="_blank"
              rel="noreferrer"
              aria-label="Open image in a new tab"
              title="Open image in a new tab"
              className={iconLink}
            >
              <Icon name="external" size={14} />
            </a>
            <a
              href={figureDownloadUrl(figure.url, figureFileName(figure, paper))}
              aria-label="Download image"
              title="Download image"
              className={iconLink}
            >
              <Icon name="download" size={14} />
            </a>
          </>
        ) : (
          <>
            <IconButton icon="external" label="Image unavailable" size={26} disabled />
            <IconButton icon="download" label="Image unavailable" size={26} disabled />
          </>
        )}
        <IconButton icon="x" label="Close panel" size={26} onClick={onClose} />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 pt-3.5 pb-4">
        <div className="h-[230px] w-full shrink-0 overflow-hidden border border-line bg-subtle">
          <CoverImage url={figure.url} alt={heading} fit="contain" className="size-full" />
        </div>

        {editing ? (
          <DetailsEditor
            figure={figure}
            paper={paper}
            types={types}
            onTypesChange={onTypesChange}
            onSave={onSaveDetails}
            onCancel={() => setEditing(false)}
            onDelete={onDelete}
          />
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <div className="flex items-start gap-2">
                <h2 className="min-w-0 flex-1 text-heading">{heading}</h2>
                <button type="button" className={clsx(textLink, "pt-0.5")} onClick={() => setEditing(true)}>
                  Edit
                </button>
              </div>
              {figure.caption ? (
                <p className="text-body-sm whitespace-pre-line text-fg-2">{figure.caption}</p>
              ) : (
                <p className="text-body-sm text-fg-3">No caption</p>
              )}
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
              <KeyValue label="Paper">
                {paper ? (
                  <Link href={`/papers/${paper.id}`} className="text-link hover:underline">
                    {paperLinkText(paper)}
                  </Link>
                ) : (
                  "—"
                )}
              </KeyValue>
              <KeyValue label="Source">{figureSourceText(figure)}</KeyValue>
              <KeyValue label="Type">{type?.name ?? "—"}</KeyValue>
              <KeyValue label="Linked finding">
                <LinkedFindingMenu figure={figure} paper={paper} onChange={onLinkFinding} />
              </KeyValue>
            </dl>
          </>
        )}

        <button
          type="button"
          aria-pressed={figure.isCover}
          onClick={onToggleCover}
          title={figure.isCover ? "This figure is the paper’s cover. Click to remove it." : "Use as the paper’s cover"}
          className={clsx(
            "inline-flex w-fit items-center gap-1.5 border px-2.5 py-[5px] text-label",
            figure.isCover
              ? "border-neutral-strong bg-selected text-fg"
              : "border-line-strong bg-surface text-fg-2 hover:bg-subtle",
          )}
        >
          <Icon name="image" size={16} />
          Cover image for this paper
          {figure.isCover && <Icon name="check" size={14} />}
        </button>

        <InterpretationSection key={figure.id} text={figure.interpretation} onSave={onSaveInterpretation} />

        <UsedInNotes usage={usage} paperId={figure.paperId} />
      </div>

      <div className="flex items-center gap-2 border-t border-line bg-subtle px-4 py-2.5">
        {usage.status === "ready" && !firstUse ? (
          <Button
            variant="primary"
            icon="plus"
            onClick={() => {
              queueFigure(figure.paperId, figure.id);
              router.push(`/papers/${figure.paperId}/edit`);
            }}
          >
            Insert into notes
          </Button>
        ) : firstUse ? (
          <ButtonLink variant="primary" icon="edit" href={`/papers/${figure.paperId}/edit?block=${firstUse.nodeId}`}>
            Open in notes
          </ButtonLink>
        ) : (
          <Button variant="primary" icon="edit" disabled>
            Open in notes
          </Button>
        )}
        {pdfBlocked ? (
          <Button icon="file" aria-disabled title={pdfBlocked} onClick={(e) => e.preventDefault()}>
            Show in PDF
          </Button>
        ) : (
          <ButtonLink
            icon="file"
            href={viewerHref(figure.paperId, { page: figure.sourcePage, figure: figure.id, from: "figures" })}
          >
            Show in PDF
          </ButtonLink>
        )}
      </div>
    </aside>
  );
}
