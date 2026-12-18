"use client";

import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { docToMarkdown, markdownToDoc } from "@/lib/notes/markdown";
import { normalizeDoc } from "@/lib/notes/normalize";
import type { NotesDoc } from "@/lib/notes/schema";

export type MarkdownViewHandle = {
  /**
   * Parse any edit still waiting for the debounce and return the latest complete document. A parse
   * that ends inside an unclosed ``` / ::: block isn't committed (see `incomplete()`).
   */
  flush(): NotesDoc;
  /** The latest complete parsed document (without parsing pending edits). */
  current(): NotesDoc;
  /** Why the text as typed can't be used yet (an unclosed block), after the last parse; else null. */
  incomplete(): string | null;
  /** Whether the text holds input the document doesn't have yet (waiting for the debounce, or incomplete). */
  hasPending(): boolean;
};

const MIN_PARSE_DELAY_MS = 400;
const MAX_PARSE_DELAY_MS = 1500;
const MAX_WARNINGS_SHOWN = 6;

/** Parse delay grows with the text: 400 ms for short notes, up to 1.5 s from about 5,000 words. */
export function parseDelay(text: string): number {
  return Math.min(MAX_PARSE_DELAY_MS, MIN_PARSE_DELAY_MS + Math.round(text.length / 32));
}

/**
 * Markdown view of the notes: a monospace text area with `docToMarkdown(doc)`. Edits are parsed
 * (debounced, longer for long notes) and every change of the parsed document is reported for
 * autosave. Identity (section and footnote ids, auto sections) comes from the last complete parse
 * and, for anything it doesn't match, from the document the view opened with — so an in-between
 * state can't take it away. A parse that ends inside an unclosed ``` / ::: block is an edit in
 * progress: it isn't reported, saved or used for identity, and the warnings bar says what to close.
 */
export function MarkdownView({
  ref,
  initialDoc,
  readOnly = false,
  onDocChange,
}: {
  ref: Ref<MarkdownViewHandle>;
  initialDoc: NotesDoc;
  /** Locked while the editor is saving to leave. */
  readOnly?: boolean;
  onDocChange: (doc: NotesDoc, before: NotesDoc) => void;
}) {
  const [initial] = useState(() => {
    const doc = normalizeDoc(initialDoc);
    return { doc, json: JSON.stringify(doc), text: docToMarkdown(doc) };
  });
  const [text, setText] = useState(initial.text);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [incomplete, setIncomplete] = useState<string | null>(null);
  /** The last complete parse that was reported. */
  const latest = useRef<{ doc: NotesDoc; json: string } | null>(null);
  const pending = useRef<string | null>(null);
  /** Text of the last parse (an unchanged text isn't parsed again). */
  const parsedText = useRef(initial.text);
  const incompleteRef = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDocChangeRef = useRef(onDocChange);
  useEffect(() => {
    onDocChangeRef.current = onDocChange;
  });
  const warningsId = useId();

  const parse = (markdown: string) => {
    if (markdown === parsedText.current) return;
    parsedText.current = markdown;
    const before = latest.current ?? initial;
    const result = markdownToDoc(markdown, { previous: before.doc, fallback: initial.doc });
    setWarnings(result.warnings);
    incompleteRef.current = result.incomplete ?? null;
    setIncomplete(incompleteRef.current);
    if (result.incomplete) return;
    const json = JSON.stringify(result.doc);
    if (json === before.json) return;
    latest.current = { doc: result.doc, json };
    onDocChangeRef.current(result.doc, before.doc);
  };

  const flush = (): NotesDoc => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (pending.current !== null) {
      const markdown = pending.current;
      pending.current = null;
      parse(markdown);
    }
    return (latest.current ?? initial).doc;
  };
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });

  useImperativeHandle(ref, () => ({
    flush,
    current: () => (latest.current ?? initial).doc,
    incomplete: () => incompleteRef.current,
    hasPending: () => pending.current !== null || incompleteRef.current !== null,
  }));

  // Going away (switching view, leaving the editor): parse what was typed in the last moments.
  // A layout cleanup runs before the editor's autosave cleanup, which then saves it.
  useLayoutEffect(
    () => () => {
      flushRef.current();
    },
    [],
  );

  return (
    <div className="mx-auto my-6 flex w-[calc(100%-48px)] max-w-[720px] flex-col border border-line bg-surface">
      <div className="flex items-baseline gap-2 border-b border-line px-10 py-2.5">
        <h2 className="text-title">Markdown view</h2>
        <p className="min-w-0 flex-1 text-caption text-fg-3">
          Edits apply to your notes as you type. Page chips, footnotes, findings and figures use{" "}
          <code className="font-mono">:name[…]{"{…}"}</code> directives, so nothing is lost either way.
        </p>
      </div>
      {(incomplete || warnings.length > 0) && (
        <div id={warningsId} role="status" className="border-b border-line bg-hl px-10 py-2 text-caption text-fg-2">
          {incomplete && (
            <p className="font-medium text-fg">
              Not applied yet: {incomplete} Your notes keep the last complete version until then.
            </p>
          )}
          {warnings.length > 0 && (
            <>
              <p className="font-medium text-fg">Some of the Markdown couldn’t be used exactly as written:</p>
              <ul className="mt-0.5 list-disc pl-4">
                {warnings.slice(0, MAX_WARNINGS_SHOWN).map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
                {warnings.length > MAX_WARNINGS_SHOWN && <li>and {warnings.length - MAX_WARNINGS_SHOWN} more</li>}
              </ul>
            </>
          )}
        </div>
      )}
      <textarea
        autoFocus
        aria-label="Notes as Markdown"
        aria-describedby={incomplete || warnings.length > 0 ? warningsId : undefined}
        readOnly={readOnly}
        value={text}
        onChange={(event) => {
          const value = event.target.value;
          setText(value);
          pending.current = value;
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => flushRef.current(), parseDelay(value));
        }}
        className="[field-sizing:content] min-h-[60vh] w-full resize-none bg-transparent px-10 pt-6 pb-[60px] font-mono text-[13px] leading-5 text-fg outline-none"
      />
    </div>
  );
}
