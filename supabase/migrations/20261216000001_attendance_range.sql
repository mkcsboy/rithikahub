-- Attendance for a run of days in one call, for the 14-day heat-map.
-- It reuses attendance_day, so the rules (late, absent, leave, holiday) and the access check stay in one place.
create function public.attendance_range(branch uuid, first_day date, last_day date)
returns table (day date, profile_id uuid, full_name text, state text)
language sql stable security definer set search_path = '' as $$
  select g.d::date, r.profile_id, r.full_name, r.state
  from generate_series(first_day, last_day, interval '1 day') as g(d)
  cross join lateral public.attendance_day(branch, g.d::date) as r
  where last_day - first_day between 0 and 61
  order by r.full_name, g.d
$$;

revoke execute on function public.attendance_range(uuid, date, date) from public, anon;
grant execute on function public.attendance_range(uuid, date, date) to authenticated, service_role;
