"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getFigureUsage } from "@/app/actions/figures";
import type { FigureUse } from "@/lib/figures/usage";

export type FigureUsageState =
  { status: "loading" } | { status: "ready"; uses: FigureUse[] } | { status: "error"; error: string };

type Entry = { uses: FigureUse[] } | { error: string };

/**
 * "Used in notes" for the selected figure: fetched when the selection changes and cached per
 * figure. `reload` fetches again (after the figure's finding link changes), keeping the old list on
 * screen until the new one arrives.
 */
export function useFigureUsage(figureId: string | null) {
  const [cache, setCache] = useState<Record<string, Entry>>({});
  const inFlight = useRef(new Set<string>());
  // Reloads asked for while a fetch is running: fetch again once it's done (it may predate the change).
  const again = useRef(new Set<string>());

  const load = useCallback((id: string) => {
    const run = () => {
      inFlight.current.add(id);
      getFigureUsage(id)
        .then((result) =>
          setCache((c) => ({ ...c, [id]: result.ok ? { uses: result.uses } : { error: result.error } })),
        )
        .catch(() => setCache((c) => ({ ...c, [id]: { error: "Couldn't load where this figure is used." } })))
        .finally(() => {
          inFlight.current.delete(id);
          if (again.current.delete(id)) run();
        });
    };
    if (inFlight.current.has(id)) again.current.add(id);
    else run();
  }, []);

  const cached = figureId ? cache[figureId] : undefined;
  useEffect(() => {
    if (figureId && !cached) load(figureId);
  }, [figureId, cached, load]);

  const state: FigureUsageState = !cached
    ? { status: "loading" }
    : "uses" in cached
      ? { status: "ready", uses: cached.uses }
      : { status: "error", error: cached.error };

  return { usage: state, reload: load };
}
