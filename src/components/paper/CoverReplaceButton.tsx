"use client";

import clsx from "clsx";
import { useId } from "react";
import { useCoverUpload } from "./usePaperActions";

/** Text-link style "Replace" / "Change" control that uploads a new cover image. */
export function CoverReplaceButton({
  paperId,
  label,
  className,
}: {
  paperId: string;
  label: string;
  className?: string;
}) {
  const id = useId();
  const { upload, pending } = useCoverUpload(paperId);
  return (
    <>
      <input
        id={id}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/tiff"
        className="sr-only"
        disabled={pending}
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <label
        htmlFor={id}
        className={clsx(
          "cursor-pointer whitespace-nowrap text-link hover:underline",
          pending && "opacity-60",
          className,
        )}
      >
        {pending ? "Uploading…" : label}
      </label>
    </>
  );
}
