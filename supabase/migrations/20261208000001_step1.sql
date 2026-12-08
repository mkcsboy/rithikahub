-- Step 1: logins, branches, staff profiles, services.
-- Rules come from REQUIREMENTS.md section 2. Nothing is deleted; rows are disabled.

create type public.user_role as enum ('staff', 'branch_manager', 'owner');

create table public.profiles (
  id uuid primary key references auth.users (id),
  full_name text not null check (btrim(full_name) <> ''),
  email text not null,
  phone text,
  role public.user_role not null default 'staff',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  code text not null unique check (code ~ '^[A-Z0-9]{2,6}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.staff_branches (
  profile_id uuid not null references public.profiles (id),
  branch_id uuid not null references public.branches (id),
  primary key (profile_id, branch_id)
);

create sequence public.staff_code_seq;

create table public.staff_details (
  profile_id uuid primary key references public.profiles (id),
  staff_code text not null unique
    default 'RH-' || lpad(nextval('public.staff_code_seq')::text, 4, '0'),
  photo_path text,
  emergency_contact_name text,
  emergency_contact_phone text,
  designation text,
  joining_date date,
  shift_start time,
  shift_end time
);

create table public.staff_salary (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id),
  salary_amount_paise bigint not null check (salary_amount_paise >= 0),
  effective_from date not null,
  notes text,
  created_at timestamptz not null default now()
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  category text not null check (btrim(category) <> ''),
  actual_cost_paise bigint check (actual_cost_paise >= 0),
  required_documents text[] not null default '{}',
  expected_days integer check (expected_days >= 0),
  renewal_period_months integer check (renewal_period_months > 0),
  is_active boolean not null default true,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  -- cost and days are optional only for counter items
  check (category = 'Counter' or (actual_cost_paise is not null and expected_days is not null))
);

create table public.service_change_log (
  id bigint generated always as identity primary key,
  service_id uuid not null references public.services (id),
  changed_by uuid references public.profiles (id),
  changed_at timestamptz not null default now(),
  field text not null,
  old_value text,
  new_value text
);

-- Helpers. SECURITY DEFINER so policies can read the tables without recursion.
-- A deactivated user gets no role and no branches, so every policy denies them.

create function public.my_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

create function public.my_branch_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select sb.branch_id
  from public.staff_branches sb
  join public.profiles p on p.id = sb.profile_id
  where sb.profile_id = auth.uid() and p.is_active
$$;

create function public.shares_branch(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff_branches
    where profile_id = target and branch_id in (select public.my_branch_ids())
  )
$$;

-- Who may change a person's basic details.
create function public.can_manage_staff(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    public.my_role() is not null and (
      target = auth.uid()
      or public.my_role() = 'owner'
      or (
        public.my_role() = 'branch_manager'
        and public.shares_branch(target)
        and exists (select 1 from public.profiles where id = target and role = 'staff')
      )
    ), false)
$$;

