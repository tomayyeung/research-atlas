# Research Atlas

A private web app for organizing, annotating and revisiting research papers. See
[PROJECT_BRIEF.md](PROJECT_BRIEF.md) for the full spec.

**Status:** milestones **M0** (foundation), **M1** (Library and entry pages), **M2** (notes editor), **M3** (PDFs:
upload, preview, full-screen viewer with highlights, quotes in the notes) and **M4** (Figures: upload, capture from the
PDF, Figures page, covers, links to findings) are built. Comments/sharing/settings (M5) and polish (M6) come next.

## Stack

Next.js 16 (App Router, Cache Components) · TypeScript (strict) · Tailwind CSS 4 · Radix UI · Supabase (Postgres, Auth,
Storage, RLS) · Vitest · Playwright.

## Local setup

Requirements: Node 20+, pnpm, Docker Desktop (running), and the Supabase CLI (`brew install supabase/tap/supabase`).

```bash
pnpm install
supabase start                 # first run pulls Docker images (a few minutes)
cp .env.example .env.local     # then fill in the keys printed by `supabase status`
pnpm seed                      # demo account with 12 sample papers, most with a demo PDF (recreates only the demo user)
pnpm dev                       # http://localhost:3000
```

Demo account (local only): `demo@researchatlas.local` / `research-atlas-demo`. You can also sign up with any email;
local Supabase doesn't require email confirmation.

`.env.local` needs:

| Variable                               | Where it comes from                                                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | `supabase status` → API URL                                                                                                                             |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `supabase status` → Publishable key                                                                                                                     |
| `SUPABASE_SECRET_KEY`                  | `supabase status` → Secret key (server only; used by `pnpm seed`)                                                                                       |
| `METADATA_CONTACT_EMAIL`               | Optional. Sent to Crossref as `mailto` for its polite request pool; also needed for Unpaywall's open-access PDF lookup by DOI (arXiv works without it). |

Useful local URL: Supabase Studio at http://127.0.0.1:54323.

To keep RAM and CPU use down, `supabase/config.jsonc` turns off the local services this app doesn't use: Realtime, analytics (Logflare and Vector, so Studio's log pages are empty), edge functions, and the Mailpit email catcher (sign-in is password-only with email confirmation off, so no email is sent). Turn one back on there and run `supabase stop && supabase start` if you need it.

Each Supabase CLI upgrade downloads new images and keeps the old ones (several GB). With Supabase running, `docker rmi $(docker images -q 'public.ecr.aws/supabase/*') 2>/dev/null` removes only the images no container is using; run it while Supabase is stopped and it would delete the current ones too.

## Scripts

| Command                        | What it does                                                                |
| ------------------------------ | --------------------------------------------------------------------------- |
| `pnpm dev` / `build` / `start` | Next.js                                                                     |
| `pnpm lint` / `typecheck`      | ESLint / TypeScript                                                         |
| `pnpm format`                  | Prettier (with Tailwind class sorting)                                      |
| `pnpm test`                    | Unit tests (metadata parsing, notes derivation, filters, formatting)        |
| `pnpm test:rls`                | Row Level Security tests against the local Supabase (`supabase start`)      |
| `pnpm test:e2e`                | Playwright end-to-end tests (needs Supabase running and `pnpm seed`)        |
| `pnpm db:reset`                | Recreate the local database from `supabase/migrations` (then `pnpm seed`)   |
| `pnpm db:types`                | Regenerate `src/lib/db/database.types.ts` after a migration                 |
| `pnpm seed`                    | Recreate the demo account and its data (refuses to run against remote URLs) |
| `pnpm icons`                   | Rebuild the icon module from the Figma SVG exports in `design/icons/`       |

First Playwright run: `pnpm exec playwright install chromium`.

## Project layout

