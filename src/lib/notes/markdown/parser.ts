/**
 * Markdown → mdast with the notes dialect: CommonMark + GFM tables, strikethrough (`~~` only),
 * task lists and footnotes, generic directives, `==highlight==` and `++underline++`.
 *
 * Deliberately left out: raw HTML (kept as literal text, so nothing is silently lost) and GFM
 * autolink literals (a bare URL in the text stays text, so plain text round-trips unescaped).
 */
import type { Root } from "mdast";
import { directiveFromMarkdown } from "mdast-util-directive";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFootnoteFromMarkdown } from "mdast-util-gfm-footnote";
import { gfmStrikethroughFromMarkdown } from "mdast-util-gfm-strikethrough";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTaskListItemFromMarkdown } from "mdast-util-gfm-task-list-item";
import { directive } from "micromark-extension-directive";
import { gfmFootnote } from "micromark-extension-gfm-footnote";
import { gfmStrikethrough } from "micromark-extension-gfm-strikethrough";
import { gfmTable } from "micromark-extension-gfm-table";
import { gfmTaskListItem } from "micromark-extension-gfm-task-list-item";
import { highlightFromMarkdown, highlightSyntax, underlineFromMarkdown, underlineSyntax } from "./syntax/double-marker";

export function parseMarkdownTree(markdown: string): Root {
  return fromMarkdown(markdown, {
    extensions: [
      directive(),
      gfmTable(),
      gfmStrikethrough({ singleTilde: false }),
      gfmTaskListItem(),
      gfmFootnote(),
      highlightSyntax(),
      underlineSyntax(),
      { disable: { null: ["htmlFlow", "htmlText"] } },
    ],
    mdastExtensions: [
      directiveFromMarkdown(),
      gfmTableFromMarkdown(),
      gfmStrikethroughFromMarkdown(),
      gfmTaskListItemFromMarkdown(),
      gfmFootnoteFromMarkdown(),
      highlightFromMarkdown(),
      underlineFromMarkdown(),
    ],
  });
}
