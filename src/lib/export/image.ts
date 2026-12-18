import sharp, { type Sharp } from "sharp";
import type { ExportImage } from "./types";

/** Longest edge (px) of an embedded image: about 220 dpi across an A4 text column. */
const MAX_EDGE = 1600;
/** A lossless image bigger than this is re-encoded as JPEG to keep the PDF small. */
const MAX_PNG_BYTES = 3 * 1024 * 1024;
const MAX_INPUT_PIXELS = 268_402_689;
const READABLE = new Set(["jpeg", "png", "webp", "tiff"]);

/**
 * Turn a stored figure image into something a PDF can embed: PNG or JPEG only (WebP and TIFF
 * are converted), oriented, sRGB, and scaled down to MAX_EDGE.
 */
export async function toPdfImage(input: Buffer): Promise<ExportImage> {
  const { format } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  if (!format || !READABLE.has(format)) throw new Error(`Unsupported image format: ${format ?? "unknown"}`);

  const pipeline = () =>
    sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .toColourspace("srgb");
  const jpeg = async (source: Sharp): Promise<ExportImage> => {
    const { data, info } = await source.jpeg({ quality: 85, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    return { data, format: "jpg", width: info.width, height: info.height };
  };

  if (format === "jpeg") return jpeg(pipeline());
  const { data, info } = await pipeline().png({ compressionLevel: 8 }).toBuffer({ resolveWithObject: true });
  if (data.length <= MAX_PNG_BYTES) return { data, format: "png", width: info.width, height: info.height };
  return jpeg(pipeline().flatten({ background: "#ffffff" }));
}
