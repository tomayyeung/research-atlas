"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPaper, lookupPaperMetadata, type NewPaperInput } from "@/app/actions/papers";
import { lookupOpenAccessPdf } from "@/app/actions/pdf";
import { Icon } from "@/components/icons/Icon";
import { formatFileSize } from "@/components/paper/fileSize";
import { PdfDropZone, ProgressBar } from "@/components/paper/pdfUpload";
import {
  attachOpenAccess as fetchOpenAccessPdf,
  attachSummary,
  checkPdfFile,
  uploadPdf,
} from "@/components/pdf/uploadPdf";
import { TagPicker, type PickedTag } from "@/components/tags/TagPicker";
import { CheckboxMark } from "@/components/ui/bits";
import { Button } from "@/components/ui/Button";
import { Field, FormSection, inputClass, textareaClass } from "@/components/ui/form";
import { Dialog, DialogContent } from "@/components/ui/overlays";
import { useToast } from "@/components/ui/toast";
import { authorsToText, textToAuthors } from "@/lib/authors-text";
import type { PaperMetadata } from "@/lib/metadata/types";
import type { OpenAccessLookup } from "@/lib/pdf/open-access";

/**
 * Add paper (brief §6.3). No mockup exists yet; built from the design system and flagged for
 * review. A chosen PDF is uploaded once the paper exists; without one, an open-access copy found
 * via arXiv or Unpaywall can be attached instead. A PDF problem never loses the new paper: it is
 * reported as a warning and the paper still opens.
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

/** What happens after Add paper is pressed (the dialog can't be closed meanwhile). */
type SavePhase =
  { step: "creating" } | { step: "uploading"; fraction: number } | { step: "processing" } | { step: "downloading" };

