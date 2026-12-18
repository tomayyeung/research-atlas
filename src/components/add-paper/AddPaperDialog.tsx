"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPaper, lookupPaperMetadata, type NewPaperInput } from "@/app/actions/papers";
import { Icon } from "@/components/icons/Icon";
import { TagPicker, type PickedTag } from "@/components/tags/TagPicker";
import { Button } from "@/components/ui/Button";
import { Field, FormSection, inputClass, textareaClass } from "@/components/ui/form";
import { Dialog, DialogContent } from "@/components/ui/overlays";
import { useToast } from "@/components/ui/toast";
import { authorsToText, textToAuthors } from "@/lib/authors-text";
import type { PaperMetadata } from "@/lib/metadata/types";

/**
 * Add paper (brief §6.3). No mockup exists yet; built from the design system and flagged for
 * review. PDF upload and the Unpaywall open-access lookup arrive with the PDF milestone (M3).
 */

type Form = {
  title: string;
  authorsText: string;
  journal: string;
  volume: string;
  issue: string;
  pages: string;
  publishedOn: string;
  doi: string;
  pmid: string;
  arxivId: string;
  sourceUrl: string;
};

const EMPTY: Form = {
  title: "",
  authorsText: "",
  journal: "",
  volume: "",
  issue: "",
  pages: "",
  publishedOn: "",
  doi: "",
  pmid: "",
  arxivId: "",
  sourceUrl: "",
};

const MAX_COVER_BYTES = 25 * 1024 * 1024;
const COVER_TYPES = ["image/png", "image/jpeg", "image/webp", "image/tiff"];

function metadataToForm(m: PaperMetadata, fallbackUrl: string): Form {
  const date =
    m.publishedOn && m.publishedPrecision === "year"
      ? m.publishedOn.slice(0, 4)
      : m.publishedOn && m.publishedPrecision === "month"
        ? m.publishedOn.slice(0, 7)
        : (m.publishedOn ?? "");
  return {
    title: m.title,
    authorsText: authorsToText(m.authors),
    journal: m.journal ?? "",
    volume: m.volume ?? "",
    issue: m.issue ?? "",
    pages: m.pages ?? "",
    publishedOn: date,
    doi: m.doi ?? "",
    pmid: m.pmid ?? "",
    arxivId: m.arxivId ?? "",
    sourceUrl: m.sourceUrl ?? fallbackUrl,
  };
}

