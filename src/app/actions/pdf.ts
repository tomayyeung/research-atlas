"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { PDFS_BUCKET, pdfDownloadName, signPdf } from "@/lib/data/pdf";
import { asAuthors, shortCitation, yearOf } from "@/lib/format";
import { extractPdf, PdfValidationError, type ExtractedPdf } from "@/lib/pdf/extract";
import { downloadPdf, findOpenAccessPdf, type OpenAccessLookup } from "@/lib/pdf/open-access";
import { MAX_PDF_BYTES } from "@/lib/pdf/rects";
import { snippets, type TextSnippet } from "@/lib/pdf/text";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { failure, SIGNED_OUT, uuid, type ActionResult } from "./shared";

/**
 * PDF upload, open-access fetch, removal and text search. Uploads go straight from the browser to
 * Storage with a signed upload URL (PDFs are up to 50 MB, more than Server Actions accept); the
 * server then validates the stored file, extracts its text and attaches it in one transaction.
 */

const filenameSchema = z
  .string()
  .trim()
  .max(300)
  .transform((v) => v.replace(/[\u0000-\u001f]/g, "") || "paper.pdf");

/** Where a paper's PDFs live: pdfs/{owner}/{paper}/{random}.pdf (storage RLS checks the owner prefix). */
const pathPattern = (ownerId: string, paperId: string) =>
  new RegExp(`^${ownerId}/${paperId}/[0-9a-f-]{36}\\.pdf$`, "i");

async function ownPaper(supabase: ServerSupabase, paperId: string) {
  const { data } = await supabase
    .from("papers")
    .select("id, title, authors, published_on, doi, arxiv_id, pdf_path")
    .eq("id", paperId)
    .maybeSingle();
  return data;
}

export type PdfAttached = { pageCount: number | null; textStatus: ExtractedPdf["textStatus"] };

/** Store already-validated bytes' extraction result and point the paper at `path`. Removes the old file. */
async function attach(
  supabase: ServerSupabase,
  paperId: string,
  path: string,
  filename: string,
  size: number,
  source: "upload" | "open_access",
  extracted: ExtractedPdf,
): Promise<PdfAttached> {
  const { data: oldPath, error } = await supabase.rpc("attach_pdf", {
    p_paper_id: paperId,
    p_path: path,
    p_filename: filename,
    p_size_bytes: size,
    // Null when the server couldn't open the file in time (generated RPC types don't allow null).
    p_page_count: extracted.pageCount as number,
    p_source: source,
    p_text_status: extracted.textStatus,
    p_pages: extracted.pages,
  });
  if (error) throw new Error(error.message);
  // The previous file, and any upload that was never attached (tab closed mid-way), go.
  await removePaperFiles(supabase, path.slice(0, path.lastIndexOf("/")), path, oldPath);
  return { pageCount: extracted.pageCount, textStatus: extracted.textStatus };
}

/** Delete the files in a paper's PDF folder ({owner}/{paper}) except `keep`. Best-effort. */
async function removePaperFiles(supabase: ServerSupabase, folder: string, keep: string | null, known?: string | null) {
  const { data: files, error } = await supabase.storage.from(PDFS_BUCKET).list(folder, { limit: 100 });
  if (error) console.error("removePaperFiles: list", error);
  const paths = new Set((files ?? []).map((f) => `${folder}/${f.name}`));
  if (known) paths.add(known);
  if (keep) paths.delete(keep);
  if (paths.size === 0) return;
  const { error: removeError } = await supabase.storage.from(PDFS_BUCKET).remove([...paths]);
  if (removeError) console.error("removePaperFiles: remove", removeError);
}

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

/** Step 1 of an upload: a signed URL the browser PUTs the file to. */
export async function createPdfUpload(
  paperId: string,
  size: number,
): Promise<ActionResult<{ path: string; signedUrl: string }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const id = uuid.parse(paperId);
    if (!Number.isFinite(size) || size <= 0) return { ok: false, error: "The file is empty." };
    if (size > MAX_PDF_BYTES) return { ok: false, error: "PDFs are limited to 50 MB." };

    const supabase = await createClient();
    if (!(await ownPaper(supabase, id))) return { ok: false, error: "Paper not found." };

    const path = `${user.id}/${id}/${crypto.randomUUID()}.pdf`;
    const { data, error } = await supabase.storage.from(PDFS_BUCKET).createSignedUploadUrl(path);
    if (error || !data) throw new Error(error?.message ?? "no upload URL");
    return { ok: true, path: data.path, signedUrl: data.signedUrl };
  } catch (err) {
    return failure(err, "Couldn't start the upload. Try again.");
  }
}

/** Step 2: validate the uploaded file, extract its text and attach it (replacing any previous PDF). */
export async function attachUploadedPdf(
  paperId: string,
  path: string,
  filename: string,
): Promise<ActionResult<PdfAttached>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  let supabase: ServerSupabase | null = null;
  let storedPath: string | null = null;
  try {
    const id = uuid.parse(paperId);
    const name = filenameSchema.parse(filename);
    if (!pathPattern(user.id, id).test(path)) return { ok: false, error: "Upload not found. Try again." };
    supabase = await createClient();
    if (!(await ownPaper(supabase, id))) return { ok: false, error: "Paper not found." };

    storedPath = path;
    const { data: blob, error } = await supabase.storage.from(PDFS_BUCKET).download(path);
    if (error || !blob) return { ok: false, error: "Upload not found. Try again." };
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const extracted = await extractPdf(bytes);
    const result = await attach(supabase, id, path, name, bytes.byteLength, "upload", extracted);
    storedPath = null;
    refresh();
    return { ok: true, ...result };
  } catch (err) {
    if (err instanceof PdfValidationError) return { ok: false, error: err.message };
    return failure(err, "Couldn't attach the PDF. Try again.");
  } finally {
    // Anything not attached is deleted again.
    if (supabase && storedPath) await supabase.storage.from(PDFS_BUCKET).remove([storedPath]);
  }
}

