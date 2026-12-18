/**
 * Directive attributes: `{#id key=value key="quoted value"}`. Values are decoded for character
 * references but not backslash escapes, so anything awkward is written as a reference. Brackets
 * are encoded too: an attribute list inside a label must not unbalance the label's brackets.
 */
import { CHAR_REFERENCE } from "./escape";

const SHORTHAND_ID = /^[\w-]+$/;
const BARE_VALUE = /^[\w.-]+$/;
const ENCODE_IN_VALUE = /["&[\]|\p{Cc}]/gu;

function quote(value: string): string {
  const encoded = value.replace(ENCODE_IN_VALUE, (c, offset: number) => {
    if (c === "&") return CHAR_REFERENCE.test(value.slice(offset)) ? "&amp;" : "&";
    return c === '"' ? "&quot;" : `&#${c.codePointAt(0)};`;
  });
  return `"${encoded}"`;
}

export type AttributeEntry = [name: string, value: string | number | null | undefined];

export function formatAttributes(id: string | null, entries: AttributeEntry[]): string {
  const parts: string[] = [];
  if (id !== null) parts.push(SHORTHAND_ID.test(id) ? `#${id}` : `id=${quote(id)}`);
  for (const [name, raw] of entries) {
    if (raw === null || raw === undefined) continue;
    const value = String(raw);
    parts.push(`${name}=${BARE_VALUE.test(value) ? value : quote(value)}`);
  }
  return parts.length ? `{${parts.join(" ")}}` : "";
}

/**
 * A space-separated list of ids (`figures="a b"`). Ids are UUIDs in practice; should one contain
 * whitespace or `%`, those characters are percent-encoded so the list still splits correctly.
 */
export function formatIdList(ids: string[]): string | null {
  if (!ids.length) return null;
  return ids.map((id) => id.replace(/[%\s]/gu, (c) => encodeURIComponent(c))).join(" ");
}

export function parseIdList(value: string | null | undefined): string[] {
  return (value ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((item) => {
      try {
        return decodeURIComponent(item);
      } catch {
        return item;
      }
    });
}
