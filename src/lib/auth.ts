import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type CurrentUser = {
  id: string;
  email: string;
  displayName: string;
};

/**
 * The signed-in user, or null. Verified against Supabase Auth (getUser), not just decoded from
 * the cookie. Deduplicated per request.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", data.user.id).maybeSingle();

  return {
    id: data.user.id,
    email: data.user.email ?? "",
    displayName: profile?.display_name || data.user.email?.split("@")[0] || "",
  };
});

/** For pages: the signed-in user, or a redirect to /login. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