```
supabase/migrations/      Schema, RLS policies, storage buckets, search function (SQL)
supabase/seed-assets/     Sample cover images (from the Figma design system board)
scripts/seed.ts           Demo data (scripts/seed-pdf.ts generates the demo PDFs)
src/app/(auth)/           Login and sign-up
src/app/(app)/            Signed-in app: library/, papers/[id]/, figures/
src/app/actions/          Server Actions (papers, auth). Each re-checks the session.
src/components/           UI: ui/ (design-system primitives), library/, paper/, notes/, shell/, add-paper/
src/lib/data/             Server-side data access (typed Supabase queries)
src/lib/notes/            Notes document model (Tiptap JSON), builders, derived fields
src/lib/metadata/         DOI / PMID / arXiv / URL parsing and Crossref, PubMed, arXiv clients
src/proxy.ts              Session refresh + sign-in redirect (Next.js 16 "proxy", formerly middleware)
design/icons/             Icon SVGs exported from Figma (design system node 20:1033)
tests/                    unit/, rls/, e2e/
```

## How things work

- **Access control.** Every table has `owner_id` and an owner-only RLS policy; anon has no table privileges. Child rows
  reference their paper through composite foreign keys `(paper_id, owner_id)`, so a row can never point at someone
  else's paper even if RLS were bypassed. Storage buckets are private and paths start with the owner's id.
- **Notes** are stored as Tiptap-compatible JSON (`src/lib/notes/schema.ts`). Sections are level-2 headings. Plain
  text, word count, filled/empty sections and findings are derived on save (`deriveNotes`). The entry page renders the
  JSON with a React renderer (no HTML strings).
- **Last modified** (`papers.modified_at`) changes on content edits (metadata, status, cover, tags, notes, figures,
  highlights) but not when toggling Starred / Recommended / My research, so starring doesn't reorder the Library.
- **Status** is only ever set by the user.
- **Tags and tag types.** Tag types belong to each user (`tag_types`): a new account starts with just "Topic", and
  more are created from the tag editor's type menu ("New tag type…"), which also opens "Manage tag types…" to rename,
  recolor or delete them. Each type uses one of the design system's five tag colors. Deleting a type moves its tags to
  another type (merging tags with the same name) or deletes them, via the `delete_tag_type` SQL function; the last
  type can't be deleted. The tag name box suggests the tags you've already used with the selected type.
- **Figures.** Every image of a paper is a figure (`figures`): covers, images uploaded in the editor, uploads from the
  Figures page and regions captured from the PDF (stored with `capture_rect`, normalized to the page). A figure has a
  short `title` (shown on tiles) and a full `caption`. Figure types are each user's own list (`figure_types`): new
  accounts start with seven common types that can be renamed, reordered or deleted (a deleted type's figures just
  have no type). A paper's cover must be one of its own figures. Links between figures and findings live in the notes
  (the Finding block's figure list) and `save_note` syncs `figures.finding_id`, so linking from the Figures page
  rewrites the notes doc through the same save path. "Used in notes" is computed from the doc when a figure is selected.
- **Search** (`search_papers` SQL function) covers titles, authors, journal, DOI/PMID, tags, note text and figure
  titles and captions using Postgres full-text search plus trigram similarity. It runs as the caller, so RLS applies.
- **Uploads.** Images are validated by content (PNG/JPG/WebP/TIFF, 25 MB max) and re-encoded with sharp, which strips
  EXIF/GPS metadata; TIFF becomes PNG.
- **Metadata lookup** runs server-side and caches successful results for a day.
- **PDFs** (50 MB max) upload from the browser straight to the private `pdfs` bucket with a signed upload URL; the
  server then checks the file, extracts each page's text and section headings with PDF.js (`paper_pages`, used for
  search and highlight sections) and attaches it. Without a file, Add paper and the entry page can fetch an open-access
  copy (arXiv, or Unpaywall by DOI when `METADATA_CONTACT_EMAIL` is set). The browser viewer's PDF.js worker, fonts and
  maps in `public/pdfjs/` are generated by `scripts/copy-pdfjs-assets.mjs` (runs on install, dev and build).

## Deploying (later, M6)

Create a Supabase project, run `supabase link` then `supabase db push` to apply migrations, and set the same
environment variables on Vercel (production keys from the Supabase dashboard). Don't run `pnpm seed` against
production.
