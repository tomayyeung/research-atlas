import { createServerClient } from "@supabase/ssr";
import { isAuthApiError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/db/database.types";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";

/** Routes reachable without signing in. Share links (/s/...) arrive in M5. */
const PUBLIC_PATHS = ["/login", "/signup", "/s/"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((p) => (p.endsWith("/") ? pathname.startsWith(p) : pathname === p));
}

/**
 * Refreshes the Supabase session cookie on every request and sends signed-out visitors to the
 * login page. This is an optimistic check only; data access is protected by RLS and by
 * requireUser() in pages and Server Actions.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(supabaseUrl, supabasePublishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  // Do not run code between createServerClient and getClaims(): it refreshes the session.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const { pathname, search } = request.nextUrl;

  if (!signedIn && !isPublic(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  if (signedIn && (pathname === "/login" || pathname === "/signup")) {
    // A token's signature outlives its account or session (user deleted, session revoked), so
    // getClaims() alone can't be trusted here: pages call getUser(), which would send the visitor
    // back to /login and loop. Confirm with Supabase Auth before leaving the login page.
    const { data: verified, error } = await supabase.auth.getUser();
    if (verified.user && !error) {
      const url = request.nextUrl.clone();
      url.pathname = "/library";
      url.search = "";
      return NextResponse.redirect(url);
    }
    // Auth rejected the session: clear its cookies and show the form. (On a network error,
    // leave the cookies alone and just show the form.)
    if (isAuthApiError(error)) await supabase.auth.signOut({ scope: "local" });
    return response;
  }

  return response;
}
