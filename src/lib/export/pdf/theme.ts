import { StyleSheet, type Styles } from "@react-pdf/renderer";
import type { PageSize } from "../types";

export type Style = Styles[string];

/** Design tokens from globals.css (a PDF can't read CSS variables). */
export const color = {
  text: "#16191f",
  text2: "#4b535c",
  text3: "#68717b",
  link: "#0b6b61",
  line: "#d5dbdb",
  lineStrong: "#a4aeb2",
  subtle: "#f5f6f7",
  neutralStrong: "#3a424b",
  highlight: "#fbefc4",
  white: "#ffffff",
} as const;

export const SANS = "Plex Sans";
export const MONO = "Plex Mono";
/** Fallback fonts (Noto, see fonts/OFL-Noto.txt) for characters IBM Plex doesn't have. */
export const NOTO_SANS = "Noto Sans";
export const NOTO_MONO = "Noto Sans Mono";
export const NOTO_MATH = "Noto Sans Math";
export const NOTO_SYMBOLS_2 = "Noto Sans Symbols 2";
export const NOTO_SYMBOLS = "Noto Sans Symbols";

/**
 * Font stacks: react-pdf picks, per character, the first family that has a glyph for it — so
 * Ca²⁺, 10⁻⁶, ⇌, ∝ or Greek in code print as written instead of as wrong characters.
 */
export const SANS_STACK = [SANS, NOTO_SANS, NOTO_MATH, NOTO_SYMBOLS_2, NOTO_SYMBOLS];
export const MONO_STACK = [MONO, NOTO_MONO, NOTO_SANS, NOTO_MATH, NOTO_SYMBOLS_2, NOTO_SYMBOLS];

/** Font size and line height (pt) of a run of text; blocks nested in table cells use `small`. */
export type Scale = { fontSize: number; lineHeight: number };

// The app's notes sizes (14/22 body, 18/26 H2, 15/22 H3) at 0.75pt per px.
export const body: Scale = { fontSize: 10.5, lineHeight: 16 };
export const small: Scale = { fontSize: 9, lineHeight: 13.5 };

const PAGE: Record<PageSize, { width: number; height: number }> = {
  A4: { width: 595.28, height: 841.89 },
  LETTER: { width: 612, height: 792 },
};
export const MARGIN_X = 60;

/** Width available to blocks on a page of this size. */
export function contentWidth(size: PageSize): number {
  return PAGE[size].width - 2 * MARGIN_X;
}

/**
 * Where the footer starts. It's placed from the top because react-pdf (4.9) drops a fixed,
 * bottom-anchored element that contains page numbers (render props) from every page.
 */
export function footerTop(size: PageSize): number {
  return PAGE[size].height - 48;
}

export const styles = StyleSheet.create({
  page: {
    fontFamily: SANS_STACK,
    fontSize: body.fontSize,
    lineHeight: body.lineHeight / body.fontSize,
    color: color.text,
    paddingTop: 54,
    paddingBottom: 66,
    paddingHorizontal: MARGIN_X,
  },
  footer: {
    position: "absolute",
    left: MARGIN_X,
    right: MARGIN_X,
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 0.75,
    borderTopColor: color.line,
    paddingTop: 6,
    fontSize: 8,
    lineHeight: 1.4,
    color: color.text3,
  },

  eyebrow: { fontSize: 7.5, fontWeight: 600, letterSpacing: 0.6, color: color.text3, textTransform: "uppercase" },
  title: { marginTop: 6, fontSize: 18, lineHeight: 1.3, fontWeight: 600 },
  authors: { marginTop: 6, fontSize: 10, lineHeight: 1.45, color: color.text2 },
  citation: { marginTop: 6, fontSize: 8.5, lineHeight: 1.45, color: color.text2 },
  meta: { marginTop: 8, flexDirection: "row", flexWrap: "wrap", fontSize: 8.25, lineHeight: 1.45, color: color.text3 },
  titleRule: { marginTop: 14, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: color.lineStrong },

  h2: { fontSize: 13.5, lineHeight: 1.45, fontWeight: 600 },
  h3: { fontSize: 11.25, lineHeight: 1.45, fontWeight: 600 },
  emptySection: { fontSize: 9, lineHeight: 1.45, fontStyle: "italic", color: color.text3 },

  quote: { flexDirection: "row" },
  quoteBar: { width: 2.25, backgroundColor: color.neutralStrong },
  quoteBody: { flex: 1, paddingLeft: 10.5, color: color.text2, fontStyle: "italic" },
  quoteFooter: { marginTop: 4, flexDirection: "row", alignItems: "center", fontStyle: "normal" },
  caption: { fontSize: 8.25, lineHeight: 1.4, color: color.text3, fontStyle: "normal" },

  codeBlock: {
    borderWidth: 0.75,
    borderColor: color.line,
    backgroundColor: color.subtle,
    paddingVertical: 6,
    paddingHorizontal: 9,
  },
  codeText: { fontFamily: MONO_STACK, fontSize: 8.5, lineHeight: 1.45 },

  rule: { borderTopWidth: 0.75, borderTopColor: color.line, marginVertical: 4 },

  chip: {
    borderWidth: 0.75,
    borderColor: color.lineStrong,
    backgroundColor: color.subtle,
    paddingHorizontal: 3,
    fontFamily: MONO_STACK,
    fontSize: 7.5,
    lineHeight: 1.5,
    color: color.link,
  },

  figureImageBox: { borderWidth: 0.75, borderColor: color.line, alignItems: "center", justifyContent: "center" },
  figurePlaceholder: {
    height: 72,
    backgroundColor: color.subtle,
    fontSize: 8.25,
    color: color.text3,
  },
  figureCaption: { marginTop: 4, flexDirection: "row", alignItems: "flex-start", fontSize: 9, lineHeight: 1.45 },

  finding: { flexDirection: "row" },
  findingLabel: {
    alignSelf: "flex-start",
    marginRight: 7,
    borderWidth: 0.75,
    borderColor: color.lineStrong,
    backgroundColor: color.subtle,
    paddingHorizontal: 4,
    fontSize: 7.5,
    lineHeight: 1.6,
    fontWeight: 600,
    color: color.text2,
  },

  table: { borderWidth: 0.75, borderColor: color.lineStrong },
  tableRow: { flexDirection: "row" },
  tableCell: { paddingVertical: 4.5, paddingHorizontal: 7.5 },
  tableHeaderRow: { backgroundColor: color.subtle, borderBottomWidth: 0.75, borderBottomColor: color.lineStrong },

  checkbox: { width: 8.5, height: 8.5, borderWidth: 0.75, alignItems: "center", justifyContent: "center" },

  footnotes: { marginTop: 20, paddingTop: 8, borderTopWidth: 0.75, borderTopColor: color.line },
  footnote: { marginTop: 3, flexDirection: "row", fontSize: 8.5, lineHeight: 1.45, color: color.text2 },
});
