// Copies the PDF.js worker, its data files (character maps, standard fonts, image decoders, color
// profiles) and the viewer stylesheet (with its images) from node_modules into public/pdfjs, so the browser loads them from this app
// at the exact version of the installed library. Runs on install, dev and build; the output is
// generated, so public/pdfjs is git-ignored.
//
// Usage: node scripts/copy-pdfjs-assets.mjs

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const require = createRequire(join(root, "package.json"));
const pkgDir = dirname(require.resolve("pdfjs-dist/package.json"));
const version = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")).version;
const out = join(root, "public/pdfjs");
const stamp = join(out, "VERSION");
// Bump the suffix when this script copies different files, so existing copies are refreshed.
const tag = `${version}+2`;

if (existsSync(stamp) && readFileSync(stamp, "utf8").trim() === tag) process.exit(0);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(pkgDir, "build/pdf.worker.min.mjs"), join(out, "pdf.worker.min.mjs"));
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  if (existsSync(join(pkgDir, dir))) cpSync(join(pkgDir, dir), join(out, dir), { recursive: true });
}
// The viewer CSS is linked from /pdfjs rather than imported: pdfjs-dist is a server external
// package (for text extraction), and Next can't treat a CSS file from it as external.
cpSync(join(pkgDir, "web/pdf_viewer.css"), join(out, "pdf_viewer.css"));
cpSync(join(pkgDir, "web/images"), join(out, "images"), { recursive: true });
writeFileSync(stamp, `${tag}\n`);
console.log(`Copied PDF.js ${version} assets to public/pdfjs`);
