-- Staff performance (REQUIREMENTS.md 3.1): tickets handled, pending and overdue, and cash
-- mismatches on days the person closed (last 30 days). For the owner, and a manager for own-branch
-- staff; a manager's figures cover only the branches they run. Anyone else gets nothing.
create function public.staff_performance(target uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.my_role() = 'owner'
              or (public.my_role() = 'branch_manager' and target <> auth.uid() and public.can_manage_staff(target))
  then (
    -- pending and overdue mean the same as in the ticket lists
    select jsonb_build_object(
      'handled', count(*) filter (where status not in ('cancelled', 'rejected')),
      'pending', count(*) filter (where status not in ('delivered', 'cancelled', 'rejected')),
      'overdue', count(*) filter (where status not in ('ready', 'delivered', 'cancelled', 'rejected')
                                    and due_date < public.today()),
      'mismatches', (
        -- only the latest closing of a branch and day counts
        select coalesce(jsonb_agg(jsonb_build_object(
                 'branch', b.name, 'branch_id', c.branch_id, 'date', c.business_date,
                 'difference', c.counted_paise - c.expected_paise) order by c.business_date desc, b.name), '[]'::jsonb)
        from (
          select distinct on (branch_id, business_date) * from public.day_closings
          where business_date >= public.today() - 30 and public.runs_branch(branch_id)
          order by branch_id, business_date, id desc
        ) c
        join public.branches b on b.id = c.branch_id
        where c.closed_by = target and c.counted_paise <> c.expected_paise))
    from public.tickets
    where handled_by = target and public.runs_branch(branch_id)
  ) end
$$;

revoke execute on function public.staff_performance(uuid) from public, anon;
grant execute on function public.staff_performance(uuid) to authenticated, service_role;
