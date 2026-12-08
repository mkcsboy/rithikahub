-- Editing a person used up a staff code: the column default ran even when no row was inserted.
create or replace function public.save_staff(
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
  if not exists (select 1 from public.staff_details where profile_id = target) then
    insert into public.staff_details (profile_id) values (target);
  end if;
  update public.staff_details
    set designation = new_designation, joining_date = new_joining_date,
        shift_start = new_shift_start, shift_end = new_shift_end
    where profile_id = target;
  delete from public.staff_branches where profile_id = target;
  insert into public.staff_branches (profile_id, branch_id)
    select target, unnest(new_branch_ids);
end
$$;
