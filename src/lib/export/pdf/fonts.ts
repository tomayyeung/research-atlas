import path from "node:path";
import { Font } from "@react-pdf/renderer";
import type { ExportFigure, ExportInput } from "../types";
import { hyphenate } from "./hyphenate";
import {
  MONO,
  MONO_STACK,
  NOTO_MATH,
  NOTO_MONO,
  NOTO_SANS,
  NOTO_SYMBOLS,
  NOTO_SYMBOLS_2,
  SANS,
  SANS_STACK,
} from "./theme";

// IBM Plex, the app's typeface (fonts/OFL.txt), and Noto fallbacks for what Plex lacks
// (fonts/OFL-Noto.txt). Spelled out as literal paths from the project root so Next's output
// tracing ships the files with the route.
const PLEX_SANS_REGULAR = path.join(process.cwd(), "src/lib/export/fonts/IBMPlexSans-Regular.ttf");
const PLEX_SANS_ITALIC = path.join(process.cwd(), "src/lib/export/fonts/IBMPlexSans-Italic.ttf");
const PLEX_SANS_SEMIBOLD = path.join(process.cwd(), "src/lib/export/fonts/IBMPlexSans-SemiBold.ttf");
const PLEX_SANS_SEMIBOLD_ITALIC = path.join(process.cwd(), "src/lib/export/fonts/IBMPlexSans-SemiBoldItalic.ttf");
const PLEX_MONO_REGULAR = path.join(process.cwd(), "src/lib/export/fonts/IBMPlexMono-Regular.ttf");
const NOTO_SANS_REGULAR = path.join(process.cwd(), "src/lib/export/fonts/NotoSans-Regular.ttf");
const NOTO_SANS_ITALIC = path.join(process.cwd(), "src/lib/export/fonts/NotoSans-Italic.ttf");
const NOTO_SANS_SEMIBOLD = path.join(process.cwd(), "src/lib/export/fonts/NotoSans-SemiBold.ttf");
const NOTO_SANS_SEMIBOLD_ITALIC = path.join(process.cwd(), "src/lib/export/fonts/NotoSans-SemiBoldItalic.ttf");
const NOTO_MONO_REGULAR = path.join(process.cwd(), "src/lib/export/fonts/NotoSansMono-Regular.ttf");
const NOTO_MATH_REGULAR = path.join(process.cwd(), "src/lib/export/fonts/NotoSansMath-Regular.ttf");
const NOTO_SYMBOLS_2_REGULAR = path.join(process.cwd(), "src/lib/export/fonts/NotoSansSymbols2-Regular.ttf");
const NOTO_SYMBOLS_REGULAR = path.join(process.cwd(), "src/lib/export/fonts/NotoSansSymbols-Regular.ttf");

/** A family with one file: bold or italic text uses it rather than failing to resolve. */
function registerSingle(family: string, src: string) {
  Font.register({
    family,
    fonts: [
      { src, fontWeight: 400 },
      { src, fontWeight: 400, fontStyle: "italic" },
    ],
  });
}

/**
 * Register the PDF fonts and the hyphenation callback with react-pdf (a process-wide store).
 * Safe to call on every render: the store is checked rather than a module flag, so a reloaded
 * module in development doesn't register the fonts twice.
 */
export function registerPdfFonts(): void {
  if (Font.getRegisteredFontFamilies().includes(NOTO_SYMBOLS)) return;
  Font.register({
    family: SANS,
    fonts: [
      { src: PLEX_SANS_REGULAR, fontWeight: 400 },
      { src: PLEX_SANS_ITALIC, fontWeight: 400, fontStyle: "italic" },
      { src: PLEX_SANS_SEMIBOLD, fontWeight: 600 },
      { src: PLEX_SANS_SEMIBOLD_ITALIC, fontWeight: 600, fontStyle: "italic" },
    ],
  });
  Font.register({
    family: NOTO_SANS,
    fonts: [
      { src: NOTO_SANS_REGULAR, fontWeight: 400 },
      { src: NOTO_SANS_ITALIC, fontWeight: 400, fontStyle: "italic" },
      { src: NOTO_SANS_SEMIBOLD, fontWeight: 600 },
      { src: NOTO_SANS_SEMIBOLD_ITALIC, fontWeight: 600, fontStyle: "italic" },
    ],
  });
  registerSingle(MONO, PLEX_MONO_REGULAR);
  registerSingle(NOTO_MONO, NOTO_MONO_REGULAR);
  registerSingle(NOTO_MATH, NOTO_MATH_REGULAR);
  registerSingle(NOTO_SYMBOLS_2, NOTO_SYMBOLS_2_REGULAR);
  // Registered last: its presence means the whole set is (see the check above).
  registerSingle(NOTO_SYMBOLS, NOTO_SYMBOLS_REGULAR);
  Font.registerHyphenationCallback(hyphenate);
}

