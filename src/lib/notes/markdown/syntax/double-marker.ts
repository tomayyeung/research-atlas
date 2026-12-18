/**
 * `==highlight==` and `++underline++`: inline spans delimited by exactly two marker characters.
 *
 * A port of micromark's GFM strikethrough construct (`~~text~~`, single tilde disabled),
 * parameterised by the marker, so the flanking rules are identical to strikethrough and emphasis:
 * a run opens when followed by a non-space (and, if followed by punctuation, preceded by space or
 * punctuation), closes symmetrically, and runs of one or three-plus markers are plain text.
 */
import type { CompileContext, Extension as FromMarkdownExtension, Token as MdastToken } from "mdast-util-from-markdown";
import type { Parent, PhrasingContent } from "mdast";
import { splice } from "micromark-util-chunked";
import { classifyCharacter } from "micromark-util-classify-character";
import { resolveAll } from "micromark-util-resolve-all";
import type { Code, Event, Extension, Resolver, State, Token, TokenizeContext, Tokenizer } from "micromark-util-types";

export interface Highlight extends Parent {
  type: "highlight";
  children: PhrasingContent[];
}

export interface Underline extends Parent {
  type: "underline";
  children: PhrasingContent[];
}

declare module "mdast" {
  interface PhrasingContentMap {
    highlight: Highlight;
    underline: Underline;
  }
  interface RootContentMap {
    highlight: Highlight;
    underline: Underline;
  }
}

declare module "micromark-util-types" {
  interface TokenTypeMap {
    highlight: "highlight";
    highlightSequence: "highlightSequence";
    highlightSequenceTemporary: "highlightSequenceTemporary";
    highlightText: "highlightText";
    underline: "underline";
    underlineSequence: "underlineSequence";
    underlineSequenceTemporary: "underlineSequenceTemporary";
    underlineText: "underlineText";
  }
}

type SpanName = "highlight" | "underline";

const EQUALS = 61;
const PLUS = 43;

function doubleMarkerSyntax(marker: number, name: SpanName): Extension {
  const temporary = `${name}SequenceTemporary` as const;
  const sequence = `${name}Sequence` as const;
  const textType = `${name}Text` as const;

  const resolveAllSpans: Resolver = (events, context) => {
    let index = -1;
    while (++index < events.length) {
      const closer = events[index]!;
      if (closer[0] !== "enter" || closer[1].type !== temporary || !closer[1]._close) continue;
      let open = index;
      while (open--) {
        const opener = events[open]!;
        if (opener[0] !== "exit" || opener[1].type !== temporary || !opener[1]._open) continue;
        // Sequences are always exactly two markers, so any opener matches.
        closer[1].type = sequence;
        opener[1].type = sequence;
        const span: Token = { type: name, start: { ...opener[1].start }, end: { ...closer[1].end } };
        const text: Token = { type: textType, start: { ...opener[1].end }, end: { ...closer[1].start } };
        const nextEvents: Event[] = [
          ["enter", span, context],
          ["enter", opener[1], context],
          ["exit", opener[1], context],
          ["enter", text, context],
        ];
        const insideSpan = context.parser.constructs.insideSpan.null;
        if (insideSpan)
          splice(nextEvents, nextEvents.length, 0, resolveAll(insideSpan, events.slice(open + 1, index), context));
        splice(nextEvents, nextEvents.length, 0, [
          ["exit", text, context],
          ["enter", closer[1], context],
          ["exit", closer[1], context],
          ["exit", span, context],
        ]);
        splice(events, open - 1, index - open + 3, nextEvents);
        index = open + nextEvents.length - 2;
        break;
      }
    }
    for (const event of events) if (event[1].type === temporary) event[1].type = "data";
    return events;
  };

  const tokenize: Tokenizer = function (this: TokenizeContext, effects, ok, nok) {
    const previous = this.previous;
    const events = this.events;
    let size = 0;

    const start: State = (code: Code) => {
      if (previous === marker && events[events.length - 1]![1].type !== "characterEscape") return nok(code);
      effects.enter(temporary);
      return more(code);
    };

    const more: State = (code: Code) => {
      const before = classifyCharacter(previous);
      if (code === marker) {
        if (size > 1) return nok(code);
        effects.consume(code);
        size++;
        return more;
      }
      if (size < 2) return nok(code);
      const token = effects.exit(temporary);
      const after = classifyCharacter(code);
      token._open = !after || (after === 2 && Boolean(before));
      token._close = !before || (before === 2 && Boolean(after));
      return ok(code);
    };

    return start;
  };

  const construct = { name, tokenize, resolveAll: resolveAllSpans };
  return {
    text: { [marker]: construct },
    insideSpan: { null: [construct] },
    attentionMarkers: { null: [marker] },
  };
}

function doubleMarkerFromMarkdown(name: SpanName): FromMarkdownExtension {
  return {
    canContainEols: [name],
    enter: {
      [name](this: CompileContext, token: MdastToken) {
        this.enter({ type: name, children: [] }, token);
      },
    },
    exit: {
      [name](this: CompileContext, token: MdastToken) {
        this.exit(token);
      },
    },
  };
}

export const highlightSyntax = (): Extension => doubleMarkerSyntax(EQUALS, "highlight");
export const underlineSyntax = (): Extension => doubleMarkerSyntax(PLUS, "underline");
export const highlightFromMarkdown = (): FromMarkdownExtension => doubleMarkerFromMarkdown("highlight");
export const underlineFromMarkdown = (): FromMarkdownExtension => doubleMarkerFromMarkdown("underline");
