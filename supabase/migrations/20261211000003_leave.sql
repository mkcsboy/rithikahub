-- Step 4c: leave. Staff apply, the manager recommends, the owner decides.
-- One kind of leave; the same number of days for everyone each calendar year; none carried over.

create table public.leave_settings (
  one_row boolean primary key default true check (one_row),
  days_per_year integer not null check (days_per_year between 0 and 366)
);
insert into public.leave_settings (days_per_year) values (12);

create table public.leave_requests (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id),
  from_date date not null,
  to_date date not null,
  days integer not null check (days > 0), -- weekly offs and holidays are not counted
  reason text not null check (btrim(reason) <> ''),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  created_at timestamptz not null default now(),
  recommended boolean,
  recommended_by uuid references public.profiles (id),
  recommend_note text,
  decided_by uuid references public.profiles (id), -- approved, rejected or cancelled
  decided_at timestamptz,
  decision_note text,
  check (to_date >= from_date)
);
create index leave_requests_person on public.leave_requests (profile_id, from_date);

create function public.apply_leave(first_day date, last_day date, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  counted integer;
  taken integer;
begin
  if public.my_role() is null or public.my_role() = 'owner' then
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

create function public.recommend_leave(request bigint, yes boolean, note text) returns void
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  select profile_id into target from public.leave_requests where id = request and status = 'pending';
  if target is null or public.my_role() is distinct from 'branch_manager'
     or target = auth.uid() or not public.can_manage_staff(target) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.leave_requests set recommended = yes, recommended_by = auth.uid(), recommend_note = note
    where id = request;
end
$$;

create function public.decide_leave(request bigint, approve boolean, note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'owner' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not approve and btrim(coalesce(note, '')) = '' then
    raise exception 'a reason is required';
  end if;
  update public.leave_requests
    set status = case when approve then 'approved' else 'rejected' end,
        decided_by = auth.uid(), decided_at = now(), decision_note = note
    where id = request and status = 'pending';
  if not found then
    raise exception 'this request is already decided';
  end if;
end
$$;

-- Own request while pending, or approved but not started. The owner can cancel any.
create function public.cancel_leave(request bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.leave_requests
    set status = 'cancelled', decided_by = auth.uid(), decided_at = now()
    where id = request and status in ('pending', 'approved')
      and (public.my_role() = 'owner'
           or (public.my_role() is not null and profile_id = auth.uid()
               and (status = 'pending' or from_date > public.today())));
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end
$$;

-- Own requests; a manager also sees own-branch staff; the owner sees everyone.
create function public.leave_list()
returns table (id bigint, profile_id uuid, full_name text, from_date date, to_date date, days integer,
               reason text, status text, recommended boolean, recommended_by_name text, recommend_note text,
               decided_by_name text, decision_note text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.profile_id, p.full_name, l.from_date, l.to_date, l.days, l.reason, l.status,
         l.recommended, r.full_name, l.recommend_note, d.full_name, l.decision_note
  from public.leave_requests l
  join public.profiles p on p.id = l.profile_id
  left join public.profiles r on r.id = l.recommended_by
  left join public.profiles d on d.id = l.decided_by
  where public.my_role() is not null and (
    l.profile_id = auth.uid()
    or public.my_role() = 'owner'
    or (public.my_role() = 'branch_manager' and public.can_manage_staff(l.profile_id)))
  order by (l.status = 'pending') desc, l.from_date desc
  limit 200
$$;

-- The caller's own days this year.
create function public.my_leave_balance()
returns table (allowed integer, approved integer, pending integer)
language sql stable security definer set search_path = '' as $$
  select s.days_per_year,
         coalesce(sum(l.days) filter (where l.status = 'approved'), 0)::integer,
         coalesce(sum(l.days) filter (where l.status = 'pending'), 0)::integer
  from public.leave_settings s
  left join public.leave_requests l
    on l.profile_id = auth.uid() and extract(year from l.from_date) = extract(year from public.today())
  group by s.days_per_year
$$;

-- The daily view now shows approved leave. state: ..., on_leave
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
  join public.profiles p on p.id = sb.profile_id and p.role <> 'owner'
  left join public.staff_details d on d.profile_id = p.id
  left join public.attendance a on a.profile_id = p.id and a.work_date = attendance_day.day
  left join public.branches w on w.id = a.branch_id
  left join public.holidays h on h.day = attendance_day.day
  where sb.branch_id = branch and public.runs_branch(branch)
    -- a deactivated or not yet joined person appears only on days they have a record
    and (a.id is not null or (p.is_active and coalesce(d.joining_date <= attendance_day.day, true)))
  order by p.full_name
$$;

revoke all on public.leave_settings, public.leave_requests from anon, authenticated;
grant select, update (days_per_year) on public.leave_settings to authenticated;
grant all on public.leave_settings, public.leave_requests to service_role;
grant all on all sequences in schema public to service_role;

revoke execute on function public.apply_leave(date, date, text), public.recommend_leave(bigint, boolean, text),
  public.decide_leave(bigint, boolean, text), public.cancel_leave(bigint), public.leave_list(),
  public.my_leave_balance()
  from public, anon;
grant execute on function public.apply_leave(date, date, text), public.recommend_leave(bigint, boolean, text),
  public.decide_leave(bigint, boolean, text), public.cancel_leave(bigint), public.leave_list(),
  public.my_leave_balance()
  to authenticated, service_role;

alter table public.leave_settings enable row level security;
alter table public.leave_requests enable row level security;

create policy leave_settings_read on public.leave_settings for select to authenticated
  using (public.my_role() is not null);
create policy leave_settings_edit on public.leave_settings for update to authenticated
  using (public.my_role() = 'owner') with check (public.my_role() = 'owner');
