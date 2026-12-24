-- "Paper details" and "Tags" are no longer sections of the notes (decided 2026-12-24). They were
-- headings marked `auto` whose content came from the paper's own fields, which the entry header and
-- the exports already show. This migration:
--
-- 1. removes them from the default entry template and from every profile's template;
-- 2. converts stored notes the same way src/lib/notes/legacy.ts (dropAutoSections) converts any
--    document it reads: an auto section with nothing written under it (only blank paragraphs) is
--    dropped; one with writing keeps its heading as an ordinary section. The section summaries
--    (sections_filled) follow.
--
-- note_versions are left as they were: the app converts a version when it is shown or restored.
-- The notes triggers are paused so that converting doesn't count as an edit (it would bump the
-- notes' and papers' modified times and reorder the Library).

-- 1. Templates -------------------------------------------------------------------------------

alter table public.profiles alter column template set default '[
  "Research question",
  "Hypothesis & objectives",
  "Methods",
  "Key findings",
  "Figures & images",
  "Interpretation",
  "Limitations",
  "Personal notes",
  "Related research"
]'::jsonb;

update public.profiles p
set template = coalesce(
  (
    select jsonb_agg(t.value order by t.ordinality)
    from jsonb_array_elements(p.template) with ordinality as t(value, ordinality)
    where jsonb_typeof(t.value) <> 'string'
       or lower(btrim(t.value #>> '{}')) not in ('paper details', 'tags')
  ),
  '[]'::jsonb
)
where exists (
  select 1
  from jsonb_array_elements(p.template) as t(value)
  where jsonb_typeof(t.value) = 'string' and lower(btrim(t.value #>> '{}')) in ('paper details', 'tags')
);

-- 2. Notes -----------------------------------------------------------------------------------

-- A paragraph holding nothing but whitespace text.
create function public._ra_is_blank_paragraph(node jsonb) returns boolean
language sql immutable
as $$
  select node->>'type' = 'paragraph'
    and not exists (
      select 1
      from jsonb_array_elements(case when jsonb_typeof(node->'content') = 'array' then node->'content' else '[]'::jsonb end) as c(value)
      where c.value->>'type' is distinct from 'text'
         or btrim(coalesce(c.value->>'text', ''), E' \t\n\r\u00a0') <> ''
    );
$$;

create function public._ra_is_section(node jsonb) returns boolean
language sql immutable
as $$
  select node->>'type' = 'heading' and node->'attrs'->>'level' = '2';
$$;

create function public._ra_drop_auto_sections(doc jsonb) returns jsonb
language plpgsql immutable
as $$
declare
  blocks jsonb := doc->'content';
  n int;
  result jsonb := '[]'::jsonb;
  i int := 0;
  j int;
  node jsonb;
  blank boolean;
begin
  if jsonb_typeof(blocks) is distinct from 'array' then
    return doc;
  end if;
  n := jsonb_array_length(blocks);
  while i < n loop
    node := blocks->i;
    if public._ra_is_section(node) and coalesce(node->'attrs'->>'auto', '') <> '' then
      j := i + 1;
      blank := true;
      while j < n and not public._ra_is_section(blocks->j) loop
        if not public._ra_is_blank_paragraph(blocks->j) then
          blank := false;
        end if;
        j := j + 1;
      end loop;
      if blank then
        i := j; -- drop the heading and its blank paragraphs
        continue;
      end if;
      result := result || jsonb_build_array(jsonb_set(node, '{attrs}', (node->'attrs') - 'auto'));
    else
      result := result || jsonb_build_array(node);
    end if;
    i := i + 1;
  end loop;
  return jsonb_set(doc, '{content}', result);
end;
$$;

alter table public.notes disable trigger notes_updated_at;
alter table public.notes disable trigger notes_touch_paper;

with converted as (
  select id, public._ra_drop_auto_sections(doc) as doc
  from public.notes
  where exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(doc->'content') = 'array' then doc->'content' else '[]'::jsonb end) as b(value)
    where coalesce(b.value->'attrs'->>'auto', '') <> ''
  )
)
update public.notes n
set
  doc = c.doc,
  -- Keep the summaries of the sections that remain, without their `auto` marker. (A former auto
  -- section that remains has writing under it, so it is filled either way.)
  sections_filled = coalesce(
    (
      select jsonb_agg(s.value - 'auto' order by s.ordinality)
      from jsonb_array_elements(
        case when jsonb_typeof(n.sections_filled) = 'array' then n.sections_filled else '[]'::jsonb end
      ) with ordinality as s(value, ordinality)
      where s.value->>'id' in (
        select h.value->'attrs'->>'id'
        from jsonb_array_elements(c.doc->'content') as h(value)
        where public._ra_is_section(h.value)
      )
    ),
    '[]'::jsonb
  )
from converted c
where n.id = c.id;

alter table public.notes enable trigger notes_updated_at;
alter table public.notes enable trigger notes_touch_paper;

drop function public._ra_drop_auto_sections(jsonb);
drop function public._ra_is_section(jsonb);
drop function public._ra_is_blank_paragraph(jsonb);
