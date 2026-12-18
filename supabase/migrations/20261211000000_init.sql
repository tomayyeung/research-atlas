-- Research Atlas: initial schema
--
-- Ownership model
--   Every user-data table carries owner_id and is protected by an owner-only RLS policy.
--   Child tables reference their parent with a composite foreign key (parent_id, owner_id),
--   so a row can never point at another user's paper/figure/tag, even if RLS were bypassed.
--
-- Share links (/s/{token}) are served by a server route using the service role (see brief §8);
-- there is deliberately no anon access to any table here.

create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

create type public.paper_status as enum ('draft', 'in_progress', 'complete');
create type public.tag_type as enum ('topic', 'gene', 'pathway', 'organism', 'technique');
create type public.notes_font as enum ('plex_sans', 'times', 'atkinson', 'jetbrains_mono', 'system');
create type public.text_size as enum ('small', 'default', 'large');
create type public.appearance as enum ('light', 'dark', 'system');
create type public.figure_source as enum ('main', 'supplement');
create type public.date_precision as enum ('year', 'month', 'day');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles (one per auth user; created by trigger)
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 200),
  notes_font public.notes_font not null default 'plex_sans',
  text_size public.text_size not null default 'default',
  appearance public.appearance not null default 'light',
  -- Ordered list of section titles for new notes ("entry template").
  template jsonb not null default '[
    "Paper details",
    "Research question",
    "Hypothesis & objectives",
    "Methods",
    "Key findings",
    "Figures & images",
    "Interpretation",
    "Limitations",
    "Personal notes",
    "Related research",
    "Tags"
  ]'::jsonb check (jsonb_typeof(template) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1), '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- papers
-- ---------------------------------------------------------------------------

create table public.papers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,

  -- Bibliographic
  title text not null check (char_length(title) between 1 and 1000),
  authors jsonb not null default '[]'::jsonb check (jsonb_typeof(authors) = 'array'),
  journal text check (char_length(journal) <= 500),
  volume text check (char_length(volume) <= 50),
  issue text check (char_length(issue) <= 50),
  pages text check (char_length(pages) <= 50),
  published_on date,
  published_precision public.date_precision not null default 'day',
  doi text check (char_length(doi) <= 300),
  pmid text check (pmid ~ '^[0-9]{1,10}$'),
  arxiv_id text check (char_length(arxiv_id) <= 50),
  source_url text check (char_length(source_url) <= 2000),

  -- Workflow (status is manual: nothing in the database changes it)
  status public.paper_status not null default 'draft',
  starred boolean not null default false,
  recommended boolean not null default false,
  my_research boolean not null default false,

  -- Links
  cover_figure_id uuid, -- FK added after public.figures exists
  pdf_path text,

  -- "Last modified" shown in the Library. Bumped on content changes (metadata, status,
  -- cover, tags, notes, figures, highlights) but not on flag toggles, so starring a paper
  -- does not reorder the grid.
  modified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  search_tsv tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A')
    || setweight(jsonb_to_tsvector('simple', authors, '["string"]'), 'B')
    || setweight(to_tsvector('simple', coalesce(journal, '') || ' ' || coalesce(doi, '') || ' ' || coalesce(pmid, '')), 'C')
  ) stored,

  unique (id, owner_id)
);

create index papers_owner_modified_idx on public.papers (owner_id, modified_at desc);
create index papers_search_idx on public.papers using gin (search_tsv);
create index papers_title_trgm_idx on public.papers using gin (title extensions.gin_trgm_ops);
create unique index papers_owner_doi_key on public.papers (owner_id, lower(doi)) where doi is not null;
create unique index papers_owner_pmid_key on public.papers (owner_id, pmid) where pmid is not null;

create trigger papers_updated_at before update on public.papers
  for each row execute function public.set_updated_at();

create function public.papers_bump_modified()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.title, new.authors, new.journal, new.volume, new.issue, new.pages, new.published_on,
      new.published_precision, new.doi, new.pmid, new.arxiv_id, new.source_url, new.status,
      new.cover_figure_id, new.pdf_path)
     is distinct from
     (old.title, old.authors, old.journal, old.volume, old.issue, old.pages, old.published_on,
      old.published_precision, old.doi, old.pmid, old.arxiv_id, old.source_url, old.status,
      old.cover_figure_id, old.pdf_path)
  then
    new.modified_at := now();
  end if;
  return new;
end;
$$;

create trigger papers_bump_modified before update on public.papers
  for each row execute function public.papers_bump_modified();

