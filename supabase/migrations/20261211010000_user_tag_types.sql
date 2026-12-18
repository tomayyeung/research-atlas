-- User-defined tag types
--
-- Tag types used to be a fixed enum (topic, gene, pathway, organism, technique). Each user now
-- owns their own list: new accounts start with a single "Topic" type and create the rest from
-- the tag editor. A type has a name and one of the design system's tag colors.
--
-- Existing data carries over: every user gets "Topic", plus one type for each old enum value
-- they had tags in, with the color that value had before.

create type public.tag_color as enum ('gray', 'blue', 'amber', 'violet', 'teal');

create table public.tag_types (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  color public.tag_color not null default 'gray',
  -- Display order (tag chips, filter groups, the type menu). New types go last.
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create unique index tag_types_owner_name_key on public.tag_types (owner_id, lower(name));

create trigger tag_types_updated_at before update on public.tag_types
  for each row execute function public.set_updated_at();

alter table public.tag_types enable row level security;

create policy "tag_types: owner" on public.tag_types
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on table public.tag_types from anon;

-- ---------------------------------------------------------------------------
-- Carry existing tags over
-- ---------------------------------------------------------------------------

insert into public.tag_types (owner_id, name, color, position)
select u.id, 'Topic', 'gray', 0
  from auth.users u;

insert into public.tag_types (owner_id, name, color, position)
select distinct t.owner_id, v.name, v.color::public.tag_color, v.position
  from public.tags t
  join (values
    ('gene', 'Gene', 'blue', 1),
    ('pathway', 'Pathway', 'amber', 2),
    ('organism', 'Organism', 'violet', 3),
    ('technique', 'Technique', 'teal', 4)
  ) as v (old_type, name, color, position) on v.old_type = t.type::text;

alter table public.tags add column type_id uuid;

update public.tags t
   set type_id = tt.id
  from public.tag_types tt
 where tt.owner_id = t.owner_id
   and tt.name = initcap(t.type::text);

alter table public.tags alter column type_id set not null;

-- Composite key, like every other child table: a tag can only use its owner's own types.
alter table public.tags
  add constraint tags_type_id_owner_id_fkey
  foreign key (type_id, owner_id) references public.tag_types (id, owner_id) on delete cascade;

drop index public.tags_owner_type_name_key;
alter table public.tags drop column type;
drop type public.tag_type;

create unique index tags_owner_type_name_key on public.tags (owner_id, type_id, lower(name));

-- ---------------------------------------------------------------------------
-- New accounts start with "Topic"
-- ---------------------------------------------------------------------------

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
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Deleting a type
-- ---------------------------------------------------------------------------

-- Delete one of the caller's tag types. Its tags either move to another of their types
-- (merging into a tag of the same name there, if one exists) or are deleted with it.
-- SECURITY INVOKER: RLS limits every statement to the caller's own rows.
create function public.delete_tag_type(tag_type_id uuid, move_to uuid default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (select 1 from public.tag_types tt where tt.id = tag_type_id) then
    raise exception 'Tag type not found' using errcode = 'P0002';
  end if;

  if (select count(*) from public.tag_types) <= 1 then
    raise exception 'You need at least one tag type' using errcode = 'P0001';
  end if;

  if move_to is not null then
    if move_to = tag_type_id or not exists (select 1 from public.tag_types tt where tt.id = move_to) then
      raise exception 'Choose another tag type to move the tags to' using errcode = '22023';
    end if;

    -- Papers tagged "X" in the old type get the existing "X" in the new type...
    insert into public.paper_tags (paper_id, tag_id, owner_id)
    select pt.paper_id, target.id, pt.owner_id
      from public.paper_tags pt
      join public.tags src on src.id = pt.tag_id and src.type_id = tag_type_id
      join public.tags target on target.type_id = move_to and lower(target.name) = lower(src.name)
    on conflict do nothing;

    -- ...and the duplicate goes away (its paper_tags rows cascade).
    delete from public.tags src
     using public.tags target
     where src.type_id = tag_type_id
       and target.type_id = move_to
       and lower(target.name) = lower(src.name);

    update public.tags t set type_id = move_to where t.type_id = tag_type_id;
  end if;

  delete from public.tag_types tt where tt.id = tag_type_id;
end;
$$;

revoke all on function public.delete_tag_type(uuid, uuid) from public, anon;
grant execute on function public.delete_tag_type(uuid, uuid) to authenticated;
