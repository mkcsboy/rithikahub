-- Production check (December 2026).

-- Document copies moved to Cloudflare R2, where the nightly job deletes them after 45 days.
-- The old Supabase bucket still accepted uploads, and nothing would ever delete them there.
drop policy if exists ticket_documents_upload on storage.objects;

-- Same rules as before; the sign-in checks are now worked out once per query, not once per row.
alter policy profiles_read on public.profiles using (
  (select public.my_role()) is not null and (
    id = (select auth.uid()) or (select public.my_role()) = 'owner'
    or ((select public.my_role()) = 'branch_manager' and public.shares_branch(id))));

alter policy details_read on public.staff_details using (
  (select public.my_role()) is not null and (
    profile_id = (select auth.uid()) or (select public.my_role()) = 'owner'
    or ((select public.my_role()) = 'branch_manager' and public.shares_branch(profile_id))));

alter policy staff_branches_read on public.staff_branches using (
  (select public.my_role()) is not null and (
    profile_id = (select auth.uid()) or (select public.my_role()) = 'owner'
    or ((select public.my_role()) = 'branch_manager' and branch_id in (select public.my_branch_ids()))));

alter policy attendance_read on public.attendance using (
  (select public.my_role()) is not null and (
    profile_id = (select auth.uid()) or public.runs_branch(branch_id)));

-- A delivered, cancelled or rejected ticket is finished. Only a manager or the owner may reopen
-- it, with a reason: reopening a refunded ticket would put its revenue back into the totals.
create or replace function public.set_ticket_status(ticket uuid, new_status text, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare found public.tickets := public.my_ticket(ticket);
begin
  if new_status = found.status then
    raise exception 'the ticket already has this status';
  end if;
  if found.status in ('delivered', 'cancelled', 'rejected') then
    if public.my_role() = 'staff' then
      raise exception 'only a manager or the owner can reopen a finished ticket';
    end if;
    if btrim(coalesce(why, '')) = '' then
      raise exception 'a reason is required to reopen a finished ticket';
    end if;
  end if;
  if new_status = 'delivered' and public.ticket_paid(ticket) < found.charged_paise then
    raise exception 'collect the full amount before delivering';
  end if;
  if new_status in ('cancelled', 'rejected') and btrim(coalesce(why, '')) = '' then
    raise exception 'a reason is required';
  end if;
  update public.tickets set status = new_status, status_since = now() where id = ticket;
  insert into public.ticket_events (ticket_id, status, note, created_by)
    values (ticket, new_status, why, auth.uid());
end
$$;
