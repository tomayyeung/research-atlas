/**
 * Client-side checks for "Upload figure" (brief §6.8, §8): PNG, JPG, WebP or TIFF up to 25 MB.
 * The server validates the file contents again; these only give a clear message before uploading.
 */

export const MAX_FIGURE_IMAGE_BYTES = 25 * 1024 * 1024;

export const FIGURE_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/tiff,.png,.jpg,.jpeg,.webp,.tif,.tiff";

const TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/tiff", "image/x-tiff"]);
const EXTENSIONS = /\.(png|jpe?g|webp|tiff?)$/i;

type FileLike = { name: string; type: string; size: number };

/** A message saying why the file can't be used, or null when it looks fine. */
export function checkFigureImage(file: FileLike): string | null {
  const type = file.type.toLowerCase();
  // Some systems report no type (or a generic one) for TIFF: fall back to the extension.
  const untyped = !type || type === "application/octet-stream";
  if (!TYPES.has(type) && !(untyped && EXTENSIONS.test(file.name))) {
    return "Choose a PNG, JPG, WebP or TIFF image.";
  }
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_FIGURE_IMAGE_BYTES) return "Images must be 25 MB or smaller.";
  return null;
}

/** Browsers can't show TIFF previews (the server converts TIFF to PNG). */
export function canPreviewImage(file: FileLike): boolean {
  return !/tiff/i.test(file.type) && !/\.tiff?$/i.test(file.name);
}

/** The first image file in a drop or paste (DataTransfer.files), if any. */
export function firstFile(files: ArrayLike<File> | null | undefined): File | null {
  return files && files.length > 0 ? (files[0] ?? null) : null;
}
