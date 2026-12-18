-- Notes editor: version-history policy that never loses a stored state (M2 review fixes)
--
-- 1. New version reasons:
--      'leave'        Back to entry: the session's last state, unless History already has it.
--      'overwritten'  The doc "Keep mine" replaced after a conflict (another tab or device's save).
--      'legacy'       Versions from before the editor existed (seed script, pre-M2 rows).
-- 2. save_note keeps the doc it replaces: a save that isn't an explicit restore / discard /
--    overwrite first snapshots the stored doc when the newest version is at least 5 minutes old
--    (or there is none) and the stored doc isn't already in it. So every stored state that lived
--    5 minutes or more is in History before it is overwritten, including the tail of a session
--    that ended without Done (tab closed, Back to entry while offline, …).
--    'auto' no longer snapshots the incoming doc: it is the live notes row, and the next save
--    after the 5-minute mark keeps it. 'done' and 'restore' still always snapshot the saved doc.
-- 3. Discard can snapshot the editor's current doc (which may hold edits not autosaved yet)
--    instead of the stored one: p_previous_doc / p_previous_word_count.
-- 4. discard_new_note(): Cancel on a paper that had no notes when the editor opened deletes the
--    notes row the session created, so the paper goes back to "No notes yet".

-- ---------------------------------------------------------------------------
-- Reasons
-- ---------------------------------------------------------------------------

alter table public.note_versions drop constraint note_versions_reason_check;
alter table public.note_versions
  add constraint note_versions_reason_check
  check (reason in ('auto', 'done', 'leave', 'restore', 'before_restore', 'discard', 'overwritten', 'legacy'));

-- Rows the 20261215000000 migration labelled 'done' although no editor existed: save_note always
-- records a word count and stamps versions with clock_timestamp() (microsecond precision), while
-- the seed script and earlier inserts wrote JavaScript timestamps (whole milliseconds) and no
-- word count.
update public.note_versions
   set reason = 'legacy'
 where reason = 'done'
   and (word_count is null or extract(microseconds from created_at)::bigint % 1000 = 0);

-- Inserts that don't say why (the seed script, direct inserts) aren't editor saves.
alter table public.note_versions alter column reason set default 'legacy';

-- ---------------------------------------------------------------------------
-- save_note
-- ---------------------------------------------------------------------------

-- Save a paper's notes. The caller (src/app/actions/notes.ts) validates the doc and derives
-- plain text, word count, sections and findings from it (src/lib/notes/derive.ts).
--
--   p_findings             [{node_id, label, title, summary, position, figure_ids: [figure uuid]}]
--   p_snapshot             why this save happens: 'auto' (autosave), 'done' (Done: always
--                          snapshots the saved doc), 'leave' (Back to entry: snapshots the saved
--                          doc unless the newest version already has it), 'restore' (always
--                          snapshots), or null.
--   p_snapshot_previous    first snapshot the doc being replaced, always: 'before_restore',
--                          'discard' or 'overwritten'.
--   p_previous_doc         with 'discard' only: the doc to keep instead of the stored one (the
--                          editor's current doc), with its word count in p_previous_word_count.
--
-- Without p_snapshot_previous, an 'auto' / 'done' / 'leave' save first keeps the stored doc as an
-- 'auto' version when the newest version is at least 5 minutes old (or none exists), the stored
-- doc differs from it, and the save actually changes the doc.
--
-- Retention: every non-auto version is kept; at most 100 'auto' versions per note (oldest dropped).
--
-- Errors: P0002 the paper doesn't exist (or isn't the caller's); RA409 the stored revision isn't
-- p_expected_revision (DETAIL carries the current revision); 22023 invalid arguments.
--
-- SECURITY INVOKER: RLS limits every statement to the caller's own rows, so another user's
-- paper id behaves exactly like a missing one.
drop function public.save_note(uuid, jsonb, integer, text, integer, jsonb, jsonb, text, text);

create function public.save_note(
  p_paper_id uuid,
  p_doc jsonb,
  p_expected_revision integer,
  p_plain_text text,
  p_word_count integer,
  p_sections_filled jsonb,
  p_findings jsonb,
  p_snapshot text default null,
  p_snapshot_previous text default null,
  p_previous_doc jsonb default null,
  p_previous_word_count integer default null
)
returns table (new_revision integer, saved_at timestamptz, snapshot_taken boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  auto_interval constant interval := interval '5 minutes';
  max_auto_versions constant integer := 100;
  current_note public.notes%rowtype;
  saved_note_id uuid;
  saved_revision integer;
  latest public.note_versions%rowtype;
  has_latest boolean;
  taken boolean := false;
  kept_previous boolean := false;
  kept_auto boolean := false;
begin
  if p_snapshot is not null and p_snapshot not in ('auto', 'done', 'leave', 'restore') then
    raise exception 'Unknown snapshot reason %', p_snapshot using errcode = '22023';
  end if;
  if p_snapshot_previous is not null and p_snapshot_previous not in ('before_restore', 'discard', 'overwritten') then
    raise exception 'Unknown snapshot reason %', p_snapshot_previous using errcode = '22023';
  end if;
  if p_doc ->> 'type' is distinct from 'doc' or jsonb_typeof(p_doc -> 'content') is distinct from 'array' then
    raise exception 'Not a notes document' using errcode = '22023';
  end if;
  -- The app caps documents at about 1 MB; this backstop covers direct RPC calls.
  if octet_length(p_doc::text) > 2000000 then
    raise exception 'The notes are too large' using errcode = '22023';
  end if;
  if p_previous_doc is not null then
    if p_snapshot_previous is distinct from 'discard' then
      raise exception 'A previous doc can only be kept when discarding' using errcode = '22023';
    end if;
    if p_previous_doc ->> 'type' is distinct from 'doc'
       or jsonb_typeof(p_previous_doc -> 'content') is distinct from 'array'
       or octet_length(p_previous_doc::text) > 2000000 then
      raise exception 'Not a notes document' using errcode = '22023';
    end if;
  end if;
  if jsonb_typeof(p_findings) is distinct from 'array' then
    raise exception 'Findings must be an array' using errcode = '22023';
  end if;

  -- Serialize saves of the same paper (two tabs, autosave racing Done). NO KEY UPDATE is the lock
  -- the notes_touch_paper trigger takes anyway, and it doesn't block inserts of child rows.
  perform 1 from public.papers p where p.id = p_paper_id for no key update;
  if not found then
    raise exception 'Paper not found' using errcode = 'P0002';
  end if;

  select * into current_note from public.notes n where n.paper_id = p_paper_id;

  if found then
    if current_note.revision <> p_expected_revision then
      raise exception 'The notes were changed somewhere else'
        using errcode = 'RA409', detail = current_note.revision::text;
    end if;

    if p_snapshot_previous is not null then
      insert into public.note_versions (note_id, doc, reason, word_count, created_at)
      values (
        current_note.id,
        coalesce(p_previous_doc, current_note.doc),
        p_snapshot_previous,
        case when p_previous_doc is null then current_note.word_count else p_previous_word_count end,
        clock_timestamp()
      );
      kept_previous := true;
    elsif p_snapshot in ('auto', 'done', 'leave') and current_note.doc is distinct from p_doc then
      -- Keep the doc being replaced if History doesn't have it and its snapshot is due.
      select * into latest
        from public.note_versions v
       where v.note_id = current_note.id
       order by v.created_at desc, v.id desc
       limit 1;
      has_latest := found;
      if not has_latest or (latest.created_at <= now() - auto_interval and latest.doc is distinct from current_note.doc) then
        insert into public.note_versions (note_id, doc, reason, word_count, created_at)
        values (current_note.id, current_note.doc, 'auto', current_note.word_count, clock_timestamp());
        kept_auto := true;
      end if;
    end if;

    update public.notes n
       set doc = p_doc,
           plain_text = p_plain_text,
           word_count = p_word_count,
           sections_filled = p_sections_filled,
           revision = n.revision + 1,
           last_edited_at = now()
     where n.id = current_note.id
    returning n.id, n.revision into saved_note_id, saved_revision;
  else
    if p_expected_revision <> 0 then
      raise exception 'The notes were changed somewhere else' using errcode = 'RA409', detail = '0';
    end if;
    -- Nothing to restore, discard or overwrite: the session never saved anything.
    if p_snapshot_previous is not null then
      return query select 0, now(), false;
      return;
    end if;

    insert into public.notes (paper_id, doc, plain_text, word_count, sections_filled, revision, last_edited_at)
    values (p_paper_id, p_doc, p_plain_text, p_word_count, p_sections_filled, 1, now())
    returning id, revision into saved_note_id, saved_revision;
  end if;

  -- Findings: one row per Finding block, keyed by the block's stable id.
  delete from public.findings f
   where f.paper_id = p_paper_id
     and not exists (select 1 from jsonb_array_elements(p_findings) e where e ->> 'node_id' = f.node_id);

  insert into public.findings (paper_id, node_id, label, title, summary, position)
  select distinct on (i.node_id) p_paper_id, i.node_id, i.label, coalesce(i.title, ''), coalesce(i.summary, ''), i.position
    from jsonb_to_recordset(p_findings) as i (node_id text, label text, title text, summary text, position integer)
   order by i.node_id, i.position
  on conflict (paper_id, node_id) do update
     set label = excluded.label,
         title = excluded.title,
         summary = excluded.summary,
         position = excluded.position
   where (public.findings.label, public.findings.title, public.findings.summary, public.findings.position)
         is distinct from (excluded.label, excluded.title, excluded.summary, excluded.position);

  -- Figure links: the doc is the source of truth. A figure belongs to the first finding (in
  -- document order) that lists it, or to none.
  update public.figures fig
     set finding_id = link.finding_id
    from (
      select f2.id as figure_id,
             (select fd.id
                from jsonb_to_recordset(p_findings) as i (node_id text, position integer, figure_ids jsonb)
                join public.findings fd on fd.paper_id = p_paper_id and fd.node_id = i.node_id
               where jsonb_typeof(i.figure_ids) = 'array' and i.figure_ids ? f2.id::text
               order by i.position
               limit 1) as finding_id
        from public.figures f2
       where f2.paper_id = p_paper_id
    ) link
   where fig.id = link.figure_id
     and fig.finding_id is distinct from link.finding_id;

  -- Snapshot of the saved doc.
  if p_snapshot in ('done', 'restore') then
    taken := true;
  elsif p_snapshot = 'leave' then
    select * into latest
      from public.note_versions v
     where v.note_id = saved_note_id
     order by v.created_at desc, v.id desc
     limit 1;
    taken := not found or latest.doc is distinct from p_doc;
  end if;

  if taken then
    insert into public.note_versions (note_id, doc, reason, word_count, created_at)
    values (saved_note_id, p_doc, p_snapshot, p_word_count, clock_timestamp());
  end if;

  if kept_auto then
    delete from public.note_versions v
     where v.id in (
       select old.id
         from public.note_versions old
        where old.note_id = saved_note_id and old.reason = 'auto'
        order by old.created_at desc, old.id desc
       offset max_auto_versions
     );
  end if;

  return query select saved_revision, now(), taken or kept_previous or kept_auto;
end;
$$;

revoke all on function public.save_note(uuid, jsonb, integer, text, integer, jsonb, jsonb, text, text, jsonb, integer)
  from public, anon;
grant execute on function public.save_note(uuid, jsonb, integer, text, integer, jsonb, jsonb, text, text, jsonb, integer)
  to authenticated;

-- ---------------------------------------------------------------------------
-- discard_new_note
-- ---------------------------------------------------------------------------

-- Cancel on a paper that had no notes when the editor opened: delete the notes row the session
-- created (its versions cascade with it) and its findings, so the paper is back to "No notes yet".
-- Refuses (RA409, DETAIL = current revision) if the stored revision isn't p_expected_revision,
-- i.e. another tab or device saved meanwhile. Does nothing if there is no notes row.
create function public.discard_new_note(p_paper_id uuid, p_expected_revision integer)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_note public.notes%rowtype;
begin
  perform 1 from public.papers p where p.id = p_paper_id for no key update;
  if not found then
    raise exception 'Paper not found' using errcode = 'P0002';
  end if;

  select * into current_note from public.notes n where n.paper_id = p_paper_id;
  if not found then
    return;
  end if;
  if current_note.revision <> p_expected_revision then
    raise exception 'The notes were changed somewhere else'
      using errcode = 'RA409', detail = current_note.revision::text;
  end if;

  delete from public.findings f where f.paper_id = p_paper_id;
  delete from public.notes n where n.id = current_note.id;
end;
$$;

revoke all on function public.discard_new_note(uuid, integer) from public, anon;
grant execute on function public.discard_new_note(uuid, integer) to authenticated;
