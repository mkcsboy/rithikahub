-- Step 4b: daily view, late rule, weekly off, holidays and corrections. REQUIREMENTS.md section 3.6.

alter table public.branches
  add column grace_minutes integer not null default 10 check (grace_minutes between 0 and 120);
-- 0 is Sunday
alter table public.staff_details add column weekly_off smallint check (weekly_off between 0 and 6);

create table public.holidays (
  day date primary key,
  name text not null check (btrim(name) <> '')
);

-- A corrected or hand-entered day has no distance.
alter table public.attendance alter column check_in_distance_m drop not null;

-- Every hand change keeps what was there before, who changed it, when and why.
create table public.attendance_corrections (
  id bigint generated always as identity primary key,
  attendance_id bigint not null references public.attendance (id),
  old_check_in timestamptz,
  old_check_out timestamptz,
  new_check_in timestamptz not null,
  new_check_out timestamptz,
  reason text not null check (btrim(reason) <> ''),
  corrected_by uuid not null references public.profiles (id),
  corrected_at timestamptz not null default now()
);
create index attendance_corrections_record on public.attendance_corrections (attendance_id);

create function public.set_weekly_off(target uuid, weekday smallint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'owner' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.staff_details set weekly_off = weekday where profile_id = target;
end
$$;

-- Manager for own-branch staff (never their own day), owner for anyone. Times are Indian time.
create function public.correct_attendance(
  target uuid, branch uuid, day date, time_in time, time_out time, reason text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  before public.attendance;
  came timestamptz := (day + time_in) at time zone 'Asia/Kolkata';
  went timestamptz := (day + time_out) at time zone 'Asia/Kolkata';
  record_id bigint;
begin
  select * into before from public.attendance where profile_id = target and work_date = day for update;
  if not public.runs_branch(branch)
     or (before.id is not null and not public.runs_branch(before.branch_id))
     or (target = auth.uid() and public.my_role() <> 'owner')
     or not exists (select 1 from public.staff_branches where profile_id = target and branch_id = branch) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if day > public.today() or came is null or came > now() or went > now() then
    raise exception 'a time in the future is not possible';
  end if;
  if went < came then
    raise exception 'check-out is before check-in';
  end if;
  if btrim(coalesce(reason, '')) = '' then
    raise exception 'a reason is required';
  end if;
  insert into public.attendance (profile_id, work_date, branch_id, check_in, check_out, check_out_branch_id)
    values (target, day, branch, came, went, case when went is not null then branch end)
    on conflict (profile_id, work_date) do update
      set check_in = excluded.check_in, check_out = excluded.check_out,
          check_out_branch_id = excluded.check_out_branch_id
    returning id into record_id;
  insert into public.attendance_corrections
      (attendance_id, old_check_in, old_check_out, new_check_in, new_check_out, reason, corrected_by)
    values (record_id, before.check_in, before.check_out, came, went, reason, auth.uid());
end
$$;

-- Everyone in a branch on one day. state: present, late, absent, weekly_off, holiday, not_yet
create function public.attendance_day(branch uuid, day date)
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

create function public.correction_list(branch uuid, day date)
returns table (id bigint, profile_id uuid, old_check_in timestamptz, old_check_out timestamptz,
               new_check_in timestamptz, new_check_out timestamptz, reason text,
               corrected_at timestamptz, corrected_by_name text)
language sql stable security definer set search_path = '' as $$
  select c.id, a.profile_id, c.old_check_in, c.old_check_out, c.new_check_in, c.new_check_out,
         c.reason, c.corrected_at, p.full_name
  from public.attendance_corrections c
  join public.attendance a on a.id = c.attendance_id
  join public.profiles p on p.id = c.corrected_by
  where a.work_date = day and public.runs_branch(branch)
    and exists (select 1 from public.staff_branches s where s.profile_id = a.profile_id and s.branch_id = branch)
  order by c.id desc
$$;

revoke all on public.holidays, public.attendance_corrections from anon, authenticated;
grant select, insert, delete on public.holidays to authenticated;
grant all on public.holidays, public.attendance_corrections to service_role;
grant all on all sequences in schema public to service_role;

revoke execute on function public.set_weekly_off(uuid, smallint),
  public.correct_attendance(uuid, uuid, date, time, time, text),
  public.attendance_day(uuid, date), public.correction_list(uuid, date)
  from public, anon;
grant execute on function public.set_weekly_off(uuid, smallint),
  public.correct_attendance(uuid, uuid, date, time, time, text),
  public.attendance_day(uuid, date), public.correction_list(uuid, date)
  to authenticated, service_role;

alter table public.holidays enable row level security;
alter table public.attendance_corrections enable row level security;

create policy holidays_read on public.holidays for select to authenticated using (public.my_role() is not null);
create policy holidays_add on public.holidays for insert to authenticated with check (public.my_role() = 'owner');
create policy holidays_remove on public.holidays for delete to authenticated using (public.my_role() = 'owner');
