"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { CoverImage } from "@/components/ui/CoverImage";
import { figureName } from "@/components/notes/figureName";
import { FIGURE_ACCEPT, useEditorData, type EditorFigure } from "../EditorDataContext";

/** Upload limit for figures (the server checks the same; brief §8). */
export const MAX_FIGURE_BYTES = 25 * 1024 * 1024;
const FIGURE_TYPES = new Set(FIGURE_ACCEPT.split(","));
const FIGURE_EXTENSION = /\.(png|jpe?g|webp|tiff?)$/i;

/** Why `file` can't be uploaded as a figure (type or size), or null if it can. */
export function imageProblem(file: { name: string; type: string; size: number }): string | null {
  const typeOk = file.type ? FIGURE_TYPES.has(file.type) : FIGURE_EXTENSION.test(file.name);
  if (!typeOk) return "Use a PNG, JPG, WebP or TIFF image.";
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_FIGURE_BYTES) return "Images must be 25 MB or smaller.";
  return null;
}

/**
 * Upload an image (it becomes one of the paper's Figures) or pick one of the paper's existing
 * figures. Used by an empty figure block and by a figure's "Replace image".
 */
export function FigurePicker({
  currentId,
  onPick,
  autoFocusToken = 0,
  className,
}: {
  currentId?: string | null;
  onPick: (figure: EditorFigure) => void;
  /** Focuses the upload button whenever it changes to a new non-zero value. */
  autoFocusToken?: number;
  className?: string;
}) {
  const { figures, uploadFigure } = useEditorData();
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLButtonElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (autoFocusToken) uploadRef.current?.focus();
  }, [autoFocusToken]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    // Same rules and messages as the server, checked before sending (a file over the request
    // limit would otherwise fail with a raw transport error).
    const problem = imageProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    setUploading(true);
    setError(null);
    try {
      onPick(await uploadFigure(file));
    } catch (err) {
      setError(
        err instanceof Error && !(err instanceof TypeError) && err.message
          ? err.message
          : "Couldn't upload the image. Check your connection and try again.",
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className={clsx("flex flex-col gap-2.5 font-sans", className)}>
      <div className="flex items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept={FIGURE_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          disabled={uploading}
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          ref={uploadRef}
          type="button"
          data-node-edit=""
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
          className="inline-flex shrink-0 items-center gap-1.5 border border-line-strong bg-surface px-2.5 py-[5px] text-label text-fg enabled:hover:bg-subtle disabled:cursor-wait disabled:opacity-60"
        >
          <Icon name="upload" size={14} />
          {uploading ? "Uploading…" : "Upload image"}
        </button>
        <span className="text-caption text-fg-3">
          PNG, JPG, WebP or TIFF, up to 25 MB. Added to this paper’s Figures.
        </span>
      </div>
      {error && (
        <p role="alert" className="text-caption text-error">
          {error}
        </p>
      )}
      {figures.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="eyebrow">Or pick one of this paper’s figures</p>
          <div className="grid grid-cols-4 gap-2">
            {figures.map((figure, index) => {
              const name = figureName(figure.label, figure.caption, index + 1);
              return (
                <button
                  key={figure.id}
                  type="button"
                  aria-pressed={figure.id === currentId}
                  onClick={() => onPick(figure)}
                  className={clsx(
                    "flex min-w-0 flex-col gap-1 border p-1 text-left hover:bg-subtle",
                    figure.id === currentId ? "border-neutral-strong bg-selected" : "border-line",
                  )}
                >
                  <CoverImage url={figure.url} alt={name} fit="contain" className="h-16 w-full bg-subtle" />
                  <span className="truncate text-caption text-fg-2">{name}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <p className="text-caption text-fg-3">This paper has no figures yet — upload one.</p>
      )}
    </div>
  );
}