// ---------------------------------------------------------------------------
// Open access
// ---------------------------------------------------------------------------

const idsSchema = z.object({
  doi: z.string().trim().max(300).nullable().optional(),
  arxivId: z.string().trim().max(50).nullable().optional(),
});

/** Whether an open-access PDF exists for these identifiers (Add paper, before the paper exists). */
export async function lookupOpenAccessPdf(ids: {
  doi?: string | null;
  arxivId?: string | null;
}): Promise<ActionResult<{ lookup: OpenAccessLookup }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const input = idsSchema.parse(ids);
    return { ok: true, lookup: await findOpenAccessPdf({ doi: input.doi || null, arxivId: input.arxivId || null }) };
  } catch (err) {
    return failure(err, "Couldn't look for an open-access PDF.");
  }
}

export type OpenAccessAttachResult =
  | ({ ok: true; source: string; host: string } & PdfAttached)
  | { ok: false; error: string; /** Where to get the PDF by hand. */ url?: string | null };

/**
 * Find an open-access PDF for the paper (by its own DOI / arXiv id, looked up again here so the
 * client never supplies a URL), download it and attach it.
 */
export async function attachOpenAccessPdf(paperId: string): Promise<OpenAccessAttachResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  let landing: string | null = null;
  try {
    const id = uuid.parse(paperId);
    const supabase = await createClient();
    const paper = await ownPaper(supabase, id);
    if (!paper) return { ok: false, error: "Paper not found." };

    const lookup = await findOpenAccessPdf({ doi: paper.doi, arxivId: paper.arxiv_id });
    if (!lookup.found) return { ok: false, error: lookup.message };
    landing = lookup.pdf.landingUrl ?? lookup.pdf.pdfUrl;

    const bytes = await downloadPdf(lookup.pdf.pdfUrl);
    const extracted = await extractPdf(bytes);
    const path = `${user.id}/${id}/${crypto.randomUUID()}.pdf`;
    const { error: uploadError } = await supabase.storage
      .from(PDFS_BUCKET)
      .upload(path, bytes, { contentType: "application/pdf", upsert: false });
    if (uploadError) throw new Error(uploadError.message);

    const citation = shortCitation(asAuthors(paper.authors), yearOf(paper.published_on));
    try {
      const result = await attach(
        supabase,
        id,
        path,
        pdfDownloadName(null, citation, paper.title),
        bytes.byteLength,
        "open_access",
        extracted,
      );
      refresh();
      return { ok: true, source: lookup.pdf.source, host: lookup.pdf.host, ...result };
    } catch (err) {
      await supabase.storage.from(PDFS_BUCKET).remove([path]);
      throw err;
    }
  } catch (err) {
    if (err instanceof PdfValidationError) return { ok: false, error: err.message, url: landing };
    const failed = failure(err, "Couldn't fetch the open-access PDF. Try again, or download it and upload it here.");
    return { ...failed, url: landing };
  }
}

// ---------------------------------------------------------------------------
// Remove, URLs, search
// ---------------------------------------------------------------------------

/** Detach and delete the paper's PDF. Highlights stay (they are quotes with page numbers). */
export async function removePdf(paperId: string): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const id = uuid.parse(paperId);
    const supabase = await createClient();
    const { data: oldPath, error } = await supabase.rpc("detach_pdf", { p_paper_id: id });
    if (error?.code === "P0002") return { ok: false, error: "Paper not found." };
    if (error) throw new Error(error.message);
    await removePaperFiles(supabase, `${user.id}/${id}`, null, oldPath);
    refresh();
    return { ok: true };
  } catch (err) {
    return failure(err, "Couldn't remove the PDF. Try again.");
  }
}

/** Fresh signed URLs for the paper's PDF (view and download), e.g. for the entry-page preview. */
export async function getPdfUrls(paperId: string): Promise<ActionResult<{ url: string; downloadUrl: string }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const id = uuid.parse(paperId);
    const supabase = await createClient();
    const { data: paper } = await supabase
      .from("papers")
      .select("title, authors, published_on, pdf_path, pdf_filename")
      .eq("id", id)
      .maybeSingle();
    if (!paper?.pdf_path) return { ok: false, error: "This paper has no PDF." };
    const citation = shortCitation(asAuthors(paper.authors), yearOf(paper.published_on));
    const [url, downloadUrl] = await Promise.all([
      signPdf(supabase, paper.pdf_path),
      signPdf(supabase, paper.pdf_path, pdfDownloadName(paper.pdf_filename, citation, paper.title)),
    ]);
    return { ok: true, url, downloadUrl };
  } catch (err) {
    return failure(err, "Couldn't open the PDF. Try again.");
  }
}

export type TextSearchHit = { page: number; count: number; snippets: TextSnippet[] };

/** Search the paper's extracted PDF text (case-insensitive, literal). */
export async function searchPaperText(
  paperId: string,
  query: string,
): Promise<ActionResult<{ hits: TextSearchHit[]; total: number }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  try {
    const id = uuid.parse(paperId);
    const q = z.string().trim().min(2, "Type at least 2 characters.").max(200).parse(query);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("search_paper_text", { p_paper_id: id, p_query: q });
    if (error) throw new Error(error.message);
    const hits = (data ?? []).map((row) => {
      const found = snippets(row.text, q, 3);
      return { page: row.page, count: found.count, snippets: found.items };
    });
    return { ok: true, hits, total: hits.reduce((n, h) => n + h.count, 0) };
  } catch (err) {
    return failure(err, "Couldn't search the PDF text. Try again.");
  }
}
