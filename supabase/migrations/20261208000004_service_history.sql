-- Managers must see who changed a service even when they cannot read that person's profile.
-- Returns the name only, and nothing to staff.
create function public.service_history()
returns table (id bigint, service_id uuid, field text, old_value text, new_value text,
               changed_at timestamptz, changed_by_name text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.service_id, l.field, l.old_value, l.new_value, l.changed_at, p.full_name
  from public.service_change_log l
  left join public.profiles p on p.id = l.changed_by
  where public.my_role() in ('branch_manager', 'owner')
  order by l.id desc
  limit 200
$$;

revoke execute on function public.service_history() from public, anon;
grant execute on function public.service_history() to authenticated, service_role;
