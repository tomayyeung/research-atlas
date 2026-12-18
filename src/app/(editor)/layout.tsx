import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/toast";

/** Full-screen editing (the notes editor): no global header, the dark editor bar takes its place. */
export default function EditorLayout({ children }: { children: ReactNode }) {
  return <ToastProvider>{children}</ToastProvider>;
}
