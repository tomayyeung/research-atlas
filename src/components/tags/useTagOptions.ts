"use client";

import { useCallback, useEffect, useState } from "react";
import { getTagOptions } from "@/app/actions/tags";
import type { TagOptions } from "@/lib/data/tags";

/** The user's tag types and tags, loaded when the tag editor opens. */
export function useTagOptions() {
  const [options, setOptions] = useState<TagOptions | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback((result: Awaited<ReturnType<typeof getTagOptions>>) => {
    if (result.ok) {
      setOptions(result.options);
      setError(null);
    } else {
      setError(result.error);
    }
  }, []);

  // A Server Action call can also throw (offline, server restarting, new deploy).
  const offline = useCallback(() => setError("Couldn't load your tags. Check your connection and try again."), []);

  useEffect(() => {
    let cancelled = false;
    getTagOptions().then(
      (result) => !cancelled && apply(result),
      () => !cancelled && offline(),
    );
    return () => {
      cancelled = true;
    };
  }, [apply, offline]);

  const reload = useCallback(() => getTagOptions().then(apply, offline), [apply, offline]);

  return { options, error, setOptions, reload };
}