function phaseLabel(phase: SavePhase | null): string {
  switch (phase?.step) {
    case "uploading":
      return `Uploading PDF ${Math.round(phase.fraction * 100)}%`;
    case "processing":
      return "Reading the PDF…";
    case "downloading":
      return "Downloading the open-access PDF…";
    default:
      return "Adding the paper…";
  }
}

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
  const [pdf, setPdf] = useState<File | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [openAccess, setOpenAccess] = useState<
    { status: "idle" } | { status: "checking" } | { status: "done"; lookup: OpenAccessLookup }
  >({ status: "idle" });
  const [attachOpenAccess, setAttachOpenAccess] = useState(true);
  const [phase, setPhase] = useState<SavePhase | null>(null);
  const lookupRun = useRef(0);

  // Leaving the page mid-upload would leave the paper without its PDF; ask first.
  const transferring = phase?.step === "uploading" || phase?.step === "processing" || phase?.step === "downloading";
  useEffect(() => {
    if (!transferring) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [transferring]);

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
        void findOpenAccess(result.metadata.doi, result.metadata.arxivId);
      } else {
        if (result.identifier?.kind === "url") setForm((f) => ({ ...f, sourceUrl: result.identifier!.value }));
        setLookup({ tone: "error", message: result.error });
      }
    });
  }

  /** After a metadata fetch: is there an open-access PDF for these identifiers? */
  async function findOpenAccess(doi: string | null | undefined, arxivId: string | null | undefined) {
    const run = ++lookupRun.current;
    if (!doi && !arxivId) {
      setOpenAccess({ status: "idle" });
      return;
    }
    setOpenAccess({ status: "checking" });
    const result = await lookupOpenAccessPdf({ doi, arxivId }).catch(
      () => ({ ok: false, error: "The open-access lookup couldn't be reached." }) as const,
    );
    if (run !== lookupRun.current) return;
    setOpenAccess(
      result.ok
        ? { status: "done", lookup: result.lookup }
        : { status: "done", lookup: { found: false, reason: "unavailable", message: result.error } },
    );
    setAttachOpenAccess(true);
  }

  function choosePdf(file: File) {
    const invalid = checkPdfFile(file);
    setPdfError(invalid);
    if (!invalid) setPdf(file);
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

    const openAccessPdf =
      !pdf && attachOpenAccess && openAccess.status === "done" && openAccess.lookup.found
        ? openAccess.lookup.pdf
        : null;

    startSave(async () => {
      setPhase({ step: "creating" });
      const result = await createPaper(data).catch(
        () =>
          ({
            ok: false,
            error: "The connection to the server was lost. Check your connection and try again.",
          }) as const,
      );
      if (!result.ok) {
        setPhase(null);
        setError(result.error);
        return;
      }
      const warnings = [...result.warnings];
      let attached: string | null = null;
      // The paper exists now; a PDF failure is only a warning.
      if (pdf) {
        const upload = await uploadPdf(result.id, pdf, (p) =>
          setPhase(p.phase === "uploading" ? { step: "uploading", fraction: p.fraction } : { step: "processing" }),
        );
        if (upload.ok) attached = `PDF attached. ${attachSummary(upload)}`;
        else warnings.push(`The PDF wasn't attached: ${upload.error} Attach it from the paper page.`);
      } else if (openAccessPdf) {
        setPhase({ step: "downloading" });
        const oa = await fetchOpenAccessPdf(result.id);
        if (oa.ok) attached = `Open-access PDF attached from ${oa.host}.`;
        else warnings.push(`The open-access PDF wasn't attached: ${oa.error}`);
      }
      setPhase(null);
      onOpenChange(false);
      router.push(`/papers/${result.id}`);
      if (warnings.length) toast.error("Paper added, with problems", warnings.join(" "));
      else toast.success("Paper added", ["It starts as Draft with no notes.", attached].filter(Boolean).join(" "));
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent
        title="Add paper"
        description="Fetch the details from an identifier, add a cover image and tags."
        footer={
          <>
            {saving ? (
              <p className="flex-1 text-caption text-fg-2" role="status" aria-live="polite">
                {transferring ? "Keep this dialog open until the PDF is attached." : phaseLabel(phase)}
              </p>
            ) : (
              <p className="flex-1 text-caption text-fg-3">New papers start as Draft with no notes.</p>
            )}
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

          <FormSection title="PDF" aside="Optional. Read and highlight it in the PDF viewer.">
            {pdf ? (
              <div className="flex items-center gap-2.5 border border-line bg-surface px-3 py-2">
                <Icon name="file" size={16} className="shrink-0 text-fg-2" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-label">{pdf.name}</span>
                  <span className="text-caption text-fg-3">
                    {formatFileSize(pdf.size)} · uploaded when you add the paper
                    {openAccess.status === "done" &&
                      openAccess.lookup.found &&
                      " (used instead of the open-access copy)"}
                  </span>
                </div>
                <Button onClick={() => setPdf(null)} disabled={saving}>
                  Remove
                </Button>
              </div>
            ) : (
              <PdfDropZone
                onFile={choosePdf}
                disabled={saving}
                title="Drop the paper’s PDF here"
                caption="PDF up to 50 MB"
                className="py-4"
              />
            )}
            {pdfError && (
              <p role="alert" className="flex items-start gap-1.5 text-caption text-error">
                <Icon name="x" size={12} className="mt-px shrink-0" />
                {pdfError}
              </p>
            )}
            {!pdf && openAccess.status === "checking" && (
              <p className="text-caption text-fg-3" role="status">
                Looking for an open-access PDF…
              </p>
            )}
            {!pdf &&
              openAccess.status === "done" &&
              (openAccess.lookup.found ? (
                <label className="flex cursor-pointer items-start gap-2 text-body-sm">
                  <input
                    type="checkbox"
                    className="peer sr-only"
                    checked={attachOpenAccess}
                    onChange={(e) => setAttachOpenAccess(e.target.checked)}
                    disabled={saving}
                  />
                  <CheckboxMark
                    checked={attachOpenAccess}
                    className="mt-[3px] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-neutral-strong"
                  />
                  <span className="flex flex-col">
                    <span>
                      Open-access PDF available via {openAccess.lookup.pdf.source} ({openAccess.lookup.pdf.host}).
                      Attach it
                    </span>
                    <span className="text-caption text-fg-3">
                      Downloaded and attached when you add the paper. Choosing a file above uses yours instead.
                    </span>
                  </span>
                </label>
              ) : (
                <p className="text-caption text-fg-3">{openAccess.lookup.message}</p>
              ))}
            {saving && phase && phase.step !== "creating" && (
              <div className="flex flex-col gap-1.5" role="status" aria-live="polite">
                <p className="text-body-sm text-fg-2">{phaseLabel(phase)}</p>
                <ProgressBar fraction={phase.step === "uploading" ? phase.fraction : null} />
              </div>
            )}
          </FormSection>
        </form>
      </DialogContent>
    </Dialog>
  );
}
