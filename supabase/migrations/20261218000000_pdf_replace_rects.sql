-- Replacing a paper's PDF (attach_pdf when it already has one) also clears its highlights' rects:
-- they were measured on the old file. The viewer finds each highlight again by its quote text and
-- saves the new position (anchoring doesn't bump the paper's "last modified").

create or replace function public.attach_pdf(
  p_paper_id uuid,
  p_path text,
  p_filename text,
  p_size_bytes bigint,
  p_page_count integer,
  p_source text,
  p_text_status text,
  p_pages jsonb
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_old text;
begin
  if p_path is null or split_part(p_path, '/', 1) <> (select auth.uid())::text
     or split_part(p_path, '/', 2) <> p_paper_id::text then
    raise exception 'PDF path must be under the owner and paper folder' using errcode = '22023';
  end if;
  if jsonb_typeof(p_pages) <> 'array' then
    raise exception 'p_pages must be an array' using errcode = '22023';
  end if;

  select pdf_path into v_old from public.papers where id = p_paper_id for update;
  if not found then
    raise exception 'paper not found' using errcode = 'P0002';
  end if;

  update public.papers
     set pdf_path = p_path,
         pdf_filename = p_filename,
         pdf_size_bytes = p_size_bytes,
         pdf_page_count = p_page_count,
         pdf_added_at = now(),
         pdf_source = p_source,
         pdf_text_status = p_text_status
   where id = p_paper_id;

  delete from public.paper_pages where paper_id = p_paper_id;
  insert into public.paper_pages (paper_id, page, text, headings)
  select p_paper_id,
         (item ->> 'page')::integer,
         coalesce(item ->> 'text', ''),
         coalesce(item -> 'headings', '[]'::jsonb)
    from jsonb_array_elements(p_pages) as item;

  if v_old is not null then
    update public.highlights set rects = '[]'::jsonb where paper_id = p_paper_id and rects <> '[]'::jsonb;
  end if;

  return v_old;
end;
$$;

revoke all on function public.attach_pdf(uuid, text, text, bigint, integer, text, text, jsonb) from public, anon;
grant execute on function public.attach_pdf(uuid, text, text, bigint, integer, text, text, jsonb) to authenticated;
