"use client";

import { useOptimistic, useTransition } from "react";
import { setPaperFlag, setPaperStatus, replaceCover } from "@/app/actions/papers";
import { useToast } from "@/components/ui/toast";
import type { Flag, PaperStatus } from "@/lib/domain";

type FlagState = { starred: boolean; recommended: boolean; myResearch: boolean };

const flagKey: Record<Flag, keyof FlagState> = {
  starred: "starred",
  recommended: "recommended",
  my_research: "myResearch",
};

/**
 * Optimistic flag toggles for one paper. The UI flips immediately; the server action persists it
 * and refreshes the route, which replaces the optimistic value with the real one.
 */
export function useFlags(paperId: string, flags: FlagState) {
  const toast = useToast();
  const [, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useOptimistic(flags, (state, update: Partial<FlagState>) => ({
    ...state,
    ...update,
  }));

  function toggle(flag: Flag) {
    const key = flagKey[flag];
    const next = !optimistic[key];
    startTransition(async () => {
      setOptimistic({ [key]: next });
      const result = await setPaperFlag(paperId, flag, next);
      if (!result.ok) toast.error("Couldn't update the flag", result.error);
    });
  }

  return { flags: optimistic, toggle };
}

/** Optimistic flag overrides for many papers at once (Library grid). */
export function useLibraryFlags() {
  const toast = useToast();
  const [, startTransition] = useTransition();
  const [overrides, setOverride] = useOptimistic(
    {} as Record<string, Partial<FlagState>>,
    (state, update: { id: string; patch: Partial<FlagState> }) => ({
      ...state,
      [update.id]: { ...state[update.id], ...update.patch },
    }),
  );

  function toggle(paperId: string, flag: Flag, current: boolean) {
    const key = flagKey[flag];
    startTransition(async () => {
      setOverride({ id: paperId, patch: { [key]: !current } });
      const result = await setPaperFlag(paperId, flag, !current);
      if (!result.ok) toast.error("Couldn't update the flag", result.error);
    });
  }

  return { overrides, toggle };
}

export function useStatus(paperId: string, status: PaperStatus) {
  const toast = useToast();
  const [, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useOptimistic(status);

  function change(next: PaperStatus) {
    if (next === optimistic) return;
    startTransition(async () => {
      setOptimistic(next);
      const result = await setPaperStatus(paperId, next);
      if (!result.ok) toast.error("Couldn't change the status", result.error);
    });
  }

  return { status: optimistic, change };
}

export function useCoverUpload(paperId: string) {
  const toast = useToast();
  const [pending, startTransition] = useTransition();

  function upload(file: File | undefined) {
    if (!file) return;
    const data = new FormData();
    data.set("paperId", paperId);
    data.set("cover", file);
    startTransition(async () => {
      const result = await replaceCover(data);
      if (result.ok) toast.success("Cover image updated");
      else toast.error("Couldn't update the cover", result.error);
    });
  }

  return { upload, pending };
}
