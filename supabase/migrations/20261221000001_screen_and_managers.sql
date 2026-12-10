-- 1. The shop's QR code works only while the shop screen is open. Opening or refreshing the
--    screen keeps it valid for 2 minutes; closing it (or leaving the page) stops it.
-- 2. Branch managers run the shop's portal: they do not mark attendance or apply for leave,
--    and they are not counted in the attendance lists. Only staff are.

alter table public.branch_secrets add column screen_until timestamptz;

create or replace function public.branch_code(branch uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare found text;
begin
  if not public.runs_branch(branch) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.branch_secrets (branch_id) values (branch) on conflict (branch_id) do nothing;
  -- the screen is open: its codes work for 2 minutes from now; every refresh renews this
  update public.branch_secrets set screen_until = now() + interval '2 minutes' where branch_id = branch
    returning secret into found;
  return public.code_for(found, floor(extract(epoch from now()) / 60)::bigint);
end
$$;

create function public.close_screen(branch uuid) returns void
language sql security definer set search_path = '' as $$
  update public.branch_secrets set screen_until = null
  where branch_id = close_screen.branch and public.runs_branch(close_screen.branch)
$$;
revoke execute on function public.close_screen(uuid) from public, anon;
grant execute on function public.close_screen(uuid) to authenticated;

create or replace function public.mark_attendance(branch uuid, code text, way text, phone text, lat float8, lng float8)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  shop public.branches;
  key text;
  step bigint := floor(extract(epoch from now()) / 60)::bigint;
  owned text;
  far integer;
begin
  -- only staff mark attendance; managers and owners do not
  if public.my_role() is distinct from 'staff' or not public.works_in(branch) or way not in ('in', 'out') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select secret into key from public.branch_secrets where branch_id = branch and screen_until > now();
  if key is null then
    raise exception 'the shop screen is closed: ask the manager to open it';
  end if;
  if code is null or code not in (public.code_for(key, step), public.code_for(key, step - 1)) then
    raise exception 'this code is old: scan the shop screen again';
  end if;
  select * into shop from public.branches where id = branch;
  if shop.latitude is null or shop.longitude is null then
    raise exception 'the owner has not set this shop''s location yet';
  end if;
  if lat is null or lng is null then
    raise exception 'allow location to check in';
  end if;
  far := public.metres_between(shop.latitude, shop.longitude, lat, lng);
  if far > shop.radius_m then
    raise exception 'you are % metres from the shop', far;
  end if;

  if coalesce(length(phone), 0) < 20 then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select phone_token into owned from public.registered_phones where profile_id = auth.uid();
  if owned is null then
    if exists (select 1 from public.registered_phones where phone_token = phone) then
      raise exception 'this phone is registered to someone else';
    end if;
    insert into public.registered_phones (profile_id, phone_token) values (auth.uid(), phone);
  elsif owned <> phone then
    raise exception 'use your registered phone, or ask your manager to reset it';
  end if;

  if way = 'in' then
    insert into public.attendance (profile_id, branch_id, check_in_distance_m)
      values (auth.uid(), branch, far)
      on conflict (profile_id, work_date) do nothing;
    if not found then
      raise exception 'you have already checked in today';
    end if;
  else
    update public.attendance
      set check_out = now(), check_out_branch_id = branch, check_out_distance_m = far
      where profile_id = auth.uid() and work_date = public.today() and check_out is null;
    if not found then
      raise exception 'there is no open check-in today';
    end if;
  end if;
end
$$;

create or replace function public.apply_leave(first_day date, last_day date, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  counted integer;
  taken integer;
begin
  if public.my_role() is distinct from 'staff' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if first_day is null or last_day < first_day then
    raise exception 'check the dates';
  end if;
  if extract(year from first_day) <> extract(year from last_day) then
    raise exception 'apply separately for each year';
  end if;
  if first_day < public.today() - 7 then
    raise exception 'leave can be applied for at most 7 days back';
  end if;
  if btrim(coalesce(why, '')) = '' then
    raise exception 'a reason is required';
  end if;
  -- one request at a time per person, so two cannot both slip under the balance
  perform 1 from public.profiles where id = auth.uid() for update;
  if exists (select 1 from public.leave_requests
             where profile_id = auth.uid() and status in ('pending', 'approved')
               and from_date <= last_day and to_date >= first_day) then
    raise exception 'you already have leave on these dates';
  end if;
  select count(*) into counted
    from generate_series(first_day::timestamp, last_day::timestamp, interval '1 day') as g(d)
    where not exists (select 1 from public.holidays h where h.day = g.d::date)
      and extract(dow from g.d) is distinct from
          (select weekly_off from public.staff_details where profile_id = auth.uid());
  if counted = 0 then
    raise exception 'these dates are all holidays or weekly offs';
  end if;
  select coalesce(sum(days), 0) into taken from public.leave_requests
    where profile_id = auth.uid() and status in ('pending', 'approved')
      and extract(year from from_date) = extract(year from first_day);
  if taken + counted > (select days_per_year from public.leave_settings) then
    raise exception 'not enough leave left';
  end if;
  insert into public.leave_requests (profile_id, from_date, to_date, days, reason)
    values (auth.uid(), first_day, last_day, counted, why);
end
$$;

create or replace function public.attendance_day(branch uuid, day date)
returns table (profile_id uuid, full_name text, check_in timestamptz, check_out timestamptz,
               at_branch text, state text, holiday text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, a.check_in, a.check_out, w.name,
    case
      when a.id is not null then
        case when d.shift_start is not null
                  and (a.check_in at time zone 'Asia/Kolkata')
                      >= attendance_day.day + d.shift_start + make_interval(mins => w.grace_minutes + 1)
             then 'late' else 'present' end
      when h.day is not null then 'holiday'
      when d.weekly_off = extract(dow from attendance_day.day) then 'weekly_off'
      when exists (select 1 from public.leave_requests l
                   where l.profile_id = p.id and l.status = 'approved'
                     and attendance_day.day between l.from_date and l.to_date) then 'on_leave'
      when attendance_day.day > public.today() then 'not_yet'
      -- today is not over: absent only once the shift has started and the grace has passed
      when attendance_day.day = public.today()
           and (d.shift_start is null
                or (now() at time zone 'Asia/Kolkata')
                   < attendance_day.day + d.shift_start + make_interval(mins => b.grace_minutes + 1)) then 'not_yet'
      else 'absent'
    end,
    h.name
  from public.staff_branches sb
  join public.branches b on b.id = sb.branch_id
  join public.profiles p on p.id = sb.profile_id and p.role = 'staff'
  left join public.staff_details d on d.profile_id = p.id
  left join public.attendance a on a.profile_id = p.id and a.work_date = attendance_day.day
  left join public.branches w on w.id = a.branch_id
  left join public.holidays h on h.day = attendance_day.day
  where sb.branch_id = branch and public.runs_branch(branch)
    -- a deactivated or not yet joined person appears only on days they have a record
    and (a.id is not null or (p.is_active and coalesce(d.joining_date <= attendance_day.day, true)))
  order by p.full_name
$$;
