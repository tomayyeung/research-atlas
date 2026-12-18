import "server-only";

import type { ServerSupabase } from "@/lib/supabase/server";

export const FIGURES_BUCKET = "figures";

/** Signed URLs live for an hour; pages re-sign on every render. */
const SIGNED_URL_TTL_SECONDS = 60 * 60;

/** Batch-sign figure image paths. Missing or failed paths are simply absent from the result. */
export async function signFigurePaths(supabase: ServerSupabase, paths: (string | null | undefined)[]) {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const urls = new Map<string, string>();
  if (unique.length === 0) return urls;

  const { data, error } = await supabase.storage.from(FIGURES_BUCKET).createSignedUrls(unique, SIGNED_URL_TTL_SECONDS);
  if (error || !data) return urls;

  for (const item of data) {
    if (item.path && item.signedUrl && !item.error) urls.set(item.path, item.signedUrl);
  }
  return urls;
}
