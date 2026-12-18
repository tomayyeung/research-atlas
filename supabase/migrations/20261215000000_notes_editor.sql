-- Notes editor (M2): revisions, version history and atomic saves
--
-- 1. notes.revision increments on every save from the editor. The editor sends the revision it
--    loaded; a mismatch means another tab or device saved in between, and the save is refused
--    as a conflict instead of silently overwriting. Revision 0 = never saved from the editor
--    (including notes created from the "Create notes" menu, and papers with no notes row yet).
-- 2. note_versions gains a reason (why the snapshot was taken) and the word count of its doc.
-- 3. findings gains the finding's title, so the table holds everything a Finding block says.
-- 4. save_note() does a whole save in one transaction: revision check, notes row with derived
--    fields, findings and figure links synced from the doc, and the snapshot policy.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

alter table public.notes
  add column revision integer not null default 0 check (revision >= 0);

-- Seeded and pre-M2 versions were taken when the notes were finished, so they count as "done".
alter table public.note_versions
  add column reason text not null default 'done'
    check (reason in ('auto', 'done', 'restore', 'before_restore', 'discard')),
  -- Null for versions saved before this migration whose doc no longer matches the notes.
  add column word_count integer check (word_count >= 0);

update public.note_versions v
   set word_count = n.word_count
  from public.notes n
 where n.id = v.note_id and n.doc = v.doc;

-- Retention trims auto snapshots per note, newest first.
create index note_versions_note_reason_idx on public.note_versions (note_id, reason, created_at desc);

alter table public.findings
  add column title text not null default '' check (char_length(title) <= 500);

update public.findings f
   set title = left(coalesce(block -> 'attrs' ->> 'title', ''), 500)
  from public.notes n
 cross join lateral jsonb_array_elements(n.doc -> 'content') as block
 where n.paper_id = f.paper_id
   and block ->> 'type' = 'finding'
   and block -> 'attrs' ->> 'id' = f.node_id;

-- ---------------------------------------------------------------------------
-- save_note
-- ---------------------------------------------------------------------------

-- Save a paper's notes. The caller (src/app/actions/notes.ts) validates the doc and derives
-- plain text, word count, sections and findings from it (src/lib/notes/derive.ts).
--
--   p_findings           [{node_id, label, title, summary, position, figure_ids: [figure uuid]}]
--   p_snapshot           snapshot the saved doc: 'auto' (only if the newest version is at least
--                        5 minutes old and differs), 'done' or 'restore' (always), or null.
--   p_snapshot_previous  first snapshot the doc being replaced: 'before_restore' or 'discard'.
--
-- Errors: P0002 the paper doesn't exist (or isn't the caller's); RA409 the stored revision isn't
-- p_expected_revision (DETAIL carries the current revision); 22023 invalid arguments.
--
-- SECURITY INVOKER: RLS limits every statement to the caller's own rows, so another user's
-- paper id behaves exactly like a missing one.
create function public.save_note(
  p_paper_id uuid,
  p_doc jsonb,
  p_expected_revision integer,
  p_plain_text text,
  p_word_count integer,
  p_sections_filled jsonb,
  p_findings jsonb,
  p_snapshot text default null,
  p_snapshot_previous text default null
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
  taken boolean := false;
begin
  if p_snapshot is not null and p_snapshot not in ('auto', 'done', 'restore') then
    raise exception 'Unknown snapshot reason %', p_snapshot using errcode = '22023';
  end if;
  if p_snapshot_previous is not null and p_snapshot_previous not in ('before_restore', 'discard') then
    raise exception 'Unknown snapshot reason %', p_snapshot_previous using errcode = '22023';
  end if;
  if p_doc ->> 'type' is distinct from 'doc' or jsonb_typeof(p_doc -> 'content') is distinct from 'array' then
    raise exception 'Not a notes document' using errcode = '22023';
  end if;
  -- The app caps documents at about 1 MB; this backstop covers direct RPC calls.
  if octet_length(p_doc::text) > 2000000 then
    raise exception 'The notes are too large' using errcode = '22023';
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
      values (current_note.id, current_note.doc, p_snapshot_previous, current_note.word_count, clock_timestamp());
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
    -- Nothing to restore or discard: the session never saved anything.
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

  -- Snapshot policy.
  if p_snapshot is not null then
    if p_snapshot = 'auto' then
      select * into latest
        from public.note_versions v
       where v.note_id = saved_note_id
       order by v.created_at desc, v.id desc
       limit 1;
      taken := not found or (latest.created_at <= now() - auto_interval and latest.doc is distinct from p_doc);
    else
      taken := true;
    end if;

    if taken then
      insert into public.note_versions (note_id, doc, reason, word_count, created_at)
      values (saved_note_id, p_doc, p_snapshot, p_word_count, clock_timestamp());
    end if;

    if taken and p_snapshot = 'auto' then
      delete from public.note_versions v
       where v.id in (
         select old.id
           from public.note_versions old
          where old.note_id = saved_note_id and old.reason = 'auto'
          order by old.created_at desc, old.id desc
         offset max_auto_versions
       );
    end if;
  end if;

  return query select saved_revision, now(), taken;
end;
$$;

revoke all on function public.save_note(uuid, jsonb, integer, text, integer, jsonb, jsonb, text, text) from public, anon;
grant execute on function public.save_note(uuid, jsonb, integer, text, integer, jsonb, jsonb, text, text) to authenticated;
