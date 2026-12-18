"use client";

import { Toast as RToast } from "radix-ui";
import Link from "next/link";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons/Icon";

type ToastInput = {
  title: string;
  description?: string;
  tone?: "success" | "error";
  action?: { label: string; href: string };
};

type ToastItem = ToastInput & { id: number };

const ToastContext = createContext<((toast: ToastInput) => void) | null>(null);

/** Dark toasts, bottom-right (design: "Link copied" toast, node 69:1572). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const push = useCallback((toast: ToastInput) => {
    setToasts((list) => [...list.slice(-2), { ...toast, id: Date.now() + Math.random() }]);
  }, []);

  const remove = (id: number) => setToasts((list) => list.filter((t) => t.id !== id));

  return (
    <ToastContext.Provider value={push}>
      <RToast.Provider swipeDirection="right" duration={5000}>
        {children}
        {toasts.map((t) => (
          <RToast.Root
            key={t.id}
            type={t.tone === "error" ? "foreground" : "background"}
            onOpenChange={(open) => !open && remove(t.id)}
            className="flex w-[416px] max-w-[calc(100vw-32px)] items-center gap-2.5 bg-chrome px-3 py-[9px] shadow-popover"
          >
            <Icon
              name={t.tone === "error" ? "x" : "check"}
              size={14}
              className={t.tone === "error" ? "text-[#ff9b8f]" : "text-chrome-fg"}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-px">
              <RToast.Title className="text-label text-chrome-fg">{t.title}</RToast.Title>
              {t.description && (
                <RToast.Description className="text-caption text-chrome-muted">{t.description}</RToast.Description>
              )}
            </div>
            {t.action && (
              <RToast.Action altText={t.action.label} asChild>
                <Link href={t.action.href} className="text-body-sm whitespace-nowrap text-chrome-fg hover:underline">
                  {t.action.label}
                </Link>
              </RToast.Action>
            )}
            <RToast.Close aria-label="Dismiss" className="text-chrome-muted hover:text-chrome-fg">
              <Icon name="x" size={12} />
            </RToast.Close>
          </RToast.Root>
        ))}
        <RToast.Viewport className="fixed right-4 bottom-4 z-[60] flex flex-col gap-2 outline-none" />
      </RToast.Provider>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const push = useContext(ToastContext);
  if (!push) throw new Error("useToast must be used inside <ToastProvider>");
  return useMemo(
    () => ({
      success: (title: string, description?: string, action?: ToastInput["action"]) =>
        push({ title, description, action, tone: "success" }),
      error: (title: string, description?: string) => push({ title, description, tone: "error" }),
    }),
    [push],
  );
}
