import "server-only";

import sharp, { type Sharp } from "sharp";

export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_DIMENSION = 4000;

export type ProcessedImage = {
  buffer: Buffer;
  contentType: "image/png" | "image/jpeg" | "image/webp";
  extension: "png" | "jpg" | "webp";
  width: number;
  height: number;
};

export class ImageValidationError extends Error {}

/**
 * Validate and normalize an uploaded image (brief §8): PNG/JPG/WebP/TIFF up to 25 MB.
 * The format is detected from the file contents, not the browser-supplied type. Images are
 * re-encoded, which applies EXIF orientation and drops all metadata (EXIF, GPS, ICC comments).
 * TIFF is converted to PNG because browsers can't display it.
 */
export async function processImageUpload(file: File): Promise<ProcessedImage> {
  if (file.size === 0) throw new ImageValidationError("The image file is empty.");
  if (file.size > MAX_IMAGE_BYTES) throw new ImageValidationError("Images must be 25 MB or smaller.");

  const input = Buffer.from(await file.arrayBuffer());
  let format: string | undefined;
  try {
    format = (await sharp(input).metadata()).format;
  } catch {
    throw new ImageValidationError("That file isn't a readable image.");
  }

  const pipeline = sharp(input, { limitInputPixels: 268_402_689 })
    .rotate()
    .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true });

  let out: Sharp;
  let contentType: ProcessedImage["contentType"];
  let extension: ProcessedImage["extension"];
  switch (format) {
    case "jpeg":
      out = pipeline.jpeg({ quality: 90, mozjpeg: true });
      contentType = "image/jpeg";
      extension = "jpg";
      break;
    case "webp":
      out = pipeline.webp({ quality: 90 });
      contentType = "image/webp";
      extension = "webp";
      break;
    case "png":
    case "tiff":
      out = pipeline.png({ compressionLevel: 9 });
      contentType = "image/png";
      extension = "png";
      break;
    default:
      throw new ImageValidationError("Use a PNG, JPG, WebP or TIFF image.");
  }

  const { data, info } = await out.toBuffer({ resolveWithObject: true });
  return { buffer: data, contentType, extension, width: info.width, height: info.height };
}
