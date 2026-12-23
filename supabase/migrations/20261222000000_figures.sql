-- Figures page (milestone M4)
--
-- 1. Figure types become a per-user list, like tag types: each account has its own types that it
--    can rename, reorder and delete. New accounts start with seven common ones. Existing
--    figure_type text values carry over (matched case-insensitively), then the column goes.
-- 2. figures.title: the short title the Figures page shows on tiles ("PINK1 builds up on healthy
--    mitochondria"); caption is the full legend. Search covers it.
-- 3. A paper's cover must be one of that paper's own figures (it could point at any of the
--    owner's figures before).
-- 4. Length checks on the free-text fields the Figures page now edits.

-- ---------------------------------------------------------------------------
-- 1. Figure types
-- ---------------------------------------------------------------------------

create table public.figure_types (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  -- Display order (type menu, Type filter). New types go last.
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create unique index figure_types_owner_name_key on public.figure_types (owner_id, lower(name));
create index figure_types_owner_position_idx on public.figure_types (owner_id, position);

create trigger figure_types_updated_at before update on public.figure_types
  for each row execute function public.set_updated_at();

alter table public.figure_types enable row level security;

create policy "figure_types: owner" on public.figure_types
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on table public.figure_types from anon;

-- The starter list, shared by the backfill below and new accounts.
create function public.starter_figure_types()
returns table (type_name text, type_position integer)
language sql
immutable
set search_path = ''
as $$
  values
    ('Confocal', 0),
    ('Western blot', 1),
    ('Gel', 2),
    ('Schematic', 3),
    ('Bar chart', 4),
    ('scRNA-seq', 5),
    ('Spatial', 6);
$$;

revoke all on function public.starter_figure_types() from public, anon, authenticated;

-- Every existing account gets the starter types...
insert into public.figure_types (owner_id, name, position)
select u.id, s.type_name, s.type_position
  from auth.users u
 cross join public.starter_figure_types() s;

-- ...plus one for each other type already on their figures ("cryo-EM" becomes "Cryo-EM").
insert into public.figure_types (owner_id, name, position)
select x.owner_id,
       upper(left(x.name, 1)) || substr(x.name, 2),
       7 + row_number() over (partition by x.owner_id order by lower(x.name))
  from (
    select distinct on (f.owner_id, lower(btrim(f.figure_type)))
           f.owner_id, left(btrim(f.figure_type), 40) as name
      from public.figures f
     where nullif(btrim(f.figure_type), '') is not null
     order by f.owner_id, lower(btrim(f.figure_type)), f.created_at
  ) x
 where not exists (
   select 1 from public.figure_types ft
    where ft.owner_id = x.owner_id and lower(ft.name) = lower(x.name)
 );

alter table public.figures add column figure_type_id uuid;

update public.figures f
   set figure_type_id = ft.id
  from public.figure_types ft
 where ft.owner_id = f.owner_id
   and lower(ft.name) = lower(left(btrim(f.figure_type), 40));

-- Composite key like every other child table: a figure can only use its owner's own types.
-- Deleting a type leaves its figures without one.
alter table public.figures
  add constraint figures_figure_type_id_owner_id_fkey
  foreign key (figure_type_id, owner_id) references public.figure_types (id, owner_id)
  on delete set null (figure_type_id);

create index figures_figure_type_idx on public.figures (figure_type_id);

alter table public.figures drop column figure_type;

-- New accounts: profile, "Topic" tag type, starter figure types.
create or replace function public.handle_new_user()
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
  insert into public.tag_types (owner_id, name, color, position)
  values (new.id, 'Topic', 'gray', 0);
  insert into public.figure_types (owner_id, name, position)
  select new.id, s.type_name, s.type_position from public.starter_figure_types() s;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Title, and search over it
-- ---------------------------------------------------------------------------

alter table public.figures
  add column title text not null default '' check (char_length(title) <= 200);

-- Generated columns can't be altered in place; dropping it drops figures_search_idx too.
-- search_papers (language sql, not atomic) resolves the column at call time.
alter table public.figures drop column search_tsv;
alter table public.figures
  add column search_tsv tsvector generated always as (
    to_tsvector('english', coalesce(label, '') || ' ' || title || ' ' || caption || ' ' || interpretation)
  ) stored;
create index figures_search_idx on public.figures using gin (search_tsv);

-- ---------------------------------------------------------------------------
-- 3. The cover is one of the paper's own figures
-- ---------------------------------------------------------------------------

update public.papers p
   set cover_figure_id = null
 where p.cover_figure_id is not null
   and not exists (
     select 1 from public.figures f where f.id = p.cover_figure_id and f.paper_id = p.id
   );

alter table public.figures add constraint figures_id_paper_id_key unique (id, paper_id);

alter table public.papers
  add constraint papers_cover_figure_paper_fkey
  foreign key (cover_figure_id, id) references public.figures (id, paper_id)
  on delete set null (cover_figure_id);

-- ---------------------------------------------------------------------------
-- 4. Length checks
-- ---------------------------------------------------------------------------

alter table public.figures
  add constraint figures_caption_length check (char_length(caption) <= 4000),
  add constraint figures_interpretation_length check (char_length(interpretation) <= 10000),
  add constraint figures_source_page_max check (source_page <= 10000),
  add constraint figures_capture_rect_shape check (capture_rect is null or jsonb_typeof(capture_rect) = 'object');
