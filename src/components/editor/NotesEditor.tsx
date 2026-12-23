"use client";

import "./editor.css";

import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { discardSession, listEditorFigures, uploadEditorFigure } from "@/app/actions/notes";
import { NotesRenderer, type RenderFigure } from "@/components/notes/NotesRenderer";
import { Skeleton } from "@/components/ui/bits";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/toast";
import type { EditorPageData } from "@/lib/data/notes";
import { deriveNotes } from "@/lib/notes/derive";
import { flashElement } from "@/lib/flash";
import {
  clearQueuedFigures,
  clearQueuedQuotes,
  peekQueuedFigures,
  peekQueuedQuotes,
  readCursor,
  saveCursor,
  type PendingQuote,
} from "@/lib/pending-insert";
import { viewerHref } from "@/lib/pdf/links";
import type { NotesDoc } from "@/lib/notes/schema";
import { moveSection } from "@/lib/notes/sections";
import { BlockHandle } from "./chrome/BlockHandle";
import { chromeExtensions } from "./chrome/chromeExtensions";
import { connectChrome } from "./chrome/chromeStorage";
import { ConfirmDialog } from "./chrome/ConfirmDialog";
import { EditorBar, type LeaveAction } from "./chrome/EditorBar";
import { clearDraft } from "./chrome/localDraft";
import { saveTime } from "./chrome/SaveIndicator";
import { describeDoc, docKey, paperSubtitle, toEditorFigure, type DocInfo } from "./chrome/editorModel";
import { FootnoteList } from "./chrome/FootnoteList";
import { FormattingToolbar } from "./chrome/FormattingToolbar";
import { LinkPopover, linkTargetFor, type LinkTarget } from "./chrome/LinkPopover";
import { FOOTNOTES_ANCHOR, OutlinePanel } from "./chrome/OutlinePanel";
import { PaperPanel } from "./chrome/PaperPanel";
import { QuotePrompt } from "./chrome/QuotePicker";
import { insertedFiguresMessage, insertQueuedFigures, placeForFigures, selectBlock } from "./chrome/figureInserts";
import { cursorOf, highlightQuote, insertedMessage, insertHighlightQuote, insertQueuedQuotes } from "./chrome/quotes";
import { SelectionBubble } from "./chrome/SelectionBubble";
import { StatusBar } from "./chrome/StatusBar";
import { TableControls } from "./chrome/TableControls";
import { scrollToId, useScrollSpy } from "./chrome/useScrollSpy";
import {
  EditorDataProvider,
  type EditorData,
  type EditorFigure,
  type EditorHighlight,
  type PdfTarget,
} from "./EditorDataContext";
import { INTEGRITY_META, notesExtensions } from "./extensions";
import { MarkdownView, type MarkdownViewHandle } from "./MarkdownView";
import { flushPendingEdits } from "./chrome/autosaver";
import { useAutosave } from "./useAutosave";

type Mode = "edit" | "preview" | "markdown";

/**
 * The editor's document as plain JSON. ProseMirror's attrs objects have a null prototype, which
 * React would send to a Server Action as an opaque reference instead of data.
 */
function plainDoc(editor: Editor): NotesDoc {
  return JSON.parse(JSON.stringify(editor.getJSON())) as NotesDoc;
}

const INFO_DELAY_MS = 300;
/** How soon after the caret moves it is remembered for quotes inserted from the PDF viewer. */
const CURSOR_DELAY_MS = 400;
/** Signed figure URLs last an hour; re-sign them before they expire. */
const FIGURE_REFRESH_MS = 45 * 60 * 1000;

const sheetClass = "mx-auto my-6 w-[calc(100%-48px)] max-w-[720px] border border-line bg-surface px-10 pt-9 pb-[60px]";

/**
 * The notes editor route. Next keeps a visited page alive (hidden, with its state) and shows it
 * again on return; a link or redirect into the editor must start a new session on the server's
 * current notes instead, so each such visit gets a fresh editor (`bfcacheId` changes on push and
 * replace, not on browser Back / Forward).
 */
