-- Fixes from review of the user tag types migration
--
-- 1. delete_tag_type checked "at least one type left" without a lock, so two deletes running at
--    the same time for the same user could both pass and leave the account with no types. It now
--    locks the caller's tag type rows first, so concurrent calls run one after the other.
-- 2. Finding a tag by name went through PostgREST's ilike, where "*" is a wildcard that can't be
--    escaped (allele names such as CYP2D6*4 matched other tags). ensure_tag compares with
--    lower(name) = lower(...), exactly like the unique index, and creates the tag if needed in the
--    same call, so two tabs adding the same tag can't race either.

create or replace function public.delete_tag_type(tag_type_id uuid, move_to uuid default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Serialize with any other delete for this user (RLS limits the lock to their own rows).
  perform 1 from public.tag_types for update;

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

-- The caller's tag of this type with this name (ignoring case), created if it doesn't exist.
-- The name must already be normalized (trimmed, single spaces); the table's checks enforce it.
-- Another user's type id fails the composite foreign key (23503).
create function public.ensure_tag(tag_type_id uuid, tag_name text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  result uuid;
begin
  select t.id into result
    from public.tags t
   where t.type_id = tag_type_id and lower(t.name) = lower(tag_name);
  if found then
    return result;
  end if;

  insert into public.tags (name, type_id)
  values (tag_name, tag_type_id)
  on conflict (owner_id, type_id, lower(name)) do nothing
  returning id into result;

  if result is null then
    -- Created by a concurrent call between the lookup and the insert.
    select t.id into result
      from public.tags t
     where t.type_id = tag_type_id and lower(t.name) = lower(tag_name);
  end if;
  return result;
end;
$$;

revoke all on function public.ensure_tag(uuid, text) from public, anon;
grant execute on function public.ensure_tag(uuid, text) to authenticated;
