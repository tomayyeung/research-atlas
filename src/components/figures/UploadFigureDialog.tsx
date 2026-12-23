"use client";

import clsx from "clsx";
import { useEffect, useId, useState, useTransition } from "react";
import { uploadFigure } from "@/app/actions/figures";
import { Icon } from "@/components/icons/Icon";
import { formatFileSize } from "@/components/paper/fileSize";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/form";
import { Dialog, DialogClose, DialogContent, Popover, PopoverContent, PopoverTrigger } from "@/components/ui/overlays";
import { selectTriggerClass } from "@/components/ui/SelectMenu";
import type { FigureItem, FigurePaper, FigureType } from "@/lib/figures/model";
import { FIGURE_IMAGE_ACCEPT, canPreviewImage, checkFigureImage, firstFile } from "@/lib/figures/upload";
import { appendFigureDetails, emptyFigureDetails, FigureDetailsFields } from "./FigureDetailsFields";
import { PaperOptionList } from "./PaperOptionList";

function PaperPicker({
  papers,
  value,
  onChange,
  disabled,
}: {
  papers: FigurePaper[];
  value: string | null;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const paper = value ? papers.find((p) => p.id === value) : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id="upload-figure-paper"
        disabled={disabled}
        aria-label={`Paper: ${paper ? `${paper.citation}, ${paper.title}` : "none chosen"}`}
        className={clsx(selectTriggerClass, "h-auto min-h-7 py-1")}
      >
        {paper ? (
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
            <span className="shrink-0 text-title">{paper.citation}</span>
            <span className="min-w-0 truncate text-body-sm text-fg-2">{paper.title}</span>
          </span>
        ) : (
          <span className="min-w-0 flex-1 text-fg-3">Choose a paper…</span>
        )}
        <Icon name="chevron-down" size={12} className="shrink-0 text-fg-2" />
      </PopoverTrigger>
      <PopoverContent className="flex max-h-[min(420px,60vh)] w-(--radix-popover-trigger-width) flex-col">
        <PaperOptionList
          papers={papers}
          value={value}
          autoFocus
          onChoose={(p) => {
            onChange(p.id);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function DropZone({
  file,
  previewUrl,
  error,
  disabled,
  onFile,
}: {
  file: File | null;
  previewUrl: string | null;
  error: string | null;
  disabled?: boolean;
  onFile: (file: File | null) => void;
}) {
  const inputId = useId();
  const [over, setOver] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-label text-fg-2">Image</span>
      <div
        onDragOver={(e) => {
          if (disabled) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!disabled) onFile(firstFile(e.dataTransfer.files));
        }}
        className={clsx(
          "flex min-h-[150px] items-center gap-4 border border-dashed p-3",
          over
            ? "border-neutral-strong bg-selected"
            : error
              ? "border-error bg-surface"
              : "border-line-strong bg-subtle",
        )}
      >
        {file ? (
          <>
            <div className="flex h-[126px] w-[200px] shrink-0 items-center justify-center overflow-hidden border border-line bg-surface">
              {previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
                <img src={previewUrl} alt="Preview of the chosen image" className="size-full object-contain" />
              ) : (
                <span className="flex flex-col items-center gap-1 px-3 text-center text-caption text-fg-3">
                  <Icon name="image" size={32} />
                  No preview for TIFF. It’s converted to PNG when you upload.
                </span>
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="truncate text-label text-fg" title={file.name}>
                {file.name}
              </span>
              <span className="font-mono text-mono-sm text-fg-3">{formatFileSize(file.size)}</span>
              <label
                htmlFor={inputId}
                className={clsx(
                  "mt-1 w-fit cursor-pointer text-body-sm text-link hover:underline",
                  disabled && "opacity-50",
                )}
              >
                Choose another image
              </label>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center gap-1.5 text-center">
            <Icon name="upload" size={32} className="text-fg-3" />
            <p className="text-body-sm text-fg-2">
              Drop an image here, or{" "}
              <label htmlFor={inputId} className="cursor-pointer text-link hover:underline">
                choose a file
              </label>
            </p>
            <p className="text-caption text-fg-3">PNG, JPG, WebP or TIFF, up to 25 MB</p>
          </div>
        )}
        <input
          id={inputId}
          type="file"
          accept={FIGURE_IMAGE_ACCEPT}
          className="sr-only"
          disabled={disabled}
          onChange={(e) => {
            onFile(firstFile(e.target.files));
            e.target.value = "";
          }}
        />
      </div>
      {error && (
        <p role="alert" className="text-caption text-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** The dialog's content, mounted fresh each time the dialog opens. */
function UploadFigureContent({
  papers,
  defaultPaperId,
  types,
  onTypesChange,
  onUploaded,
}: {
  papers: FigurePaper[];
  defaultPaperId: string | null;
  types: FigureType[];
  onTypesChange: (types: FigureType[]) => void;
  onUploaded: (figure: FigureItem) => void;
}) {
  const [paperId, setPaperId] = useState<string | null>(defaultPaperId);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [details, setDetails] = useState(() => emptyFigureDetails());
  const [error, setError] = useState<string | null>(null);
  const [uploading, startUpload] = useTransition();

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  function chooseFile(next: File | null) {
    if (!next) return;
    const problem = checkFigureImage(next);
    setFileError(problem);
    setError(null);
    if (problem) return;
    setFile(next);
    setPreviewUrl(canPreviewImage(next) ? URL.createObjectURL(next) : null);
  }

  function submit() {
    if (uploading) return;
    if (!paperId) {
      setError("Choose the paper this figure belongs to.");
      return;
    }
    if (!file) {
      setFileError("Choose an image to upload.");
      return;
    }
    setError(null);
    const formData = new FormData();
    formData.set("paperId", paperId);
    formData.set("image", file);
    appendFigureDetails(formData, details);
    startUpload(async () => {
      try {
        const result = await uploadFigure(formData);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        onUploaded(result.figure);
      } catch {
        setError("Couldn't reach the server. Check your connection and try again.");
      }
    });
  }

  const blockWhileUploading = (e: Event) => uploading && e.preventDefault();

  return (
    <DialogContent
      title="Upload figure"
      description="Add an image of a figure to one of your papers."
      className="w-[min(640px,calc(100vw-32px))]!"
      onInteractOutside={blockWhileUploading}
      onEscapeKeyDown={blockWhileUploading}
      footer={
        <>
          <p aria-live="polite" className="flex-1 text-caption text-fg-3">
            {uploading ? "Uploading and processing the image…" : ""}
          </p>
          <DialogClose asChild>
            <Button disabled={uploading}>Cancel</Button>
          </DialogClose>
          <Button type="submit" form="upload-figure-form" variant="primary" icon="upload" disabled={uploading}>
            {uploading ? "Uploading…" : "Upload figure"}
          </Button>
        </>
      }
    >
      <form
        id="upload-figure-form"
        className="flex flex-col gap-3.5 px-4 py-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Paper" htmlFor="upload-figure-paper">
          <PaperPicker papers={papers} value={paperId} onChange={setPaperId} disabled={uploading} />
        </Field>
        <DropZone file={file} previewUrl={previewUrl} error={fileError} disabled={uploading} onFile={chooseFile} />
        <FigureDetailsFields
          value={details}
          onChange={setDetails}
          types={types}
          onTypesChange={onTypesChange}
          idPrefix="upload-figure"
          disabled={uploading}
        />
        {error && (
          <p role="alert" className="text-body-sm text-error">
            {error}
          </p>
        )}
      </form>
    </DialogContent>
  );
}

/** "Upload figure": paper, image, details (brief §6.8). */
export function UploadFigureDialog({
  open,
  onOpenChange,
  ...props
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  papers: FigurePaper[];
  defaultPaperId: string | null;
  types: FigureType[];
  onTypesChange: (types: FigureType[]) => void;
  onUploaded: (figure: FigureItem) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <UploadFigureContent {...props} />}
    </Dialog>
  );
}