export function NotesEditor({ data, focusBlock = null }: { data: EditorPageData; focusBlock?: string | null }) {
  const { bfcacheId } = useRouter();
  return <EditorScreen key={bfcacheId} data={data} focusBlock={focusBlock} />;
}

/**
 * The notes editor screen (design 52:1184): editor bar, formatting toolbar, outline, the document
 * (visual editor, Preview or Markdown view), "From the paper" and the status bar. Owns the Tiptap
 * editor, autosave and the leave flows (Back to entry, Cancel, Done).
 */
function EditorScreen({ data, focusBlock }: { data: EditorPageData; focusBlock: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const paperId = data.paper.id;
  const entryHref = `/papers/${paperId}`;

  const [mode, setMode] = useState<Mode>("edit");
  const [previewDoc, setPreviewDoc] = useState<NotesDoc | null>(null);
  const [markdownDoc, setMarkdownDoc] = useState<NotesDoc | null>(null);
  const [figures, setFigures] = useState<EditorFigure[]>(() => data.figures.map(toEditorFigure));
  const [info, setInfo] = useState<DocInfo>(() => describeDoc(data.notes.doc));
  const [linkTarget, setLinkTarget] = useState<LinkTarget | null>(null);
  const [busy, setBusy] = useState<LeaveAction | null>(null);
  const [dialog, setDialog] = useState<"discard" | "leave" | null>(null);
  /** Leaving the Markdown view while its text ends in an unclosed block: what to do if the user goes on. */
  const [markdownGate, setMarkdownGate] = useState<{ message: string; proceed: () => void } | null>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [sheet, setSheet] = useState<HTMLElement | null>(null);
  const [previewRoot, setPreviewRoot] = useState<HTMLElement | null>(null);

  const editorRef = useRef<Editor | null>(null);
  const markdownRef = useRef<MarkdownViewHandle | null>(null);
  const modeRef = useRef<Mode>("edit");
  const lastDocRef = useRef<NotesDoc>(data.notes.doc);
  /** Canonical JSON of the document the editor opened with (what the server had). */
  const [openingKey] = useState(() => docKey(data.notes.doc));
  const infoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** The document as it is now, in whichever view is active, without side effects. */
  const peekDoc = useCallback((): NotesDoc => {
    if (modeRef.current === "markdown") return markdownRef.current?.current() ?? lastDocRef.current;
    const editor = editorRef.current;
    return editor && !editor.isDestroyed ? plainDoc(editor) : lastDocRef.current;
  }, []);

  /** The document to save: in the Markdown view, pending text is parsed first. */
  const getDoc = useCallback((): NotesDoc => {
    if (modeRef.current === "markdown") {
      // The view's latest complete parse; once the view is gone (navigating away), its last report.
      if (markdownRef.current) lastDocRef.current = markdownRef.current.flush();
      return lastDocRef.current;
    }
    const editor = editorRef.current;
    if (editor && !editor.isDestroyed) lastDocRef.current = plainDoc(editor);
    return lastDocRef.current;
  }, []);

  const {
    saver,
    state: saveState,
    recovered,
    resolveRecovered,
  } = useAutosave({
    paperId,
    revision: data.notes.revision,
    savedAt: data.notes.lastEditedAt,
    getDoc,
    peekDoc,
    keyOf: docKey,
    savedKey: openingKey,
    prepare: () => {
      markdownRef.current?.flush();
    },
    hasPendingInput: () => markdownRef.current?.hasPending() ?? false,
  });

  const refreshInfo = useCallback(() => {
    if (infoTimer.current) clearTimeout(infoTimer.current);
    infoTimer.current = setTimeout(() => setInfo(describeDoc(peekDoc())), INFO_DELAY_MS);
  }, [peekDoc]);

  useEffect(
    () => () => {
      if (infoTimer.current) clearTimeout(infoTimer.current);
    },
    [],
  );

  /** A user edit (in either view): autosave (if the document really changed), update counts. */
  const noteEdit = useCallback(() => {
    saver.change();
    refreshInfo();
  }, [saver, refreshInfo]);

  const [extensions] = useState(() => [...notesExtensions(), ...chromeExtensions()]);
  /**
   * What Tiptap starts from. Tiptap destroys its editor while Next keeps this page hidden and
   * builds a new one when the page is shown again (browser Back / Forward): that one must start
   * from the latest document, not the one the page first loaded with.
   */
  const [startDoc, setStartDoc] = useState(data.notes.doc);

  const editor = useEditor({
    extensions,
    content: startDoc,
    immediatelyRender: false,
    onUpdate: ({ transaction }) => {
      // Only a transaction that itself changed the document is an edit. A click or focus whose
      // appended transaction adds the trailing paragraph isn't, nor are id / label repairs (e.g.
      // when the editor loads): an unsaved template stays unsaved. (The autosaver also ignores
      // changes that leave the saved document as it was.)
      if (!transaction.docChanged || transaction.getMeta(INTEGRITY_META)) return;
      noteEdit();
    },
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  // Hidden by a navigation (the page may be shown again later): keep the latest document for the
  // next Tiptap editor, and don't come back to a finished leave or an open dialog.
  useLayoutEffect(
    () => () => {
      setStartDoc(getDoc());
      setBusy(null);
      setDialog(null);
    },
    [getDoc],
  );

  // --- Paper data for node views and block actions ---------------------------------------------

  const uploadFigure = useCallback(
    async (file: File): Promise<EditorFigure> => {
      const form = new FormData();
      form.set("paperId", paperId);
      form.set("file", file);
      const result = await uploadEditorFigure(form);
      if (!result.ok) throw new Error(result.error);
      const figure = toEditorFigure(result.figure);
      setFigures((list) => [...list.filter((f) => f.id !== figure.id), figure]);
      return figure;
    },
    [paperId],
  );

  const refreshFigures = useCallback(async () => {
    const result = await listEditorFigures(paperId);
    if (result.ok) setFigures(result.figures.map(toEditorFigure));
  }, [paperId]);

  useEffect(() => {
    const timer = setInterval(() => void refreshFigures(), FIGURE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [refreshFigures]);

  /** Opening the PDF viewer from a node view or picker (the leave flow is defined below). */
  const openPdfRef = useRef<(target?: PdfTarget) => void>(() => {});
  const openPdfFromData = useCallback((target?: PdfTarget) => openPdfRef.current(target), []);

  const editorData = useMemo<EditorData>(
    () => ({
      paperId,
      figures,
      highlights: data.highlights,
      pdf: data.paper.pdf,
      openPdf: openPdfFromData,
      uploadFigure,
      refreshFigures,
    }),
    [paperId, figures, data.highlights, data.paper.pdf, openPdfFromData, uploadFigure, refreshFigures],
  );

  useEffect(() => {
    if (editor) connectChrome(editor, { data: editorData });
  }, [editor, editorData]);

  // --- Views -----------------------------------------------------------------------------------

  /** Leaving the Markdown view: parse what's pending and load it into the visual editor. */
  const applyMarkdown = useCallback(() => {
    const view = markdownRef.current;
    const current = editorRef.current;
    if (modeRef.current !== "markdown" || !view || !current) return;
    const doc = view.flush();
    if (docKey(doc) !== docKey(plainDoc(current))) current.commands.setContent(doc, { emitUpdate: false });
  }, []);

  /**
   * Before leaving the Markdown view (or the editor from it): parse what's typed. If it ends in an
   * unclosed block, ask first — fix it, or go on with the last complete version. True = go on now.
   */
  const markdownReady = (proceed: () => void): boolean => {
    const view = markdownRef.current;
    if (modeRef.current !== "markdown" || !view) return true;
    view.flush();
    const message = view.incomplete();
    if (!message) return true;
    setMarkdownGate({ message, proceed });
    return false;
  };

  const switchMode = (next: Mode, confirmed = false) => {
    if (!editor || next === mode) return;
    if (!confirmed && !markdownReady(() => switchMode(next, true))) return;
    applyMarkdown();
    if (next === "preview") setPreviewDoc(plainDoc(editor));
    if (next === "markdown") {
      lastDocRef.current = plainDoc(editor);
      setMarkdownDoc(lastDocRef.current);
    }
    modeRef.current = next;
    setMode(next);
    setInfo(describeDoc(peekDoc()));
    // Keep the reader on the same section in the new view (the Markdown view starts at the top).
    const section = next === "markdown" ? null : currentSection;
    if (section) spy.pin(toDomId(section, next));
    requestAnimationFrame(() => {
      if (scroller) {
        if (section) scrollToId(scroller, scroller, toDomId(section, next), "instant");
        else scroller.scrollTop = 0;
      }
      if (next === "edit") editor.commands.focus(undefined, { scrollIntoView: false });
    });
  };

  const openLink = useCallback(() => {
    const current = editorRef.current;
    if (current && modeRef.current === "edit" && !current.isActive("codeBlock")) setLinkTarget(linkTargetFor(current));
  }, []);

  useEffect(() => {
    if (editor) connectChrome(editor, { openLink });
  }, [editor, openLink]);

  // A block shortcut that can't be used here (e.g. Quote from paper with nothing to quote) says why.
  useEffect(() => {
    if (editor) connectChrome(editor, { notify: (title, description) => toast.error(title, description) });
  }, [editor, toast]);

  // Mod-S saves now, wherever the focus is.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      flushPendingEdits();
      markdownRef.current?.flush();
      void saver.flush();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [saver]);

  // --- The cursor, for quotes inserted from the PDF viewer --------------------------------------

  /** Whether the user has been in the document this session (before that, the caret means nothing). */
  const cursorTouched = useRef(false);
  const cursorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Remember the caret now (the viewer's "Insert into notes" puts quotes there). */
  const rememberCursor = useCallback(() => {
    if (cursorTimer.current) clearTimeout(cursorTimer.current);
    cursorTimer.current = null;
    const current = editorRef.current;
    if (!current || current.isDestroyed || !cursorTouched.current || modeRef.current !== "edit") return;
    saveCursor(paperId, cursorOf(current.state));
  }, [paperId]);

  useEffect(() => {
    if (!editor) return;
    const onFocus = () => {
      cursorTouched.current = true;
    };
    const schedule = () => {
      if (!cursorTouched.current) return;
      if (cursorTimer.current) clearTimeout(cursorTimer.current);
      cursorTimer.current = setTimeout(rememberCursor, CURSOR_DELAY_MS);
    };
    editor.on("focus", onFocus);
    editor.on("selectionUpdate", schedule);
    editor.on("update", schedule);
    return () => {
      editor.off("focus", onFocus);
      editor.off("selectionUpdate", schedule);
      editor.off("update", schedule);
      // Leaving with a move not remembered yet: remember it now.
      if (cursorTimer.current) rememberCursor();
    };
  }, [editor, rememberCursor]);

  // --- Leaving ---------------------------------------------------------------------------------

  const savedInSession = () => saver.getState().revision !== data.notes.revision;
  /** Whether the document differs from the one the editor opened with. */
  const changedInSession = () => docKey(getDoc()) !== openingKey;

  // Replace, not push: browser Back from the entry page (or the PDF viewer) shouldn't return to a
  // finished session.
  const leave = (href = entryHref) => router.replace(href);
  /** Where "Leave without saving" (after a failed save on the way out) goes. */
  const leaveTarget = useRef(entryHref);

  /** This session's local draft is no longer needed (one an earlier session left stays until the user decides). */
  const dropLocalDraft = () => {
    if (!recovered) clearDraft(paperId);
  };

  /** Leave without saving because nothing changed (edits that were undone don't count). */
  const leaveUnchanged = (href = entryHref) => {
    saver.forget();
    dropLocalDraft();
    leave(href);
  };

  const done = async (confirmed = false) => {
    if (!confirmed && !markdownReady(() => void done(true))) return;
    flushPendingEdits();
    if (!savedInSession() && !changedInSession()) return leaveUnchanged();
    setBusy("done");
    const result = await saver.flush("done");
    if (!result.ok) {
      setBusy(null);
      if (!result.conflict) toast.error("Couldn’t save your notes", result.error);
      return;
    }
    leave();
  };

  /**
   * Save and go to `href` (Back to entry, the PDF viewer). The session's end is kept in History
   * (unless it's already there); if the save fails, ask before leaving without it.
   */
  const leaveSaving = async (href: string, action: "back" | "pdf") => {
    flushPendingEdits();
    rememberCursor();
    leaveTarget.current = href;
    if (!savedInSession() && !changedInSession()) return leaveUnchanged(href);
    setBusy(action);
    const result = await saver.flush("leave");
    if (!result.ok) {
      setBusy(null);
      return setDialog("leave");
    }
    leave(href);
  };

  const back = (confirmed = false) => {
    if (busy) return;
    if (!confirmed && !markdownReady(() => back(true))) return;
    void leaveSaving(entryHref, "back");
  };

  /** Open the full-screen PDF viewer (its Back / Done return here, to a new session on the saved notes). */
  const openPdf = (target: PdfTarget = {}, confirmed = false) => {
    if (busy || !data.paper.pdf) return;
    if (!confirmed && !markdownReady(() => openPdf(target, true))) return;
    void leaveSaving(viewerHref(paperId, { ...target, from: "editor" }), "pdf");
  };

  useEffect(() => {
    openPdfRef.current = openPdf;
  });

  const cancel = async () => {
    flushPendingEdits();
    // An unfinished Markdown block is part of what Cancel throws away: no need to ask about it.
    markdownRef.current?.flush();
    const changed = changedInSession();
    if (!savedInSession() && !changed) return leaveUnchanged();
    if (!changed) {
      // Edited, but back to where it started. Notes this session created go again (the paper had
      // none); otherwise keep them as they are, without asking.
      if (!data.notes.exists) return discard();
      setBusy("cancel");
      await saver.flush();
      return leave();
    }
    setDialog("discard");
  };

  const discard = async () => {
    setBusy("cancel");
    flushPendingEdits();
    // What's being thrown away, including edits not autosaved yet: kept in History as "discard".
    const current = getDoc();
    saver.pause();
    await saver.settled();
    const revision = saver.getState().revision;
    const failed = (message: string) => {
      setBusy(null);
      setDialog(null);
      saver.resume();
      toast.error("Couldn’t discard your changes", message);
    };
    // A paper without notes whose session never saved: there's nothing on the server to undo.
    if (!data.notes.exists && revision === 0) {
      saver.forget();
      dropLocalDraft();
      return leave();
    }
    try {
      const result = await discardSession({
        paperId,
        doc: data.notes.doc,
        current,
        expectedRevision: revision,
        notesExisted: data.notes.exists,
      });
      if (!result.ok) return failed(result.error);
    } catch {
      return failed("Couldn’t reach the server. Check your connection and try again.");
    }
    saver.forget();
    dropLocalDraft();
    leave();
  };

  const leaveWithoutSaving = () => {
    saver.forget();
    setBusy("back");
    leave(leaveTarget.current);
  };

  /** Load the unsaved changes an earlier session left on this device, and save them. */
  const restoreDraft = () => {
    if (!recovered || !editor) return;
    resolveRecovered("restore");
    if (mode !== "edit") switchMode("edit", true);
    editor.commands.setContent(recovered.doc, { emitUpdate: false });
    lastDocRef.current = recovered.doc;
    setInfo(describeDoc(recovered.doc));
    const { revision } = saver.getState();
    // Saved elsewhere since the draft was made: overwrite, keeping that version in History.
    if (recovered.baseRevision !== revision) void saver.overwrite(revision);
    else saver.change();
  };

  // Nothing can be typed while leaving (a Done save must hold everything typed before it).
  const locked = busy !== null;
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.setEditable(!locked, false);
  }, [editor, locked]);

  // --- Outline ---------------------------------------------------------------------------------

  // The preview's footnote list is NotesRenderer's #footnotes.
  const toDomId = (id: string, view: Mode = mode) => (id === FOOTNOTES_ANCHOR && view === "preview" ? "footnotes" : id);
  const spyIds = useMemo(() => {
    const ids = info.sections.filter((s) => !s.auto).map((s) => s.id);
    if (info.hasFootnotes) ids.push(mode === "preview" ? "footnotes" : FOOTNOTES_ANCHOR);
    return ids;
  }, [info, mode]);
  const spyRoot = mode === "edit" ? sheet : mode === "preview" ? previewRoot : null;
  const spy = useScrollSpy(scroller, spyRoot, spyIds, info);
  const currentSection = spy.current === "footnotes" ? FOOTNOTES_ANCHOR : spy.current;

  const selectSection = (id: string) => {
    if (!scroller || !spyRoot) return;
    spy.pin(toDomId(id));
    scrollToId(scroller, spyRoot, toDomId(id));
  };

  const moveSectionTo = (sectionId: string, beforeId: string | null) => {
    if (!editor) return;
    const tr = moveSection(editor.state.tr, sectionId, beforeId);
    if (!tr.docChanged) return;
    editor.view.dispatch(tr);
    spy.pin(sectionId);
    requestAnimationFrame(() => {
      if (scroller && sheet) scrollToId(scroller, sheet, sectionId);
    });
  };

  // --- From the paper --------------------------------------------------------------------------

  const insertQuote = (highlight: EditorHighlight) => {
    if (editor) insertHighlightQuote(editor, highlightQuote(highlight));
  };

  /**
   * Quotes the PDF viewer queued with "Insert into notes", and figures the Figures page queued the
   * same way (each then opened this editor). Read once per session, and inserted at the last cursor
   * (figures below any quotes) once the visual editor can take them: not while a recovered draft
   * awaits a decision (restoring it would replace them), in Preview / Markdown view, or while
   * leaving. They stay queued on this device until inserted, so leaving first keeps them for the
   * next visit. Inserting is an edit like any other (it saves a fresh template too).
   */
  const queued = useRef<{ quotes: PendingQuote[]; figureIds: string[] } | null>(null);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    queued.current ??= { quotes: peekQueuedQuotes(paperId), figureIds: peekQueuedFigures(paperId) };
    const { quotes, figureIds } = queued.current;
    if ((!quotes.length && !figureIds.length) || recovered || mode !== "edit" || locked) return;
    queued.current = { quotes: [], figureIds: [] };
    const saved = readCursor(paperId);
    let first: number | null = null;

    if (quotes.length) {
      const result = insertQueuedQuotes(editor, quotes, saved);
      clearQueuedQuotes(paperId);
      first = result.first;
      const { count } = result;
      if (count === 0) {
        toast.error("Couldn’t insert the quote from the PDF", "Insert it from the From the paper panel instead.");
      } else if (count < quotes.length) {
        const missed = quotes.length - count;
        toast.error(
          insertedMessage(count),
          `${missed} more couldn’t be inserted. Insert ${missed === 1 ? "it" : "them"} from the From the paper panel.`,
        );
      } else {
        toast.success(insertedMessage(count));
      }
    }

    if (figureIds.length) {
      // Below the quotes just inserted, else at the saved cursor.
      if (!quotes.length) placeForFigures(editor, saved);
      const result = insertQueuedFigures(editor, figureIds, figures);
      clearQueuedFigures(paperId);
      first ??= result.first;
      if (result.inserted.length) toast.success(insertedFiguresMessage(result.inserted));
      if (result.inserted.length < figureIds.length) {
        toast.error(
          "Couldn’t insert a figure",
          "It may have been deleted. Add figures with the Image block (/image) instead.",
        );
      }
    }

    if (first === null) return;
    cursorTouched.current = true;
    editor.commands.focus(undefined, { scrollIntoView: false });
    // Once the quote's node view is on screen.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (editor.isDestroyed || first === null) return;
        const dom = editor.view.nodeDOM(first);
        if (dom instanceof HTMLElement) dom.scrollIntoView({ block: "center" });
      }),
    );
  }, [editor, paperId, recovered, mode, locked, toast, figures]);

  /**
   * "Open in notes" (`?block=`, from the Figures page): select that block (a figure, finding,
   * heading…) once the visual editor is ready, scroll it into view and emphasize it briefly.
   * Unknown ids are ignored.
   */
  const pendingBlock = useRef(focusBlock);
  useEffect(() => {
    const id = pendingBlock.current;
    if (!id || !editor || editor.isDestroyed || recovered || mode !== "edit") return;
    pendingBlock.current = null;
    const pos = selectBlock(editor, id);
    if (pos === null) return;
    cursorTouched.current = true;
    editor.commands.focus(undefined, { scrollIntoView: false });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const dom = editor.view.nodeDOM(pos);
        if (!(dom instanceof HTMLElement)) return;
        dom.scrollIntoView({ block: "center" });
        flashElement(dom);
      }),
    );
  }, [editor, recovered, mode]);

  // --- Render ----------------------------------------------------------------------------------

  const previewFigures = useMemo(
    () => new Map<string, RenderFigure>(figures.map((f) => [f.id, { url: f.url, label: f.label, caption: f.caption }])),
    [figures],
  );
  const sessionSavedAt = saveState.savedAt !== data.notes.lastEditedAt ? saveState.savedAt : null;

  return (
    <EditorDataProvider value={editorData}>
      <div className="flex h-screen min-h-[560px] flex-col overflow-hidden">
        <EditorBar
          title={data.paper.title}
          saveState={saveState}
          notesExist={data.notes.exists}
          preview={mode === "preview"}
          busy={busy}
          onBack={() => void back()}
          onTogglePreview={() => switchMode(mode === "preview" ? "edit" : "preview")}
          onCancel={() => void cancel()}
          onDone={() => void done()}
          onReload={() => {
            saver.forget();
            dropLocalDraft();
            window.location.reload();
          }}
          onKeepMine={() => {
            flushPendingEdits();
            markdownRef.current?.flush();
            void saver.keepMine();
          }}
          onRetry={() => {
            flushPendingEdits();
            saver.retryNow();
          }}
        />
        {editor ? (
          <div className="contents" inert={locked}>
            <FormattingToolbar
              editor={editor}
              mode={mode}
              onLink={openLink}
              onToggleMarkdown={() => switchMode(mode === "markdown" ? "edit" : "markdown")}
            />
          </div>
        ) : (
          <div className="h-[39px] shrink-0 border-b border-line bg-surface" />
        )}
        {recovered && editor && (
          <div
            role="status"
            className="flex shrink-0 items-center gap-3 border-b border-line bg-hl px-4 py-1.5 text-body-sm text-fg"
          >
            <p className="min-w-0 flex-1">
              <span className="font-medium">Unsaved changes from {saveTime(recovered.updatedAt)} on this device.</span>{" "}
              <span className="text-fg-2">
                {recovered.baseRevision !== data.notes.revision
                  ? "The notes were saved elsewhere since; restoring keeps that version in History."
                  : "They didn’t reach the server before the editor closed."}
              </span>
            </p>
            <Button onClick={() => resolveRecovered("discard")}>Discard</Button>
            <Button variant="primary" onClick={restoreDraft}>
              Restore
            </Button>
          </div>
        )}
        <div className="flex min-h-0 flex-1">
          <OutlinePanel
            sections={info.sections}
            hasFootnotes={info.hasFootnotes}
            current={mode === "markdown" ? null : currentSection}
            onSelect={selectSection}
            onMove={mode === "edit" && editor ? moveSectionTo : undefined}
          />
          <main ref={setScroller} aria-label="Document" className="relative min-w-0 flex-1 overflow-y-auto bg-canvas">
            <div className={clsx(mode !== "edit" && "hidden")}>
              <div ref={setSheet} className={clsx(sheetClass, "relative")}>
                {editor ? (
                  <>
                    <EditorContent editor={editor} />
                    <FootnoteList editor={editor} />
                  </>
                ) : (
                  <DocumentSkeleton />
                )}
                {editor && mode === "edit" && (
                  <>
                    <BlockHandle editor={editor} sheet={sheet} />
                    <TableControls editor={editor} sheet={sheet} />
                    <SelectionBubble editor={editor} scrollTarget={scroller} onLink={openLink} />
                    <QuotePrompt editor={editor} />
                  </>
                )}
              </div>
            </div>
            {mode === "preview" && previewDoc && (
              <PreviewSheet
                ref={setPreviewRoot}
                doc={previewDoc}
                figures={previewFigures}
                citation={data.paper.citation}
              />
            )}
            {mode === "markdown" && markdownDoc && (
              <MarkdownView
                ref={markdownRef}
                initialDoc={markdownDoc}
                readOnly={locked}
                onDocChange={(doc) => {
                  lastDocRef.current = doc;
                  noteEdit();
                }}
              />
            )}
          </main>
          <PaperPanel
            paperId={paperId}
            subtitle={paperSubtitle(data.paper)}
            pdf={data.paper.pdf}
            highlights={data.highlights}
            disabledReason={
              locked
                ? "Leaving the editor"
                : mode === "edit" && editor
                  ? null
                  : "Switch back to editing to insert from the paper"
            }
            leaving={busy === "pdf" ? "pdf" : busy ? "other" : null}
            onInsertQuote={insertQuote}
            onCitePage={(page) => editor?.chain().focus().insertPageChip(page).run()}
            onOpenPdf={(target) => openPdf(target)}
            onOpenEntry={() => back()}
          />
        </div>
        <StatusBar
          words={info.words}
          sectionsFilled={info.filled}
          sectionsTotal={info.sections.length}
          savedAt={sessionSavedAt}
        />
      </div>
      {editor && <LinkPopover editor={editor} target={linkTarget} onClose={() => setLinkTarget(null)} />}
      <ConfirmDialog
        open={dialog === "discard"}
        title="Discard your changes?"
        description={
          data.notes.exists
            ? "Discard the changes you made in this session? The notes go back to how they were when you opened the editor. What you wrote is kept in History as a discarded version, so you can bring it back."
            : "Discard the notes you started in this session? The paper goes back to having no notes. What you wrote here is deleted and can’t be brought back from History."
        }
        confirmLabel="Discard changes"
        busy={busy === "cancel"}
        onConfirm={() => void discard()}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === "leave"}
        title="Leave without saving?"
        description={`Your latest changes couldn’t be saved${
          saveState.failure ? ` (${saveState.failure.message.replace(/\.$/, "")})` : ""
        }. If you leave now, they stay only on this device: the editor offers them back the next time you open these notes here. Stay to keep trying.`}
        confirmLabel="Leave without saving"
        cancelLabel="Stay"
        onConfirm={leaveWithoutSaving}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={markdownGate !== null}
        title="Finish the Markdown first?"
        description={`${markdownGate?.message ?? ""} If you go on now, your notes keep the last complete version and what you typed after it isn’t used.`}
        confirmLabel="Use the last complete version"
        cancelLabel="Keep editing"
        onConfirm={() => {
          const proceed = markdownGate?.proceed;
          setMarkdownGate(null);
          proceed?.();
        }}
        onCancel={() => setMarkdownGate(null)}
      />
    </EditorDataProvider>
  );
}

function PreviewSheet({
  ref,
  doc,
  figures,
  citation,
}: {
  ref: (element: HTMLElement | null) => void;
  doc: NotesDoc;
  figures: Map<string, RenderFigure>;
  citation: string;
}) {
  const footnotes = useMemo(() => deriveNotes(doc).footnotes, [doc]);
  return (
    <div>
      <p className="mx-auto mt-4 -mb-3 w-[calc(100%-48px)] max-w-[720px] text-caption text-fg-3">
        Preview · how the notes look on the entry page. Click Preview again to keep editing.
      </p>
      <div ref={ref} className={sheetClass}>
        <NotesRenderer doc={doc} footnotes={footnotes} ctx={{ figures, citation }} />
      </div>
    </div>
  );
}

function DocumentSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-3">
      <Skeleton className="h-[26px] w-1/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
      <Skeleton className="mt-3 h-[26px] w-1/4" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}
