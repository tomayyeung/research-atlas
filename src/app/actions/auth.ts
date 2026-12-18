"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export type AuthFormState = { error: string | null; email: string; name?: string };

/** Only allow redirects back into this app (no protocol-relative or absolute URLs). */
function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/library";
}

const emailSchema = z.email("Enter a valid email address.").max(320);

export async function signIn(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!emailSchema.safeParse(email).success) return { error: "Enter a valid email address.", email };
  if (!password) return { error: "Enter your password.", email };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    return {
      error: error.code === "invalid_credentials" ? "That email and password don't match an account." : error.message,
      email,
    };
  }
  redirect(safeNext(formData.get("next")));
}

export async function signUp(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (!name) return { error: "Enter your name.", email, name };
  if (name.length > 200) return { error: "That name is too long.", email, name };
  if (!emailSchema.safeParse(email).success) return { error: "Enter a valid email address.", email, name };
  if (password.length < 8) return { error: "Use at least 8 characters for your password.", email, name };
  if (password !== confirm) return { error: "The passwords don't match. Enter the same password twice.", email, name };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { display_name: name } },
  });
  if (error) {
    return {
      error:
        error.code === "user_already_exists"
          ? "An account with this email already exists. Sign in instead."
          : error.message,
      email,
      name,
    };
  }
  if (!data.session) {
    // Email confirmation is enabled on this Supabase project.
    return { error: "Check your inbox to confirm your email, then sign in.", email, name };
  }
  redirect("/library");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
