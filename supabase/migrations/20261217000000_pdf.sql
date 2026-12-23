-- M3: PDFs. File metadata on papers, extracted page text (for "Search text" in the editor and
-- section labels for new highlights), atomic attach/remove, and highlight rect anchoring that
-- doesn't count as an edit.

-- ---------------------------------------------------------------------------
-- papers: PDF metadata (the file itself lives in the private "pdfs" bucket at pdf_path)
-- ---------------------------------------------------------------------------

alter table public.papers
  add column pdf_filename text check (char_length(pdf_filename) <= 300),
  add column pdf_size_bytes bigint check (pdf_size_bytes between 1 and 52428800),
  add column pdf_page_count integer check (pdf_page_count between 1 and 10000),
  add column pdf_added_at timestamptz,
  -- 'upload' or 'open_access' (fetched from arXiv / Unpaywall)
  add column pdf_source text check (pdf_source in ('upload', 'open_access')),
  -- ready: text extracted; empty: no selectable text (a scan); failed: extraction failed
  add column pdf_text_status text check (pdf_text_status in ('ready', 'empty', 'failed'));

-- ---------------------------------------------------------------------------
-- paper_pages: text of each PDF page, extracted once when the PDF is attached
-- ---------------------------------------------------------------------------

create table public.paper_pages (
  paper_id uuid not null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  page integer not null check (page between 1 and 10000),
  text text not null default '' check (char_length(text) <= 200000),
  -- Section headings found on the page: [{label, x, y}] with x/y normalized to 0..1 from the
  -- top-left. New highlights take the label of the last heading before them.
  headings jsonb not null default '[]'::jsonb check (jsonb_typeof(headings) = 'array'),
  primary key (paper_id, page),
  foreign key (paper_id, owner_id) references public.papers (id, owner_id) on delete cascade
);

alter table public.paper_pages enable row level security;

create policy "paper_pages: owner" on public.paper_pages
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on table public.paper_pages from anon;

-- ---------------------------------------------------------------------------
-- attach_pdf: point the paper at a newly stored PDF and replace its page text in one transaction.
-- Returns the previous pdf_path (or null) so the caller can delete the old file.
-- SECURITY INVOKER: RLS applies, so only the owner's paper can be changed.
-- ---------------------------------------------------------------------------

create function public.attach_pdf(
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

  return v_old;
end;
$$;

revoke all on function public.attach_pdf(uuid, text, text, bigint, integer, text, text, jsonb) from public, anon;
grant execute on function public.attach_pdf(uuid, text, text, bigint, integer, text, text, jsonb) to authenticated;

-- Detach the PDF (highlights are kept: they are quotes with page numbers). Returns the old path.
create function public.detach_pdf(p_paper_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_old text;
begin
  select pdf_path into v_old from public.papers where id = p_paper_id for update;
  if not found then
    raise exception 'paper not found' using errcode = 'P0002';
  end if;

  update public.papers
     set pdf_path = null, pdf_filename = null, pdf_size_bytes = null, pdf_page_count = null,
         pdf_added_at = null, pdf_source = null, pdf_text_status = null
   where id = p_paper_id;
  delete from public.paper_pages where paper_id = p_paper_id;

  return v_old;
end;
$$;

revoke all on function public.detach_pdf(uuid) from public, anon;
grant execute on function public.detach_pdf(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- search_paper_text: pages of one paper whose text contains the query (case-insensitive,
-- literal match; no LIKE wildcards). Returns the page text so the server can cut snippets.
-- ---------------------------------------------------------------------------

create function public.search_paper_text(p_paper_id uuid, p_query text)
returns table (page integer, text text)
language sql
stable
security invoker
set search_path = ''
as $$
  select pp.page, pp.text
    from public.paper_pages pp
   where pp.paper_id = p_paper_id
     and char_length(trim(p_query)) between 2 and 200
     and strpos(lower(pp.text), lower(trim(p_query))) > 0
   order by pp.page
   limit 200;
$$;

revoke all on function public.search_paper_text(uuid, text) from public, anon;
grant execute on function public.search_paper_text(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- highlights: anchoring rects for a highlight saved without them (e.g. found by its quote text
-- when the viewer first shows the page) is housekeeping, not an edit. Only changes to what the
-- user sees bump the paper's "last modified".
-- ---------------------------------------------------------------------------

drop trigger highlights_touch_paper on public.highlights;
create trigger highlights_touch_paper_insert_delete after insert or delete on public.highlights
  for each row execute function public.touch_paper_modified();
create trigger highlights_touch_paper_update after update of page, quote, note, section_label on public.highlights
  for each row execute function public.touch_paper_modified();