type GlyphFont = { hasGlyphForCodePoint(codePoint: number): boolean };

/** Whether some font of the stacks can draw a code point. */
export type Coverage = (codePoint: number) => boolean;

let coverage: Promise<Coverage> | null = null;

/**
 * Glyph coverage of the PDF fonts (the union of both stacks; they share their fallbacks). Loads
 * the regular faces once per process.
 */
export function pdfCoverage(): Promise<Coverage> {
  coverage ??= (async () => {
    registerPdfFonts();
    const families = [...new Set([...SANS_STACK, ...MONO_STACK])];
    const fonts = await Promise.all(
      families.map(async (fontFamily) => {
        await Font.load({ fontFamily, fontWeight: 400 });
        return Font.getFont({ fontFamily, fontWeight: 400 })?.data as GlyphFont | null | undefined;
      }),
    );
    const loaded = fonts.filter((font): font is GlyphFont => Boolean(font?.hasGlyphForCodePoint));
    const cache = new Map<number, boolean>();
    return (codePoint: number) => {
      let covered = cache.get(codePoint);
      if (covered === undefined) {
        covered = loaded.some((font) => font.hasGlyphForCodePoint(codePoint));
        cache.set(codePoint, covered);
      }
      return covered;
    };
  })().catch((err) => {
    coverage = null;
    throw err;
  });
  return coverage;
}

/** Text IBM Plex fully covers (printable ASCII, Latin-1, Latin Extended-A): no lookup needed. */
const PLAIN = /^[\t\n\r\u0020-\u007e\u00a0-\u017f]*$/;

/** Invisible formatting characters: dropped when no font has them (they'd print as junk). */
function isInvisible(codePoint: number): boolean {
  return (
    (codePoint >= 0x200b && codePoint <= 0x200f) ||
    (codePoint >= 0x2060 && codePoint <= 0x2064) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    codePoint === 0xfeff ||
    (codePoint >= 0xe0100 && codePoint <= 0xe01ef)
  );
}

/**
 * `text` with every character the PDF fonts can't draw replaced by "�" (invisible ones dropped).
 * Without this react-pdf falls back to Helvetica, which prints a *different* character (the low
 * byte of the code point: "Ca²⁺" became "Ca²z"); a visible placeholder is honest about it.
 */
export function pdfSafeText(text: string, covers: Coverage): string {
  if (PLAIN.test(text)) return text;
  let out = "";
  for (const char of text) {
    const codePoint = char.codePointAt(0)!;
    if (codePoint < 0x20 || covers(codePoint)) out += char;
    else if (!isInvisible(codePoint)) out += "�";
  }
  return out;
}

/** Keys whose values are identifiers or targets, never printed. */
const NOT_PRINTED = new Set([
  "type",
  "id",
  "href",
  "figureId",
  "highlightId",
  "figureIds",
  "auto",
  "width",
  "sourceUrl",
]);

function safeDeep<T>(value: T, covers: Coverage): T {
  if (typeof value === "string") return pdfSafeText(value, covers) as T;
  if (Array.isArray(value)) return value.map((item) => safeDeep(item, covers)) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = NOT_PRINTED.has(key) ? item : safeDeep(item, covers);
    return out as T;
  }
  return value;
}

/** The export input with every printed string made drawable (see pdfSafeText). */
export function pdfSafeInput(input: ExportInput, covers: Coverage): ExportInput {
  const figures = new Map<string, ExportFigure>();
  for (const [id, figure] of input.figures) {
    figures.set(id, {
      ...figure,
      label: figure.label === null ? null : pdfSafeText(figure.label, covers),
      caption: pdfSafeText(figure.caption, covers),
    });
  }
  return { ...input, paper: safeDeep(input.paper, covers), doc: safeDeep(input.doc, covers), figures };
}
