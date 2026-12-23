"use client";

import clsx from "clsx";
import { useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/overlays";
import { CoverPicker } from "./CoverPicker";
import { useCoverUpload } from "./usePaperActions";

/**
 * Text-link style "Replace" / "Change" control for a paper's cover: a small menu to choose one of
 * the paper's figures (CoverPicker) or upload a new image.
 */
export function CoverReplaceButton({
  paperId,
  currentCoverId,
  label,
  className,
}: {
  paperId: string;
  /** The figure that is the cover now (marked in the picker), or null. */
  currentCoverId: string | null;
  label: string;
  className?: string;
}) {
  const { upload, pending } = useCoverUpload(paperId);
  const inputRef = useRef<HTMLInputElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/tiff"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        disabled={pending}
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <Menu>
        <MenuTrigger
          disabled={pending}
          aria-label={pending ? "Uploading the cover image" : `${label} cover image`}
          className={clsx(
            "inline-flex items-center gap-0.5 whitespace-nowrap text-link outline-none hover:underline focus-visible:outline-2 focus-visible:outline-sel-line disabled:opacity-60",
            className,
          )}
        >
          {pending ? "Uploading…" : label}
          {!pending && <Icon name="chevron-down" size={12} />}
        </MenuTrigger>
        <MenuContent align="end" className="w-[280px]">
          <MenuItem
            icon="image"
            title="Choose from this paper’s figures…"
            description="Use a figure you uploaded or captured"
            onSelect={() => setPickerOpen(true)}
          />
          <MenuItem
            icon="upload"
            title="Upload a new image…"
            description="It’s also added to the paper’s figures"
            onSelect={() => inputRef.current?.click()}
          />
        </MenuContent>
      </Menu>
      <CoverPicker paperId={paperId} currentCoverId={currentCoverId} open={pickerOpen} onOpenChange={setPickerOpen} />
    </>
  );
}
