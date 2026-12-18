import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/shell/AuthForms";
import { Skeleton } from "@/components/ui/bits";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <>
      <div className="border-b border-line px-5 py-3">
        <h1 className="text-heading">Sign in</h1>
        <p className="text-caption text-fg-3">Your research notes, in one place.</p>
      </div>
      <div className="p-5">
        <Suspense fallback={<Skeleton className="h-[188px]" />}>
          <LoginForm />
        </Suspense>
      </div>
    </>
  );
}
