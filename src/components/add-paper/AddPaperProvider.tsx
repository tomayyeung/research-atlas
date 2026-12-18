"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { AddPaperDialog } from "./AddPaperDialog";

const AddPaperContext = createContext<(() => void) | null>(null);

/** One Add-paper dialog for the whole app, opened from the header or the Library. */
export function AddPaperProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // Remount the dialog each time it opens so it always starts empty.
  const [session, setSession] = useState(0);

  return (
    <AddPaperContext.Provider
      value={() => {
        setSession((s) => s + 1);
        setOpen(true);
      }}
    >
      {children}
      <AddPaperDialog key={session} open={open} onOpenChange={setOpen} />
    </AddPaperContext.Provider>
  );
}

export function useAddPaper() {
  const open = useContext(AddPaperContext);
  if (!open) throw new Error("useAddPaper must be used inside <AddPaperProvider>");
  return open;
}

export function AddPaperButton({ className }: { className?: string }) {
  const open = useAddPaper();
  return (
    <Button variant="primary" icon="plus" onClick={open} className={className}>
      Add paper
    </Button>
  );
}
