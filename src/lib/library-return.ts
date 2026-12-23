/**
 * Remembers the Library's filters (its URL query) for this browser tab, so "Back to library" on an
 * entry page returns to the same filtered view and selected paper. sessionStorage is per tab and
 * may be unavailable (private modes), so every access is guarded.
 */

const KEY = "research-atlas:library-search";

export function rememberLibrarySearch(search: string) {
  try {
    window.sessionStorage.setItem(KEY, search);
  } catch {
    // Storage unavailable: Back to library falls back to the unfiltered Library.
  }
}

export function readLibrarySearch(): string {
  try {
    const value = window.sessionStorage.getItem(KEY) ?? "";
    return value.startsWith("?") && value.length <= 4000 ? value : "";
  } catch {
    return "";
  }
}

/**
 * The Library to return to after deleting a paper: the remembered filters, without the deleted
 * paper as the selection (which is also dropped from what is remembered).
 */
export function libraryHrefWithout(paperId: string): string {
  const params = new URLSearchParams(readLibrarySearch());
  if (params.get("paper") === paperId) {
    params.delete("paper");
    rememberLibrarySearch(params.size ? `?${params}` : "");
  }
  return params.size ? `/library?${params}` : "/library";
}
