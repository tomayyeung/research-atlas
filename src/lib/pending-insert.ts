/**
 * "Insert into notes" from the PDF viewer (brief §6.7): the viewer queues the quote here and opens
 * the editor, which inserts queued quotes at the last cursor position when it loads. Both live in
 * localStorage on this device, keyed by paper.
 */

export type PendingQuote = {
  highlightId: string;
  quote: string;
  page: number;
  sectionLabel: string | null;
};

const QUEUE_KEY = (paperId: string) => `research-atlas:pending-inserts:${paperId}`;
const FIGURE_QUEUE_KEY = (paperId: string) => `research-atlas:pending-figures:${paperId}`;
const CURSOR_KEY = (paperId: string) => `research-atlas:editor-cursor:${paperId}`;

/** Queued quotes older than this are dropped (the user went elsewhere instead). */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or disabled: inserting is best-effort.
  }
}

type Queue = { at: number; quotes: PendingQuote[] };

export function queueQuote(paperId: string, quote: PendingQuote) {
  const queue = read<Queue>(QUEUE_KEY(paperId));
  const quotes = queue && Date.now() - queue.at < MAX_AGE_MS ? queue.quotes : [];
  // The same highlight queued twice (double click) is inserted once.
  if (quotes.some((q) => q.highlightId === quote.highlightId)) return;
  write(QUEUE_KEY(paperId), { at: Date.now(), quotes: [...quotes, quote].slice(-20) });
}

/**
 * The quotes queued for this paper, without removing them: call `clearQueuedQuotes` once they are
 * in the document, so leaving the editor before that keeps them for the next visit.
 */
export function peekQueuedQuotes(paperId: string): PendingQuote[] {
  const queue = read<Queue>(QUEUE_KEY(paperId));
  if (!queue || Date.now() - queue.at > MAX_AGE_MS || !Array.isArray(queue.quotes)) return [];
  return queue.quotes.filter(
    (q) => q && typeof q.quote === "string" && typeof q.page === "number" && typeof q.highlightId === "string",
  );
}

export function clearQueuedQuotes(paperId: string) {
  write(QUEUE_KEY(paperId), null);
}

/**
 * "Insert into notes" from the Figures page (brief §6.8): the figure is queued here and the editor
 * inserts it as an image block at the last cursor position when it loads, like queued quotes.
 */
type FigureQueue = { at: number; figureIds: string[] };

export function queueFigure(paperId: string, figureId: string) {
  const queue = read<FigureQueue>(FIGURE_QUEUE_KEY(paperId));
  const ids = queue && Date.now() - queue.at < MAX_AGE_MS && Array.isArray(queue.figureIds) ? queue.figureIds : [];
  if (ids.includes(figureId)) return;
  write(FIGURE_QUEUE_KEY(paperId), { at: Date.now(), figureIds: [...ids, figureId].slice(-20) });
}

/** Figure ids queued for this paper (not removed: call `clearQueuedFigures` once inserted). */
export function peekQueuedFigures(paperId: string): string[] {
  const queue = read<FigureQueue>(FIGURE_QUEUE_KEY(paperId));
  if (!queue || Date.now() - queue.at > MAX_AGE_MS || !Array.isArray(queue.figureIds)) return [];
  return queue.figureIds.filter((id) => typeof id === "string");
}

export function clearQueuedFigures(paperId: string) {
  write(FIGURE_QUEUE_KEY(paperId), null);
}

/** The editor's last cursor position (document position + the doc size it applied to). */
export type SavedCursor = { pos: number; docSize: number };

export function saveCursor(paperId: string, cursor: SavedCursor) {
  write(CURSOR_KEY(paperId), cursor);
}

export function readCursor(paperId: string): SavedCursor | null {
  const c = read<SavedCursor>(CURSOR_KEY(paperId));
  return c && Number.isInteger(c.pos) && Number.isInteger(c.docSize) ? c : null;
}

/** Forget a deleted paper's queued quotes and figures and its saved cursor on this device. */
export function clearPaperQueues(paperId: string) {
  write(QUEUE_KEY(paperId), null);
  write(FIGURE_QUEUE_KEY(paperId), null);
  write(CURSOR_KEY(paperId), null);
}
