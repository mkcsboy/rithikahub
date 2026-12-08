-- Step 4a: QR check-in and check-out. REQUIREMENTS.md section 3.6.
-- The database checks the code, the phone and the distance, and uses its own clock.

alter table public.branches
  add column latitude double precision check (latitude between -90 and 90),
  add column longitude double precision check (longitude between -180 and 180),
  add column radius_m integer not null default 100 check (radius_m between 20 and 1000);

-- The secret behind each branch's changing code. Nobody can read it.
create table public.branch_secrets (
  branch_id uuid primary key references public.branches (id),
  secret text not null default replace(gen_random_uuid()::text, '-', '')
);

-- One phone per person, and one person per phone.
create table public.registered_phones (
  profile_id uuid primary key references public.profiles (id),
  phone_token text not null unique,
  registered_at timestamptz not null default now()
);

create table public.phone_resets (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id),
  reset_by uuid not null references public.profiles (id),
  reset_at timestamptz not null default now()
);

create table public.attendance (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id),
  work_date date not null default public.today(),
  branch_id uuid not null references public.branches (id),
  check_in timestamptz not null default now(),
  check_in_distance_m integer not null,
  check_out timestamptz,
  check_out_branch_id uuid references public.branches (id),
  check_out_distance_m integer,
  unique (profile_id, work_date)
);
create index attendance_branch on public.attendance (branch_id, work_date);

-- The code for one 30-second window.
create function public.code_for(secret text, step bigint) returns text
language sql immutable set search_path = '' as $$
  select left(encode(sha256(convert_to(secret || ':' || step, 'UTF8')), 'hex'), 16)
$$;

-- What the shop screen shows now. Manager of the branch or owner.
create function public.branch_code(branch uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare found text;
begin
  if not public.runs_branch(branch) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.branch_secrets (branch_id) values (branch) on conflict (branch_id) do nothing;
  select secret into found from public.branch_secrets where branch_id = branch;
  return public.code_for(found, floor(extract(epoch from now()) / 30)::bigint);
end
$$;

create function public.metres_between(lat1 float8, lng1 float8, lat2 float8, lng2 float8) returns integer
language sql immutable set search_path = '' as $$
  select round(2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))))::integer
$$;

-- way: 'in' or 'out'. The code on screen and the one just before it are accepted.
create function public.mark_attendance(branch uuid, code text, way text, phone text, lat float8, lng float8)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  shop public.branches;
  key text;
  step bigint := floor(extract(epoch from now()) / 30)::bigint;
  owned text;
  far integer;
begin
  if not public.works_in(branch) or way not in ('in', 'out') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select secret into key from public.branch_secrets where branch_id = branch;
  if key is null or code is null or code not in (public.code_for(key, step), public.code_for(key, step - 1)) then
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

-- A new phone: the manager (for own-branch staff) or the owner clears the old one.
create function public.reset_phone(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.my_role() = 'owner'
          or (public.my_role() = 'branch_manager' and target <> auth.uid() and public.can_manage_staff(target))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.registered_phones where profile_id = target;
  insert into public.phone_resets (profile_id, reset_by) values (target, auth.uid());
end
$$;

revoke all on public.branch_secrets, public.registered_phones, public.phone_resets, public.attendance
  from anon, authenticated;
grant select on public.attendance to authenticated;
grant all on public.branch_secrets, public.registered_phones, public.phone_resets, public.attendance
  to service_role;
grant all on all sequences in schema public to service_role;

revoke execute on function public.code_for(text, bigint), public.branch_code(uuid),
  public.metres_between(float8, float8, float8, float8),
  public.mark_attendance(uuid, text, text, text, float8, float8), public.reset_phone(uuid)
  from public, anon, authenticated;
grant execute on function public.branch_code(uuid),
  public.mark_attendance(uuid, text, text, text, float8, float8), public.reset_phone(uuid)
  to authenticated, service_role;

alter table public.branch_secrets enable row level security;
alter table public.registered_phones enable row level security;
alter table public.phone_resets enable row level security;
alter table public.attendance enable row level security;

create policy attendance_read on public.attendance for select to authenticated using (
  public.my_role() is not null and (profile_id = auth.uid() or public.runs_branch(branch_id))
);
