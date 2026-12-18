import type { NextRequest } from "next/server";
import { contentDisposition, exportFilename } from "@/lib/export/filename";
import { loadExportInput } from "@/lib/export/load";
import { getExporter } from "@/lib/export/registry";
import { parseTimeZone } from "@/lib/export/timezone";
import type { PageSize } from "@/lib/export/types";
import { createClient } from "@/lib/supabase/server";

/**
 * Download a paper's notes: /papers/[id]/export/md or /pdf (PDF on A4, or `?size=letter`;
 * `?tz=Area/City` dates the PDF in the viewer's time zone).
 * Runs as the signed-in user, so RLS decides what's readable: another user's paper is a 404.
 */

function plain(message: string, status: number) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function GET(request: NextRequest, ctx: RouteContext<"/papers/[id]/export/[format]">) {
  const { id, format } = await ctx.params;
  const exporter = getExporter(format);
  if (!exporter) return plain("Unknown export format.", 404);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return plain("Sign in to export your notes.", 401);

  const params = request.nextUrl.searchParams;
  const pageSize: PageSize = params.get("size")?.toLowerCase() === "letter" ? "LETTER" : "A4";
  // The viewer's time zone (the export menu adds it), for "Exported <date>"; ignored if invalid.
  const timeZone = parseTimeZone(params.get("tz"));

  let body: Uint8Array<ArrayBuffer> | string;
  let filename: string;
  try {
    const input = await loadExportInput(supabase, id, {
      images: exporter.needsImages,
      options: { pageSize, timeZone },
    });
    if (!input) return plain("Paper not found.", 404);
    const refusal = exporter.refuse?.(input);
    if (refusal) return plain(refusal, 413);
    body = await exporter.render(input);
    filename = exportFilename(input.paper, exporter.extension);
  } catch (err) {
    console.error(`Export (${exporter.format}) failed for paper ${id}`, err);
    return plain("The export couldn't be created. Try again in a moment.", 500);
  }

  return new Response(body, {
    headers: {
      "Content-Type": exporter.contentType,
      "Content-Disposition": contentDisposition(filename),
      // Notes are private: never stored by the browser or any shared cache.
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
