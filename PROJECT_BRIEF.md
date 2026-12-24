# Project Brief — Research Atlas

A private web app for organizing, annotating and revisiting research papers (primarily biology). Each user keeps their own library of papers, writes structured notes on each one, saves highlights and figures from the original PDF, and can share read-only notes with others.

This brief is the starting spec for implementation. The Figma mockups are the source of truth for layout and visual design; this document is the source of truth for behavior, data and scope. When the two disagree, ask.

---

## 1. Goals

- Keep all research notes in one searchable place.
- Make it fast to add a paper (from a DOI/PMID/URL or a PDF) and to write notes on it.
- Structure notes around a reusable template (research question, methods, findings, …) without forcing users to write markdown.
- Keep quotes, page numbers and figures traceable back to the original paper.
- Filter the library by tags (topic, gene, pathway, organism, technique), year, status and personal flags.
- Share notes with others as view-only links.
- Look and feel like a dense, functional tool (AWS console / Canvas LMS), not a marketing site.

**Audience:** non-technical researchers and students. Every formatting feature must be reachable without knowing markdown.

**Scale:** a personal library of roughly 10–100 papers per user. Optimize for clarity, not for thousands of rows.

---

## 2. Out of scope (for now)

- Knowledge map / graph visualization (explicitly removed).
- Collections and a standalone Tags page (tag filtering lives in the Library).
- Collaborative editing or commenting by other people. Shared links are read-only; comments are the owner's own notes-to-self.
- Dark mode (the setting exists in the account menu; ship light theme only, but build colors as CSS variables so dark can be added).
- Native mobile apps. The web app should be responsive, but desktop is the primary target.

---