export function AddPaperDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [identifier, setIdentifier] = useState("");
  const [form, setForm] = useState<Form>(EMPTY);
  const [lookup, setLookup] = useState<{ tone: "ok" | "error"; message: string } | null>(null);
  const [looking, startLookup] = useTransition();
  const [saving, startSave] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [tags, setTags] = useState<PickedTag[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  // Object URL for the local cover preview; revoked when replaced and when the dialog unmounts.
  const previewRef = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );
  function showPreview(file: File | null) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = file ? URL.createObjectURL(file) : null;
    setCoverPreview(previewRef.current);
  }

  const set = (key: keyof Form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  function fetchMetadata() {
    const value = identifier.trim();
    if (!value) return;
    setLookup(null);
    startLookup(async () => {
      const result = await lookupPaperMetadata(value);
      if (result.ok) {
        setForm(metadataToForm(result.metadata, /^https?:/i.test(value) ? value : ""));
        const source = { crossref: "Crossref", pubmed: "PubMed", arxiv: "arXiv" }[result.source];
        setLookup({ tone: "ok", message: `Details filled from ${source}. Check them before saving.` });
      } else {
        if (result.identifier?.kind === "url") setForm((f) => ({ ...f, sourceUrl: result.identifier!.value }));
        setLookup({ tone: "error", message: result.error });
      }
    });
  }

  function chooseCover(file: File | undefined) {
    setCoverError(null);
    if (!file) return;
    if (!COVER_TYPES.includes(file.type)) {
      setCoverError("Use a PNG, JPG, WebP or TIFF image.");
      return;
    }
    if (file.size > MAX_COVER_BYTES) {
      setCoverError("Images must be 25 MB or smaller.");
      return;
    }
    setCover(file);
    showPreview(file);
  }

  function clearCover() {
    setCover(null);
    showPreview(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function submit() {
    setError(null);
    if (!form.title.trim()) {
      setError("A title is required. Fetch the details from an identifier, or type them in.");
      return;
    }
    const paper: NewPaperInput = {
      title: form.title,
      authors: textToAuthors(form.authorsText),
      journal: form.journal,
      volume: form.volume,
      issue: form.issue,
      pages: form.pages,
      publishedOn: form.publishedOn,
      doi: form.doi,
      pmid: form.pmid,
      arxivId: form.arxivId,
      sourceUrl: form.sourceUrl,
      tags: tags.map(({ name, typeId }) => ({ name, typeId })),
    };
    const data = new FormData();
    data.set("paper", JSON.stringify(paper));
    if (cover) data.set("cover", cover);

    startSave(async () => {
      const result = await createPaper(data);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onOpenChange(false);
      router.push(`/papers/${result.id}`);
      if (result.warnings.length) toast.error("Paper added, with problems", result.warnings.join(" "));
      else toast.success("Paper added", "It starts as Draft with no notes.");
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent
        title="Add paper"
        description="Fetch the details from an identifier, add a cover image and tags."
        footer={
          <>
            <p className="flex-1 text-caption text-fg-3">New papers start as Draft with no notes.</p>
            <Button onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" icon="plus" onClick={submit} disabled={saving}>
              {saving ? "Adding…" : "Add paper"}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {error && (
            <p role="alert" className="border-b border-error/30 bg-[#fdf0ef] px-4 py-2 text-body-sm text-error">
              {error}
            </p>
          )}

          <FormSection title="Identifier" aside="DOI, PubMed ID, arXiv ID or article URL">
            <div className="flex gap-1.5">
              <input
                aria-label="Identifier"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    fetchMetadata();
                  }
                }}
                placeholder="e.g. 10.1016/j.cell.2023.04.112, 37301234 or arXiv:2401.01234"
                className={`${inputClass} font-mono text-mono`}
                autoFocus
              />
              <Button icon="refresh" onClick={fetchMetadata} disabled={looking || !identifier.trim()}>
                {looking ? "Fetching…" : "Fetch metadata"}
              </Button>
            </div>
            {lookup && (
              <p
                role="status"
                className={`flex items-start gap-1.5 text-body-sm ${lookup.tone === "ok" ? "text-ok" : "text-error"}`}
              >
                <Icon name={lookup.tone === "ok" ? "check" : "x"} size={14} className="mt-px" />
                {lookup.message}
              </p>
            )}
          </FormSection>

          <FormSection title="Details">
            <Field label="Title" htmlFor="ap-title">
              <textarea
                id="ap-title"
                rows={2}
                value={form.title}
                onChange={set("title")}
                className={textareaClass}
                required
              />
            </Field>
            <Field label="Authors" htmlFor="ap-authors" hint="One per line, as Family, Given.">
              <textarea
                id="ap-authors"
                rows={3}
                value={form.authorsText}
                onChange={set("authorsText")}
                placeholder={"Lee, Jae-min\nOkafor, Ngozi"}
                className={textareaClass}
              />
            </Field>
            <div className="grid grid-cols-6 gap-3">
              <Field label="Journal" htmlFor="ap-journal" className="col-span-3">
                <input id="ap-journal" value={form.journal} onChange={set("journal")} className={inputClass} />
              </Field>
              <Field label="Volume" htmlFor="ap-volume">
                <input id="ap-volume" value={form.volume} onChange={set("volume")} className={inputClass} />
              </Field>
              <Field label="Issue" htmlFor="ap-issue">
                <input id="ap-issue" value={form.issue} onChange={set("issue")} className={inputClass} />
              </Field>
              <Field label="Pages" htmlFor="ap-pages">
                <input id="ap-pages" value={form.pages} onChange={set("pages")} className={inputClass} />
              </Field>
              <Field label="Published" htmlFor="ap-published" hint="YYYY-MM-DD" className="col-span-2">
                <input
                  id="ap-published"
                  value={form.publishedOn}
                  onChange={set("publishedOn")}
                  placeholder="2023-06-08"
                  className={`${inputClass} font-mono`}
                />
              </Field>
              <Field label="DOI" htmlFor="ap-doi" className="col-span-2">
                <input id="ap-doi" value={form.doi} onChange={set("doi")} className={`${inputClass} font-mono`} />
              </Field>
              <Field label="PMID" htmlFor="ap-pmid">
                <input
                  id="ap-pmid"
                  value={form.pmid}
                  onChange={set("pmid")}
                  inputMode="numeric"
                  className={`${inputClass} font-mono`}
                />
              </Field>
              <Field label="arXiv ID" htmlFor="ap-arxiv">
                <input
                  id="ap-arxiv"
                  value={form.arxivId}
                  onChange={set("arxivId")}
                  className={`${inputClass} font-mono`}
                />
              </Field>
              <Field label="Source link" htmlFor="ap-url" className="col-span-6">
                <input
                  id="ap-url"
                  type="url"
                  value={form.sourceUrl}
                  onChange={set("sourceUrl")}
                  placeholder="https://"
                  className={inputClass}
                />
              </Field>
            </div>
          </FormSection>

          <FormSection
            title="Cover image"
            aside="Shown on your Library tile. You can skip this and pick a figure later."
          >
            <div className="flex items-start gap-3">
              <div className="flex h-[100px] w-[160px] shrink-0 items-center justify-center overflow-hidden border border-line bg-subtle">
                {coverPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
                  <img src={coverPreview} alt="Cover preview" className="size-full object-cover" />
                ) : (
                  <Icon name="image" size={32} className="text-fg-3" />
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/tiff"
                  onChange={(e) => chooseCover(e.target.files?.[0])}
                  className="sr-only"
                  id="ap-cover"
                />
                <div className="flex gap-1.5">
                  <label
                    htmlFor="ap-cover"
                    className="inline-flex cursor-pointer items-center gap-1.5 border border-line-strong bg-surface px-2.5 py-[5px] text-label hover:bg-subtle"
                  >
                    <Icon name="upload" size={14} />
                    {cover ? "Choose another image" : "Upload image"}
                  </label>
                  {cover && <Button onClick={clearCover}>Remove</Button>}
                </div>
                <p className="text-caption text-fg-3">
                  {cover ? cover.name : "PNG, JPG, WebP or TIFF, up to 25 MB. Location and camera data are removed."}
                </p>
                {coverError && <p className="text-caption text-error">{coverError}</p>}
              </div>
            </div>
          </FormSection>

          <FormSection title="Tags" aside="Pick a type, then one of your tags or a new one">
            <TagPicker
              tags={tags}
              onAdd={(tag) => setTags((list) => [...list, tag])}
              onRemove={(tag) =>
                setTags((list) => list.filter((t) => !(t.typeId === tag.typeId && t.name === tag.name)))
              }
              onTypeDeleted={(typeId, moveTo) =>
                setTags((list) => {
                  // Follow the choice made in Manage tag types: move the type's tags or drop them.
                  const kept = list.filter((t) => t.typeId !== typeId);
                  if (!moveTo) return kept;
                  const taken = new Set(kept.filter((k) => k.typeId === moveTo.id).map((k) => k.name.toLowerCase()));
                  const moved = list
                    .filter((t) => t.typeId === typeId && !taken.has(t.name.toLowerCase()))
                    .map((t) => ({ name: t.name, typeId: moveTo.id, type: moveTo }));
                  return [...kept, ...moved];
                })
              }
            />
          </FormSection>

          <FormSection title="PDF">
            <p className="flex items-center gap-1.5 text-body-sm text-fg-3">
              <Icon name="file" size={14} />
              PDF upload and open-access lookup arrive with the PDF viewer (milestone M3).
            </p>
          </FormSection>
        </form>
      </DialogContent>
    </Dialog>
  );
}
