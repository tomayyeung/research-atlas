import { kitMark } from "./starterKit";

const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const ALLOWED_SCHEMES = new Set(["http", "https", "mailto"]);

/**
 * Links may point at http(s) and mailto URLs, or be relative / in-page (#anchor). Everything else
 * (javascript:, data:, protocol-relative //host …) is refused, here and by the save validator.
 */
export function isAllowedHref(href: string | null | undefined): boolean {
  if (!href) return false;
  const value = href.trim();
  if (!value || /[\s\p{Cc}]/u.test(value) || value.startsWith("//")) return false;
  const scheme = SCHEME.exec(value)?.[1];
  return scheme === undefined || ALLOWED_SCHEMES.has(scheme.toLowerCase());
}

/**
 * StarterKit's link, with `href` as its only attribute so documents match `schema.ts` exactly
 * (target/rel are rendering concerns, applied from options, not stored per link).
 */
export const NotesLink = kitMark("link")
  .extend({
    addAttributes() {
      return {
        href: { default: null, parseHTML: (element: HTMLElement) => element.getAttribute("href") },
      };
    },
  })
  .configure({
    openOnClick: false,
    autolink: true,
    linkOnPaste: true,
    defaultProtocol: "https",
    isAllowedUri: (url: string) => isAllowedHref(url),
  });