-- Called from child tables: touch the parent paper's modified_at.
-- SECURITY DEFINER because it also runs inside cascades started by other roles (deleting an auth
-- user cascades as supabase_auth_admin, which has no rights on public.papers). It only touches the
-- parent of a row that already passed RLS; the composite FKs guarantee the same owner.
create function public.touch_paper_modified()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.papers
     set modified_at = now()
   where id = coalesce(new.paper_id, old.paper_id);
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- notes (one Tiptap document per paper)
-- ---------------------------------------------------------------------------

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  paper_id uuid not null unique,
  doc jsonb not null default '{"type": "doc", "content": []}'::jsonb check (doc ->> 'type' = 'doc'),
  -- Derived on save (src/lib/notes/derive.ts)
  plain_text text not null default '',
  word_count integer not null default 0 check (word_count >= 0),
  sections_filled jsonb not null default '[]'::jsonb check (jsonb_typeof(sections_filled) = 'array'),
  last_edited_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_tsv tsvector generated always as (to_tsvector('english', plain_text)) stored,
  unique (id, owner_id),
  foreign key (paper_id, owner_id) references public.papers (id, owner_id) on delete cascade
);

create index notes_search_idx on public.notes using gin (search_tsv);

create trigger notes_updated_at before update on public.notes
  for each row execute function public.set_updated_at();
create trigger notes_touch_paper after insert or update or delete on public.notes
  for each row execute function public.touch_paper_modified();

create table public.note_versions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  note_id uuid not null,
  doc jsonb not null,
  created_at timestamptz not null default now(),
  foreign key (note_id, owner_id) references public.notes (id, owner_id) on delete cascade
);

create index note_versions_note_idx on public.note_versions (note_id, created_at desc);

-- ---------------------------------------------------------------------------
-- findings (extracted from Finding blocks in the notes on save)
-- ---------------------------------------------------------------------------

create table public.findings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  paper_id uuid not null,
  label text not null check (char_length(label) <= 20),
  summary text not null default '',
  position integer not null default 0,
  node_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  unique (paper_id, node_id),
  foreign key (paper_id, owner_id) references public.papers (id, owner_id) on delete cascade
);

create index findings_paper_idx on public.findings (paper_id, position);

create trigger findings_updated_at before update on public.findings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- figures (uploaded or captured images; the cover is one of these)
-- ---------------------------------------------------------------------------

create table public.figures (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  paper_id uuid not null,
  image_path text not null,
  width integer check (width > 0),
  height integer check (height > 0),
  label text check (char_length(label) <= 50),
  caption text not null default '',
  interpretation text not null default '',
  figure_type text check (char_length(figure_type) <= 50),
  source public.figure_source not null default 'main',
  source_page integer check (source_page >= 1),
  finding_id uuid,
  capture_rect jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_tsv tsvector generated always as (
    to_tsvector('english', coalesce(label, '') || ' ' || caption || ' ' || interpretation)
  ) stored,
  unique (id, owner_id),
  foreign key (paper_id, owner_id) references public.papers (id, owner_id) on delete cascade,
  foreign key (finding_id, owner_id) references public.findings (id, owner_id) on delete set null (finding_id)
);

create index figures_paper_idx on public.figures (paper_id);
create index figures_search_idx on public.figures using gin (search_tsv);

create trigger figures_updated_at before update on public.figures
  for each row execute function public.set_updated_at();
create trigger figures_touch_paper after insert or update or delete on public.figures
  for each row execute function public.touch_paper_modified();

alter table public.papers
  add constraint papers_cover_figure_fkey
  foreign key (cover_figure_id, owner_id) references public.figures (id, owner_id)
  on delete set null (cover_figure_id);

-- ---------------------------------------------------------------------------
-- highlights (quotes saved from the PDF)
-- ---------------------------------------------------------------------------

create table public.highlights (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  paper_id uuid not null,
  page integer not null check (page >= 1),
  -- Array of {x, y, width, height}, each normalized to 0..1 of the page size.
  rects jsonb not null default '[]'::jsonb check (jsonb_typeof(rects) = 'array'),
  quote text not null check (char_length(quote) between 1 and 5000),
  note text not null default '',
  section_label text check (char_length(section_label) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (paper_id, owner_id) references public.papers (id, owner_id) on delete cascade
);

create index highlights_paper_idx on public.highlights (paper_id, page);

create trigger highlights_updated_at before update on public.highlights
  for each row execute function public.set_updated_at();
create trigger highlights_touch_paper after insert or update or delete on public.highlights
  for each row execute function public.touch_paper_modified();

-- ---------------------------------------------------------------------------
-- tags
-- ---------------------------------------------------------------------------

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  type public.tag_type not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create unique index tags_owner_type_name_key on public.tags (owner_id, type, lower(name));

create trigger tags_updated_at before update on public.tags
  for each row execute function public.set_updated_at();

create table public.paper_tags (
  paper_id uuid not null,
  tag_id uuid not null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (paper_id, tag_id),
  foreign key (paper_id, owner_id) references public.papers (id, owner_id) on delete cascade,
  foreign key (tag_id, owner_id) references public.tags (id, owner_id) on delete cascade
);

create index paper_tags_tag_idx on public.paper_tags (tag_id);

create trigger paper_tags_touch_paper after insert or delete on public.paper_tags
  for each row execute function public.touch_paper_modified();

-- ---------------------------------------------------------------------------
-- comments (owner's own notes-to-self, anchored in the document)
-- ---------------------------------------------------------------------------

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  paper_id uuid not null,
  anchor_node_id text not null,
  parent_id uuid,
  body text not null check (char_length(body) between 1 and 10000),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (paper_id, owner_id) references public.papers (id, owner_id) on delete cascade,
  foreign key (parent_id, owner_id) references public.comments (id, owner_id) on delete cascade
);

create index comments_paper_idx on public.comments (paper_id);

create trigger comments_updated_at before update on public.comments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- share_links (read-only links; resolved server-side with the service role)
-- ---------------------------------------------------------------------------

create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  paper_id uuid not null,
  -- 192 random bits, hex encoded.
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex')
    check (char_length(token) >= 32),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  foreign key (paper_id, owner_id) references public.papers (id, owner_id) on delete cascade
);