-- What colleagues may see of each other: name, designation, branch, photo.
create function public.branch_directory()
returns table (profile_id uuid, full_name text, designation text, photo_path text, branch_id uuid, branch_name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, d.designation, d.photo_path, b.id, b.name
  from public.staff_branches sb
  join public.profiles p on p.id = sb.profile_id and p.is_active
  join public.branches b on b.id = sb.branch_id
  left join public.staff_details d on d.profile_id = p.id
  where sb.branch_id in (select public.my_branch_ids())
  order by b.name, p.full_name
$$;

-- Basic details only. Email is the login and is changed by the server after can_manage_staff().
create function public.update_basic_details(
  target uuid, new_full_name text, new_phone text,
  new_emergency_name text, new_emergency_phone text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_staff(target) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.profiles set full_name = new_full_name, phone = new_phone where id = target;
  update public.staff_details
    set emergency_contact_name = new_emergency_name, emergency_contact_phone = new_emergency_phone
    where profile_id = target;
end
$$;

create function public.set_staff_photo(target uuid, new_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_staff(target) or split_part(new_path, '/', 1) <> target::text then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.staff_details set photo_path = new_path where profile_id = target;
end
$$;

-- Owner creates or edits a person in one transaction, after the auth user exists.
create function public.save_staff(
  target uuid, new_full_name text, new_email text, new_phone text, new_role public.user_role,
  new_designation text, new_joining_date date, new_shift_start time, new_shift_end time,
  new_branch_ids uuid[]
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'owner' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if target = auth.uid() and new_role <> 'owner' then
    raise exception 'you cannot remove your own owner role';
  end if;
  insert into public.profiles (id, full_name, email, phone, role)
    values (target, new_full_name, new_email, new_phone, new_role)
    on conflict (id) do update
      set full_name = excluded.full_name, phone = excluded.phone, role = excluded.role;
  insert into public.staff_details (profile_id) values (target) on conflict (profile_id) do nothing;
  update public.staff_details
    set designation = new_designation, joining_date = new_joining_date,
        shift_start = new_shift_start, shift_end = new_shift_end
    where profile_id = target;
  delete from public.staff_branches where profile_id = target;
  insert into public.staff_branches (profile_id, branch_id)
    select target, unnest(new_branch_ids);
end
$$;

create function public.set_staff_active(target uuid, active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'owner' or target = auth.uid() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.profiles set is_active = active where id = target;
end
$$;

-- Keep profiles.email equal to the login email.
create function public.sync_profile_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end
$$;

create trigger sync_profile_email after update of email on auth.users
  for each row execute function public.sync_profile_email();

-- Services: only the owner disables or enables; stamp and log every change.
create function public.stamp_service() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and public.my_role() is distinct from 'owner'
     and new.is_active is distinct from (case when tg_op = 'INSERT' then true else old.is_active end) then
    raise exception 'only the owner can disable or enable a service' using errcode = '42501';
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end
$$;

create trigger stamp_service before insert or update on public.services
  for each row execute function public.stamp_service();

create function public.log_service_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  before jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  after jsonb := to_jsonb(new);
  key text;
begin
  if tg_op = 'INSERT' then
    insert into public.service_change_log (service_id, changed_by, field, new_value)
      values (new.id, auth.uid(), 'created', new.name);
    return new;
  end if;
  foreach key in array array['name', 'category', 'actual_cost_paise', 'required_documents',
                             'expected_days', 'renewal_period_months', 'is_active'] loop
    if before -> key is distinct from after -> key then
      insert into public.service_change_log (service_id, changed_by, field, old_value, new_value)
        values (new.id, auth.uid(), key, before ->> key, after ->> key);
    end if;
  end loop;
  return new;
end
$$;

create trigger log_service_change after insert or update on public.services
  for each row execute function public.log_service_change();

-- Table privileges: start from nothing, then grant only what a screen needs.
revoke all on public.profiles, public.branches, public.staff_branches, public.staff_details,
  public.staff_salary, public.services, public.service_change_log from anon, authenticated;
revoke all on sequence public.staff_code_seq from anon, authenticated;

grant select on public.profiles, public.branches, public.staff_branches, public.staff_details,
  public.staff_salary, public.services, public.service_change_log to authenticated;
grant insert, update on public.branches, public.services to authenticated;
grant insert on public.staff_salary to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- The server (secret key) is trusted: it seeds data and manages logins.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter table public.profiles enable row level security;
alter table public.branches enable row level security;
alter table public.staff_branches enable row level security;
alter table public.staff_details enable row level security;
alter table public.staff_salary enable row level security;
alter table public.services enable row level security;
alter table public.service_change_log enable row level security;

create policy profiles_read on public.profiles for select to authenticated using (
  public.my_role() is not null and (
    id = auth.uid()
    or public.my_role() = 'owner'
    or (public.my_role() = 'branch_manager' and public.shares_branch(id))
  )
);

create policy details_read on public.staff_details for select to authenticated using (
  public.my_role() is not null and (
    profile_id = auth.uid()
    or public.my_role() = 'owner'
    or (public.my_role() = 'branch_manager' and public.shares_branch(profile_id))
  )
);

create policy staff_branches_read on public.staff_branches for select to authenticated using (
  public.my_role() is not null and (
    profile_id = auth.uid()
    or public.my_role() = 'owner'
    or (public.my_role() = 'branch_manager' and branch_id in (select public.my_branch_ids()))
  )
);

create policy branches_read on public.branches for select to authenticated using (
  public.my_role() = 'owner' or id in (select public.my_branch_ids())
);
create policy branches_add on public.branches for insert to authenticated
  with check (public.my_role() = 'owner');
create policy branches_edit on public.branches for update to authenticated
  using (public.my_role() = 'owner') with check (public.my_role() = 'owner');

create policy salary_read on public.staff_salary for select to authenticated
  using (public.my_role() = 'owner');
create policy salary_add on public.staff_salary for insert to authenticated
  with check (public.my_role() = 'owner');

create policy services_read on public.services for select to authenticated
  using (public.my_role() is not null);
create policy services_add on public.services for insert to authenticated
  with check (public.my_role() in ('branch_manager', 'owner'));
create policy services_edit on public.services for update to authenticated
  using (public.my_role() in ('branch_manager', 'owner'))
  with check (public.my_role() in ('branch_manager', 'owner'));

create policy service_log_read on public.service_change_log for select to authenticated
  using (public.my_role() in ('branch_manager', 'owner'));