## 3. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | **Next.js (App Router) + TypeScript (strict)** | Server components for read views; shared links rendered server-side. |
| Database / Auth / Files | **Supabase** (Postgres, Auth, Storage) | Use the Supabase CLI for local dev; all schema changes as SQL migrations in `supabase/migrations/`. |
| Access control | **Postgres Row Level Security** | Owner-only by default; share-link access via a token-checked server route (see §8). |
| Notes editor | **Tiptap** (ProseMirror) | Store documents as Tiptap JSON. Generate markdown only for export / "Markdown view". |
| PDF | **PDF.js** (`pdfjs-dist`), highlighting via **react-pdf-highlighter** (or a custom PDF.js text/annotation layer if it doesn't fit) | Highlights stored as page number + position + quoted text. |
| Search | Postgres full-text search (`tsvector`) + `pg_trgm` | Index titles, authors, DOI, tags, note plain text, figure captions. |
| Metadata lookup | Crossref (DOI), PubMed E-utilities (PMID), arXiv API, Unpaywall (open-access PDF) | Server-side fetch; cache responses. |
| Styling | **Tailwind CSS** + **Radix UI** primitives | Design tokens from §5 as CSS variables; Tailwind theme reads them. Border radius 0 by default. |
| Fonts | `next/font` (Google Fonts) | See §5.3. |
| Testing | Vitest (unit), Playwright (end-to-end) | Include RLS tests for share/ownership rules. |
| Hosting | Vercel + Supabase | Free tiers are sufficient. |

---

## 4. Design reference (Figma)

File: `https://www.figma.com/design/f3MaW4osigNOEogeq4ev76/Untitled`

If you have the Figma MCP server, read frames with `get_design_context` / `get_screenshot` using these node IDs. Use the designs as a layout and token reference and adapt to real components; do not copy absolute positioning.

| Screen | Node ID | Notes |
|---|---|---|
| Library (main design) | `34:1704` | Image-tile grid + selected-paper detail panel |
| Paper entry | `52:644` | Shows the status menu and "Link copied" toast open together; in the app they are separate states |
| Paper entry — new paper, no notes | `71:1240` | Empty state with "Create notes" dropdown open |
| Paper entry — shared view (read only) | `71:1840` | What someone opening a share link sees |
| Notes editor | `52:1184` | Continuous document, comments column, "From the paper" panel |
| PDF viewer (highlight mode) | `73:2653` | Full-screen viewer for creating highlights and capturing figures |
| Figures | `73:2138` | All figures grouped by paper + detail panel |
| Account menu (open) | `71:4519` | Font selector, text size, appearance, links |
| Design system | `20:1033` | Icons, components, sample cover images |

The "Archive" page contains superseded mockups. Ignore it.

Sample data in the mockups (paper titles, authors, DOIs, figures, "Sam Rivera") is fictional placeholder content.

---

## 5. Visual design system

### 5.1 Principles

- **Dense and functional.** Compact rows, small type, tables and key–value lists over decorative cards.
- **Sharp corners everywhere** (radius 0). No pill shapes, no rounded cards.
- **Color only where it carries meaning:** tag types, status markers, the favorite star, highlights. Everything else (selection, checkboxes, active nav, toggles) is neutral gray.
- **Teal is reserved** for primary buttons and links.

### 5.2 Color tokens (light theme)

| Token | Hex | Use |
|---|---|---|
| `bg/canvas` | `#F2F3F3` | Page background |
| `bg/surface` | `#FFFFFF` | Panels, cards |
| `bg/subtle` | `#F5F6F7` | Table headers, footers |
| `bg/selected` | `#E6E9EC` | Selected / active items |
| `bg/row-selected` | `#EDF0F2` | Selected table row |
| `border/default` | `#D5DBDB` | Dividers, panel borders |
| `border/strong` | `#A4AEB2` | Inputs, secondary buttons |
| `text/primary` | `#16191F` | |
| `text/secondary` | `#4B535C` | |
| `text/tertiary` | `#68717B` | Captions, metadata |
| `text/on-accent` | `#FFFFFF` | Text on teal / dark |
| `text/link`, `accent/teal` | `#0B6B61` | Links, primary buttons |
| `accent/teal-soft` | `#E2F0EE` | |
| `neutral/strong` | `#3A424B` | Checked checkboxes, active-nav bar, active tab underline |
| `chrome/bg` | `#1C232A` | Global header, editor bar |
| `chrome/bg-2` | `#2B343D` | Inputs on dark chrome |
| `chrome/border` | `#46525C` | |
| `chrome/text` | `#FFFFFF` | |
| `chrome/muted` | `#B3BCC4` | |
| `status/ok` | `#1D7442` | Complete |
| `status/warn` | `#A8650C` | In progress; also the filled favorite star |
| `status/neutral` | `#7A848E` | Draft |
| `highlight/bg` | `#FBEFC4` | PDF highlights, comment anchors |
| `highlight/bar` | `#C9921A` | Highlight card accent bar, comment anchor underline |
| `selection/bg` | `#D6E4F0` | Text / cell selection in editor |
| `selection/border` | `#2F6FA8` | Selected block outline, caret |

Tag colors (background / text):

| Tag type | Background | Text |
|---|---|---|
| Topic | `#ECEEF0` | `#3A424B` |
| Gene | `#E4ECF8` | `#1E4C8A` |
| Pathway | `#F7EDD9` | `#77490A` |
| Organism | `#EDE7F6` | `#52348C` |
| Technique | `#E2F0EE` | `#0B5A52` |

### 5.3 Typography

**UI font:** IBM Plex Sans, with IBM Plex Mono for DOIs, years, counts, page numbers and IDs.

| Style | Font | Size / line height | Weight |
|---|---|---|---|
| Page Title | Plex Sans | 20 / 26 | SemiBold |
| Heading | Plex Sans | 15 / 20 | SemiBold |
| Title | Plex Sans | 13 / 18 | SemiBold |
| Body | Plex Sans | 13 / 18 | Regular |
| Label | Plex Sans | 12 / 16 | Medium |
| Body Small | Plex Sans | 12 / 16 | Regular |
| Caption | Plex Sans | 11 / 14 | Regular |
| Overline | Plex Sans | 10.5 / 14, +0.5 tracking, uppercase | SemiBold |
| Stat | Plex Sans | 20 / 24 | SemiBold |
| Tag | Plex Sans | 11 / 14 | Medium |
| Mono / Mono Small | Plex Mono | 12 / 16, 11 / 14 | Regular |

**Notes (document) styles** use the reader's chosen notes font:

| Style | Size / line height | Weight |
|---|---|---|
| Doc Body | 14 / 22 | Regular |
| Doc H2 | 18 / 26 | SemiBold |
| Doc H3 | 15 / 22 | SemiBold |
| Doc Quote | 14 / 22 | Italic |
| Doc Mono (inline code) | 13 / 20, Plex Mono | Regular |

**Notes font options** (user setting, applies to the user's own notes and to shared notes they view). Implement as a CSS variable swapped on the notes container:

| Option | CSS stack | Notes |
|---|---|---|
| IBM Plex Sans (default) | `"IBM Plex Sans", system-ui, sans-serif` | |
| Times | `"Times New Roman", Times, Tinos, serif` | Don't self-host Times New Roman (licensed). Self-host Tinos as fallback. Render 1px larger than other fonts. |
| Atkinson Hyperlegible Next | `"Atkinson Hyperlegible Next", sans-serif` | |
| JetBrains Mono | `"JetBrains Mono", ui-monospace, monospace` | |
| System font | `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` | No download. |

Text size setting: Small / Default / Large (e.g. −1px / 0 / +2px on Doc styles).

### 5.4 Icons

Square-cap, miter-join line icons at 16px (stroke 1.75 on a 24 grid). SVGs are in the Figma design system board; export them or use a matching set (e.g. Lucide with `stroke-linecap="square"`).

---

## 6. Screens and behavior

### 6.1 Global header (dark)

Logo + "Research Atlas", nav (**Library**, **Figures**), global search (titles, authors, DOIs, notes, captions; `/` focuses it), help, notifications, **Add paper** (primary), **My account** menu (top right).

**Notifications (bell)** — decided 2026-12-24: updates to other people's shared notes that you follow (see §6.5). Unread count on the bell; the list groups updates per paper ("{owner} updated notes on *{title}* (3 times)"); clicking an item opens the shared view and marks it read; "Mark all read". In-app only, no email. A revoked link removes its notifications and the follow.

### 6.2 Library — `34:1704`

- Shows all of the user's papers as a 4-column grid of tiles, **sorted by last modified** (newest first). About 12 papers should fit on a desktop screen.
- **Tile:** cover image; "Recommended" / "My research" badges on the image; title (2 lines max, star toggle beside it); journal · year (1 line) with "Modified …" date; status marker; figure and finding counts. Clicking selects the tile; double-click or "Open full entry" opens the entry page.
- **Filter bar:**
  - Quick flag filter: All / ★ Starred / Recommended / My research, each with a count.
  - Dropdowns: Tags (multi-select, grouped by tag type), Year (range), Status.
  - Keyword search.
  - Grid/list view toggle (list view can come later).
- **Tag filter row** under the filter bar: most-used tags with counts, clickable to filter, plus "All N tags".
- **Detail panel** (right) for the selected paper:
  - Large cover image with caption and "Replace".
  - Title and authors.
  - Flag toggles (Starred, Recommended, My research).
  - Key values: journal, year, DOI, status, organism, methods, last modified, added.
  - Tags.
  - Key findings (F1…Fn), each with its linked figure.
  - Section completeness (filled vs. empty template sections).
  - Actions: **Open full entry**, **Edit**.

### 6.3 Add paper

There's no dedicated mockup yet. Build a dialog consistent with the design system and flag it for review.

- Identifier input (DOI, PMID, arXiv ID or URL) → **Fetch metadata** fills title, authors, journal, volume/issue, pages, published date, DOI, PMID, source URL.
- Optional PDF upload; if none, try Unpaywall for an open-access PDF.
- **Cover image** (required for a good library, but allow skipping): upload PNG/JPG or pick a figure later.
- Tags (create or reuse, typed).
- New papers start with status **Draft** and no notes.

### 6.4 Paper entry — `52:644`

- **Breadcrumb:** Research Atlas › Library › short citation; Previous / Next paper ("Paper n of N"; disable at the ends).
- **Header:**
  - Cover image (with "Change").
  - **Status dropdown:** Draft / In progress / Complete. **Set manually by the user; never changes automatically.** It drives the status shown in the Library.
  - Caption: sections with notes, added date, last modified.
  - Title, authors ("+N more" expands), key values (journal + volume, published, pages, DOI, PMID, source link), tags.
  - Flag toggles: Starred, Recommended, My research.
  - Actions:
    - **Share notes:** creates or reuses a share link, copies it to the clipboard, and shows a "Link copied — anyone with the link can read; they can't edit" toast with a "Manage links" link.
    - **Copy citation.**
    - **Export** (Markdown, PDF later).
    - Overflow menu.
- **Left: "On this page"** outline of note sections (filled/empty markers), scroll-spy highlighting.
- **Center: rendered notes** (read mode) with header "Notes · word count · edited …", **History**, and **Edit notes**.
  - **No notes yet** (`71:1240`): the button becomes **Create notes ▾** with **Blank notes** and **From template** (shows the template's section names) plus "Edit templates". The center shows an empty state, and the outline says no sections yet.
- **Right: Original paper panel** (collapsible):
  - Toggle between **PDF** and **Publisher page**.
  - Page navigation and zoom.
  - **Open to highlight** opens the full PDF viewer (§6.7).
  - "Highlights (n)" list of the paper's saved quotes with page tags.
  - The preview is read-only; no highlighting in this small panel.

### 6.5 Shared view (read only) — `71:1840`

- Opened via `/s/{token}`. Works whether or not the viewer is logged in.
- **Banner:** "View only — Notes shared by {owner name}…" and "Notes shown in your font: {font}" (with "Change" if logged in).
- **Hidden:** status dropdown (show a static status label), cover "Change", Share, Export, History, Edit notes, template links, previous/next navigation, and anything else that edits.
- **Flags:** only the ones that are on, shown as static labels ("Owner marked this ★ Starred · Recommended"), not interactive.
- **Copy citation** remains.
- **Paper panel:** **Publisher page only**. The PDF is never exposed to share-link viewers. Show the article link, "Open in new tab", and a note that the PDF isn't shared. Owner's highlights are listed as quotes with page numbers.
- Notes render in the **viewer's** chosen notes font (default font if not logged in).
- **"Notify me of updates"** (opt-in; signed-in viewers only, and not the owner): follows the shared notes, and the viewer gets a notification each time the owner finishes an editing session that changed them (clicking **Done**), not on every autosave. The same control unfollows. Signed-out viewers see a "Sign in to get notified of updates" link instead.

### 6.6 Notes editor — `52:1184`

**Layout:** dark editor bar (Back to entry, paper title, save state, Preview, Cancel, Done) → formatting toolbar → three columns (outline · document + comments · "From the paper") → status bar.

**Document**
- One continuous document containing all sections. No paging between sections.
- Sections come from the user's **entry template** (default below) or start blank.
- **Left outline:** scroll-spy only (highlights the section in view, shows comment counts per section), plus **drag to reorder** sections. Clicking a section scrolls to it.

**Editing without markdown.** Implement all of the following as Tiptap nodes and marks, reachable from the toolbar, the `/` menu, and keyboard shortcuts:

- **Text styles:** paragraph, H2, H3 (style dropdown).
- **Inline marks:** bold, italic, underline, strikethrough, inline code, highlight, link.
- **Lists:** bulleted, numbered, checklist.
- **Block quote.**
- **Quote from paper:**
  - Inserts a saved highlight as a quote block with a **page chip** ("p. 4") and its source section.
  - The page chip links to that page in the PDF viewer.
  - A "Cite page" action inserts an inline page chip.
- **Table:**
  - Insert with a default size.
  - "+" bars to add a row or column.
  - Cell selection.
  - Header row.
- **Image:**
  - Upload or pick an existing figure of this paper.
  - Caption field.
  - Page chip.
  - "Link to finding" dropdown.
  - Width options.
  - Delete.
  - Images uploaded here are also added to the paper's Figures.
- **Footnote:** numbered automatically, rendered at the end of the document.
- **Divider, code block.**
- **Finding:** a custom block for "Key findings" entries (label F1…Fn, summary, linked figures). Findings are extracted on save into the `findings` table (§7) so the Library and Figures pages can reference them.

**Editing aids**
- **`/` slash menu:** every block type with a one-line plain-English description, filterable by typing.
- **Selection bubble menu:** bold, italic, link, highlight, **Comment**, **Cite page**.
- **Block handle** (+ and drag grip) on hover beside each block.
- **Markdown shortcuts** (`**bold**`, `# `, `- `, `1. `, `> `, `[ ] `) work as in typical editors.
- **Markdown view** toggle: view and edit the document as markdown and round-trip back to JSON. Unsupported nodes (comments, page chips, findings) should survive the round trip, e.g. via HTML comments or custom syntax. If a lossless round trip proves too costly, make this view read-only and flag it.

**Comments** (owner only, Google Docs style)
- Select text → **Comment** → anchored comment mark (amber highlight + underline) with a thread in the right margin, aligned to its anchor.
- Threads support replies, a resolve (✓) action, and "Resolved (n)" to show resolved threads.
- The active thread is raised with a reply field.
- The status bar and outline show open comment counts.

**"From the paper" panel**
- Tabs: Highlights (n) / Search text.
- Search across the paper's highlights and extracted PDF text.
- **Open PDF to highlight** button opens the full viewer (§6.7). New highlights appear in this list when you return.
- Highlight cards: quote, page chip, section, **Insert quote**, **Cite page**. Drag a card into the document to insert it.

**Saving**
- Autosave (debounced) with a "Saved · HH:MM" indicator.
- Keep version history snapshots for the History view.
- On save, update: plain-text copy for search, word count, filled/empty sections, findings, comment counts.

### 6.7 PDF viewer — `73:2653`

Full-screen route, opened from the editor, the entry page or a page chip (deep-links to a page).

- **Top bar:** Back (to wherever it was opened from), paper title, page navigation, zoom, Download, Done.
- **Tools:** Select text, **Highlight**, **Highlight + note**, **Capture figure** (drag a rectangle → saves the region as an image to Figures with its source page; prompts for figure label and caption), Find in PDF.
- **Left:** page thumbnails, with a marker on pages that have highlights.
- **Center:** page canvas with a text layer and existing highlights.
- **Selecting text** opens a pop-up: Highlight, Highlight + note, Copy quote · p. N, Insert into notes (opens or returns to the editor at the cursor).
- **Right: Highlights panel**, grouped by page, sortable. Each card has Insert into notes and Delete.
- Store each highlight's page number, position rects (normalized to page size), quoted text and optional note.
- Extract page text once at upload time for search.

### 6.8 Figures — `73:2138`

- All figures across the user's papers, **grouped by paper** (default) or as one grid.
- Header: count summary, **Capture from PDF**, **Upload figure**.
- Filters: search (captions and interpretations), Paper, Type (confocal, western blot, schematic, bar chart, scRNA-seq, spatial, gel, …), Finding (linked/unlinked/specific), Source (main paper / supplement).
- **Figure tile:** image ("Cover" badge if it's the paper's cover), figure label, linked-finding chip, 2-line caption, type tag, page chip.
- **Detail panel:**
  - Large image and full caption.
  - Paper link, source figure and page, type, linked finding.
  - **Cover image for this paper** toggle (exactly one cover per paper).
  - Editable **My interpretation**.
  - **Used in notes** backlinks.
  - **Open in notes**, **Show in PDF**.

### 6.9 Account menu — `71:4519`

- Profile (name, email).
- **Notes font** (5 options from §5.3, each previewed in its own font).
- **Text size:** S / Default / L.
- **Appearance:** Light / Dark / System. Ship Light only; persist the choice for later.
- **Entry template:** edit the default section list.
- **Shared links:** list active links per paper; revoke.
- **Import & export:** BibTeX import; Markdown/JSON export.
- Help.
- Sign out.

Settings persist per user in the database, not just in localStorage.

### 6.10 Default entry template (9 sections)

1. Research question
2. Hypothesis & objectives
3. Methods
4. Key findings
5. Figures & images
6. Interpretation
7. Limitations
8. Personal notes
9. Related research

(**Decided 2026-12-24:** the original list began with "Paper details" and ended with "Tags". They were removed from
notes: the entry header shows the paper's details and tags, and exports carry them in their header. Existing notes keep
anything written under those headings as ordinary sections.)

---

## 7. Data model (starting point)

All tables have `id uuid pk`, `owner_id uuid references auth.users`, `created_at`, `updated_at` unless noted. Adjust as needed; keep migrations reviewable.

- **profiles:** `display_name`, `notes_font` (enum), `text_size` (enum), `appearance` (enum), `template` (jsonb, ordered section list).
- **papers:**
  - Bibliographic: `title`, `authors` (jsonb array of `{given, family}`), `journal`, `volume`, `issue`, `pages`, `published_on`, `doi`, `pmid`, `arxiv_id`, `source_url`.
  - Workflow: `status` (`draft | in_progress | complete`, manual), `starred`, `recommended`, `my_research` (booleans).
  - Links: `cover_figure_id` → figures, `pdf_path` (Storage).
  - Indexes: `search_tsv` (generated or maintained).
- **notes:** `paper_id` (unique), `doc` (jsonb, Tiptap), `plain_text`, `word_count`, `sections_filled` (jsonb), `last_edited_at`.
- **note_versions:** `note_id`, `doc`, `created_at` (for History).
- **findings:** `paper_id`, `label` (F1…), `summary`, `position`, `node_id` (stable id from the editor node).
- **figures:** `paper_id`, `image_path`, `label` (e.g. "Fig 2B"), `caption`, `interpretation`, `figure_type`, `source` (`main | supplement`), `source_page`, `finding_id` (nullable), `capture_rect` (jsonb, if captured from the PDF).
- **highlights:** `paper_id`, `page`, `rects` (jsonb, normalized), `quote`, `note`, `section_label`.
- **tags:** `name`, `type` (`topic | gene | pathway | organism | technique`), unique per owner + name + type.
- **paper_tags:** `paper_id`, `tag_id`.
- **comments:** `paper_id`, `anchor_node_id` (comment mark id in the doc), `parent_id` (replies), `body`, `resolved_at`.
- **share_links:** `paper_id`, `token` (random, ≥ 128 bits, unique), `created_at`, `revoked_at`.

Derived values for the Library (counts of figures and findings, last modified) can be views or computed in queries.

---

## 8. Security and permissions

- **Ownership:** RLS on every table so a user can read and write only rows where `owner_id = auth.uid()`.
- **Share links:**
  - `/s/{token}` is served by a server route that looks up a non-revoked token with the service role.
  - It returns only the read-only fields: paper metadata, status, flags that are on, tags, rendered notes, highlight quotes with page numbers, figure images used in the notes.
  - **Never** return the PDF, its storage path or signed URLs, comments, version history, or other papers.
- **Storage:** private buckets.
  - PDFs are owner-only, accessed via short-lived signed URLs.
  - Figure and cover images are served via signed URLs; the share route may issue signed URLs only for images referenced by that paper's notes or cover.
- Revoking a link takes effect immediately.
- Validate uploads: PDFs up to 50 MB, images PNG/JPG/WebP/TIFF up to 25 MB; strip EXIF.
- Sanitize any HTML produced from markdown import and render through Tiptap's schema only.

---

## 9. Milestones

Build in this order. Each milestone should leave the app runnable, with seed data.

**M0 — Foundation**
- Next.js + TypeScript + Tailwind + Radix setup.
- Design tokens as CSS variables; fonts.
- Supabase local dev, auth (email magic link or password; ask which), schema migrations, RLS.
- Seed script with ~12 sample papers.
- App shell with global header.

**M1 — Library and entry pages (read)**
- Library grid, filters, tag row, detail panel.
- Paper entry page with rendered notes from seeded Tiptap JSON.
- Manual status, flags, tags, previous/next.
- Add-paper dialog with metadata fetch and cover upload.

**M2 — Notes editor**
- Tiptap with all §6.6 blocks except comments and quote-from-paper.
- Toolbar, slash menu, bubble menu, tables, images, footnotes, findings.
- Template-based creation, outline scroll-spy and reorder.
- Autosave, versions, markdown export.

**M3 — PDF**
- Upload and storage, text extraction.
- Entry-page preview panel.
- Full PDF viewer with highlighting.
- Highlights in the editor panel, quote-from-paper and page chips (deep links into the viewer).

**M4 — Figures**
- Upload and capture-from-PDF.
- Figures page with filters and detail panel.
- Cover selection, link figures to findings.
- Used-in-notes backlinks.

**M5 — Comments, sharing, settings**
- Comments in the editor.
- Share links and the read-only shared view.
- "Notify me of updates" on the shared view, and the notifications bell (§6.1).
- Account menu: notes font, text size, template editor, link management, import/export.

**M6 — Polish**
- Responsive layouts (tablet/mobile).
- Accessibility pass: keyboard navigation, focus states, contrast, screen-reader labels.
- Empty and error states.
- Playwright coverage of key flows.
- Deploy.

---

## 10. Engineering conventions

- TypeScript `strict`. ESLint + Prettier.
- Server-side data access through a small typed layer (Supabase generated types).
- No business logic in client components beyond UI state.
- All schema changes via migrations; never edit the remote database by hand.
- Tests:
  - Unit tests for metadata parsing, markdown ↔ Tiptap conversion, and derived-field extraction (sections, findings, word count).
  - End-to-end tests for: add paper → write notes → highlight in PDF → insert quote → share link → view as anonymous user.
  - RLS tests proving another user and an anonymous share viewer cannot read private data.
- Secrets in `.env.local` only; provide `.env.example`.
- Write a short `README.md` covering local setup.
- **Do not run `git add`, `git commit` or `git push`.** The owner handles version control.

---

## 11. Open questions (ask before or while implementing)

1. Auth method: magic link, password, or both? Any institutional SSO needs? — **Decided:** email + password only.
2. Should users be able to sign up freely, or is the app invite-only? — **Decided:** open sign-up.
3. Is a lossless Markdown view required, or is read-only markdown acceptable at first? — **Decided:** lossless. Markdown and visual editing must be equivalent with no loss either way; store extra data alongside the Markdown and extend Markdown syntax where needed.
4. Version history: keep every autosave, or snapshot on Done / every N minutes? — **Decided:** snapshot every few minutes and on Done.
5. Export formats beyond Markdown (PDF, DOCX)? — **Decided:** Markdown and PDF; DOCX may come later.
6. Add-paper dialog and template editor have no mockups yet. Build from the design system and review? — **Decided:** yes.
7. What does the notifications bell show? — **Decided:** updates to shared notes that the viewer opted into with "Notify me of updates", sent when the owner clicks Done (§6.1, §6.5).
