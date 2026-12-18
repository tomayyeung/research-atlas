"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import clsx from "clsx";
import { useActionState, useState } from "react";
import { signIn, signUp, type AuthFormState } from "@/app/actions/auth";
import { Button } from "@/components/ui/Button";

const input =
  "h-7 w-full border border-line-strong bg-surface px-2 text-body-sm text-fg placeholder:text-fg-3 focus:border-neutral-strong focus:outline-none";

/** Label + input; the hint sits outside the label so it isn't part of the field's name. */
function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="flex flex-col gap-1">
        <span className="text-label text-fg-2">{label}</span>
        {children}
      </label>
      {hint}
    </div>
  );
}

function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="border border-error/40 bg-[#fdf0ef] px-2.5 py-2 text-body-sm text-error">
      {message}
    </p>
  );
}

/** Reads ?next= so the user returns to where they were sent from. Render inside <Suspense>. */
export function LoginForm() {
  const next = useSearchParams().get("next");
  const [state, action, pending] = useActionState<AuthFormState, FormData>(signIn, { error: null, email: "" });
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="next" value={next ?? ""} />
      <ErrorBox message={state.error} />
      <Field label="Email">
        <input name="email" type="email" autoComplete="email" required defaultValue={state.email} className={input} />
      </Field>
      <Field label="Password">
        <input name="password" type="password" autoComplete="current-password" required className={input} />
      </Field>
      <Button type="submit" variant="primary" disabled={pending} className="mt-1 w-full">
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      <p className="text-body-sm text-fg-2">
        New here?{" "}
        <Link href="/signup" className="text-link hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}

export function SignupForm() {
  const [state, action, pending] = useActionState<AuthFormState, FormData>(signUp, {
    error: null,
    email: "",
    name: "",
  });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [confirmTouched, setConfirmTouched] = useState(false);
  const [mismatch, setMismatch] = useState<string | null>(null);

  // Flag a mismatch once the second box has been left (or the form submitted), not on every key.
  const showMismatch = confirm !== "" && confirm !== password && (confirmTouched || mismatch !== null);

  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (password !== confirm) {
          e.preventDefault();
          setMismatch("The passwords don't match. Enter the same password twice.");
        }
      }}
      className="flex flex-col gap-3"
    >
      <ErrorBox message={(password !== confirm && mismatch) || state.error} />
      <Field label="Name">
        <input name="name" autoComplete="name" required defaultValue={state.name} className={input} />
      </Field>
      <Field label="Email">
        <input name="email" type="email" autoComplete="email" required defaultValue={state.email} className={input} />
      </Field>
      <Field
        label="Password"
        hint={
          <span id="password-hint" className="text-caption text-fg-3">
            At least 8 characters.
          </span>
        }
      >
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-describedby="password-hint"
          className={input}
        />
      </Field>
      <Field
        label="Confirm password"
        hint={
          <span id="confirm-password-hint" className={clsx("text-caption", showMismatch ? "text-error" : "text-fg-3")}>
            {showMismatch ? "Doesn't match the password above." : "Type the same password again."}
          </span>
        }
      >
        <input
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          onBlur={() => setConfirmTouched(true)}
          aria-invalid={showMismatch || undefined}
          aria-describedby="confirm-password-hint"
          className={clsx(input, showMismatch && "border-error!")}
        />
      </Field>
      <Button type="submit" variant="primary" disabled={pending} className="mt-1 w-full">
        {pending ? "Creating account…" : "Create account"}
      </Button>
      <p className="text-body-sm text-fg-2">
        Already have an account?{" "}
        <Link href="/login" className="text-link hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
