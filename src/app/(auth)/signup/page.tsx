import type { Metadata } from "next";
import { SignupForm } from "@/components/shell/AuthForms";

export const metadata: Metadata = { title: "Create account" };

export default function SignupPage() {
  return (
    <>
      <div className="border-b border-line px-5 py-3">
        <h1 className="text-heading">Create your account</h1>
        <p className="text-caption text-fg-3">Keep your papers, notes and figures in one library.</p>
      </div>
      <div className="p-5">
        <SignupForm />
      </div>
    </>
  );
}
