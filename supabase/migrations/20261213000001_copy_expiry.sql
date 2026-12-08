-- Document copies are deleted 45 days after the work is finished (delivered, cancelled or rejected).
-- Only the file goes. The ticket, its history, who uploaded and who opened it are kept for ever.

alter table public.ticket_files add column deleted_at timestamptz;

-- What the nightly job must delete. A copy added after the work finished gets its own 45 days.
create function public.expired_copies() returns table (id bigint, path text)
language sql stable security definer set search_path = '' as $$
  select f.id, f.path
  from public.ticket_files f
  join public.tickets t on t.id = f.ticket_id
  where f.deleted_at is null
    and t.status in ('delivered', 'cancelled', 'rejected')
    and greatest(t.status_since, f.uploaded_at) < now() - interval '45 days'
  order by f.id
  limit 500
$$;

-- Called once the files are gone from the store.
create function public.copies_deleted(ids bigint[]) returns void
language sql security definer set search_path = '' as $$
  with gone as (
    update public.ticket_files set deleted_at = now()
    where id = any (ids) and deleted_at is null
    returning ticket_id
  )
  insert into public.ticket_events (ticket_id, note)
  select ticket_id, 'Copies deleted after 45 days: ' || count(*) from gone group by ticket_id
$$;

-- A deleted copy is no longer listed or opened.
create or replace function public.file_list(ticket uuid)
returns table (id bigint, document_name text, uploaded_at timestamptz, uploaded_by_name text)
language sql stable security definer set search_path = '' as $$
  select f.id, d.name, f.uploaded_at, p.full_name
  from public.ticket_files f
  join public.tickets t on t.id = f.ticket_id and public.works_in(t.branch_id)
  left join public.profiles p on p.id = f.uploaded_by
  left join public.ticket_documents d on d.id = f.document_id
  where f.ticket_id = ticket and f.removed_at is null and f.deleted_at is null
  order by f.id
$$;

create or replace function public.open_file(file bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare found public.ticket_files;
begin
  select * into found from public.ticket_files where id = file and removed_at is null and deleted_at is null;
  if found.id is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform public.my_ticket(found.ticket_id);
  insert into public.file_views (file_id, viewed_by) values (file, auth.uid());
  return found.path;
end
$$;

-- Only the server's nightly job may call these.
revoke execute on function public.expired_copies(), public.copies_deleted(bigint[])
  from public, anon, authenticated;
grant execute on function public.expired_copies(), public.copies_deleted(bigint[]) to service_role;
