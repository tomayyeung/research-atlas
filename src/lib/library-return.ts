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
