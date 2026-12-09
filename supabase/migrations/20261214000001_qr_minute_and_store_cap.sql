-- 1. The shop code changes every 60 seconds (was 30). The one just before is still accepted,
--    so a code works for 60 to 120 seconds.
-- 2. The document store may never pass 9 GB, so it stays inside Cloudflare R2's free 10 GB.

create or replace function public.branch_code(branch uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare found text;
begin
  if not public.runs_branch(branch) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.branch_secrets (branch_id) values (branch) on conflict (branch_id) do nothing;
  select secret into found from public.branch_secrets where branch_id = branch;
  return public.code_for(found, floor(extract(epoch from now()) / 60)::bigint);
end
$$;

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

-- A copy's size is the number after "_" in its path; a path without one counts as the largest file.
create function public.copy_bytes(path text) returns bigint
language sql immutable set search_path = '' as $$
  select coalesce(substring(path from '_([0-9]+)\.[a-z]+$')::bigint, 8388608)
$$;

create function public.keep_store_small() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select coalesce(sum(public.copy_bytes(path)), 0) from public.ticket_files where deleted_at is null)
     + public.copy_bytes(new.path) > 9000000000 then
    raise exception 'the document store is full: tell the owner';
  end if;
  return new;
end
$$;

create trigger ticket_files_store_cap before insert on public.ticket_files
  for each row execute function public.keep_store_small();

revoke execute on function public.copy_bytes(text), public.keep_store_small() from public, anon, authenticated;
