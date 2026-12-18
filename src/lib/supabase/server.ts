import "server-only";

import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import type { Database } from "@/lib/db/database.types";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";

/**
 * Supabase client bound to the current request's auth cookies. Every query runs as the signed-in
 * user, so Row Level Security applies. Create one per request; never share across requests.
 */
export async function createClient() {
  // Supabase Auth reads the clock (token expiry). With Cache Components, io() marks everything
  // after this point as request-time work so it is never captured in a prerendered shell.
  await io();
  const cookieStore = await cookies();

  return createServerClient<Database>(supabaseUrl, supabasePublishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component, where cookies are read-only. The proxy refreshes the
          // session cookie on every request, so this is safe to ignore.
        }
      },
    },
  });
}

export type ServerSupabase = Awaited<ReturnType<typeof createClient>>;
