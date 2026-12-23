-- Reorder the caller's figure types in one statement (the Manage figure types dialog), so the
-- stored order is never a mix of two quick reorders. Ids that aren't the caller's own types are
-- ignored (RLS); deleted ones aren't brought back.
create function public.reorder_figure_types(p_ids uuid[])
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.figure_types ft
     set position = o.ord - 1
    from unnest(p_ids) with ordinality as o (id, ord)
   where ft.id = o.id
     and ft.position is distinct from o.ord - 1;
$$;

revoke all on function public.reorder_figure_types(uuid[]) from public, anon;
grant execute on function public.reorder_figure_types(uuid[]) to authenticated;