create index share_links_paper_idx on public.share_links (paper_id) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- Row Level Security: owner-only everywhere
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.papers enable row level security;
alter table public.notes enable row level security;
alter table public.note_versions enable row level security;
alter table public.findings enable row level security;
alter table public.figures enable row level security;
alter table public.highlights enable row level security;
alter table public.tags enable row level security;
alter table public.paper_tags enable row level security;
alter table public.comments enable row level security;
alter table public.share_links enable row level security;

-- Profiles: users read and update their own row. Rows are created by the auth trigger and
-- removed by the cascade from auth.users, so there is no insert/delete policy.
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "papers: owner" on public.papers
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "notes: owner" on public.notes
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "note_versions: owner" on public.note_versions
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "findings: owner" on public.findings
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "figures: owner" on public.figures
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "highlights: owner" on public.highlights
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "tags: owner" on public.tags
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "paper_tags: owner" on public.paper_tags
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "comments: owner" on public.comments
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "share_links: owner" on public.share_links
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Defense in depth: the anon role gets no table privileges at all.
revoke all on table
  public.profiles, public.papers, public.notes, public.note_versions, public.findings,
  public.figures, public.highlights, public.tags, public.paper_tags, public.comments,
  public.share_links
from anon;

-- ---------------------------------------------------------------------------
-- Search (titles, authors, DOI/PMID, journal, tags, note text, figure captions)
-- SECURITY INVOKER, so RLS limits results to the caller's own papers.
-- ---------------------------------------------------------------------------

create function public.search_papers(q text)
returns table (paper_id uuid, rank real)
language sql
stable
security invoker
set search_path = ''
as $$
  with input as (
    select
      nullif(trim(q), '') as raw,
      '%' || replace(replace(replace(trim(q), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
  ),
  tsq as (
    select
      websearch_to_tsquery('english', raw) as eng,
      websearch_to_tsquery('simple', raw) as smp
    from input
    where raw is not null
  ),
  hits as (
    select p.id, ts_rank(p.search_tsv, t.eng) + ts_rank(p.search_tsv, t.smp) as r
      from public.papers p, tsq t
     where p.search_tsv @@ t.eng or p.search_tsv @@ t.smp
    union all
    select p.id, 0.5
      from public.papers p, input i
     where i.raw is not null
       and (p.title ilike i.pattern or p.doi ilike i.pattern or p.pmid = i.raw or p.journal ilike i.pattern)
    union all
    select p.id, extensions.similarity(p.title, i.raw)
      from public.papers p, input i
     where i.raw is not null and extensions.similarity(p.title, i.raw) > 0.25
    union all
    select n.paper_id, ts_rank(n.search_tsv, t.eng)
      from public.notes n, tsq t
     where n.search_tsv @@ t.eng
    union all
    select f.paper_id, ts_rank(f.search_tsv, t.eng)
      from public.figures f, tsq t
     where f.search_tsv @@ t.eng
    union all
    select pt.paper_id, 0.6
      from public.paper_tags pt
      join public.tags tg on tg.id = pt.tag_id
      cross join input i
     where i.raw is not null and tg.name ilike i.pattern
  )
  select id as paper_id, sum(r)::real as rank
    from hits
   group by id
   order by 2 desc;
$$;

revoke all on function public.search_papers(text) from public, anon;
grant execute on function public.search_papers(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: private buckets, objects stored under "{owner_id}/..."
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('figures', 'figures', false, 26214400, array['image/png', 'image/jpeg', 'image/webp']),
  ('pdfs', 'pdfs', false, 52428800, array['application/pdf'])
on conflict (id) do nothing;

create policy "storage: owner reads own files" on storage.objects
  for select to authenticated
  using (bucket_id in ('figures', 'pdfs') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "storage: owner uploads own files" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('figures', 'pdfs') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "storage: owner updates own files" on storage.objects
  for update to authenticated
  using (bucket_id in ('figures', 'pdfs') and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id in ('figures', 'pdfs') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "storage: owner deletes own files" on storage.objects
  for delete to authenticated
  using (bucket_id in ('figures', 'pdfs') and (storage.foldername(name))[1] = (select auth.uid())::text);
