"use client";

import { useSyncExternalStore } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { readLibrarySearch } from "@/lib/library-return";

// sessionStorage doesn't notify the tab that wrote it, and only the Library writes it, so there is
// nothing to subscribe to: the value is read when this button renders.
const subscribe = () => () => {};

/** Back to the Library, with the filters and selection it had when you left it. */
export function BackToLibrary() {
  const search = useSyncExternalStore(subscribe, readLibrarySearch, () => "");
  return (
    <ButtonLink href={`/library${search}`} icon="arrow-left" className="py-[3px]!">
      Back to library
    </ButtonLink>
  );
}
