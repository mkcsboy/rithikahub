-- Step 3b: customer document copies. REQUIREMENTS.md sections 3.3 and 4.
-- Nobody can read the bucket directly. Opening a file goes through open_file(), which logs
-- who looked, and then the server makes a link that lasts one minute.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ticket-documents', 'ticket-documents', false, 8388608,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

-- No copies are taken until the customer has agreed.
alter table public.tickets
  add column consent_at timestamptz,
  add column consent_by uuid references public.profiles (id);

create table public.ticket_files (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.tickets (id),
  document_id bigint references public.ticket_documents (id), -- the checklist item, if any
  path text not null unique,
  uploaded_by uuid not null references public.profiles (id),
  uploaded_at timestamptz not null default now(),
  removed_by uuid references public.profiles (id),
  removed_at timestamptz,
  remove_reason text
);
create index ticket_files_ticket on public.ticket_files (ticket_id);

create table public.file_views (
  id bigint generated always as identity primary key,
  file_id bigint not null references public.ticket_files (id),
  viewed_by uuid not null references public.profiles (id),
  viewed_at timestamptz not null default now()
);
create index file_views_file on public.file_views (file_id);

create function public.can_upload(ticket uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tickets
                 where id = ticket and consent_at is not null and public.works_in(branch_id))
$$;

create policy ticket_documents_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'ticket-documents' and public.can_upload(((storage.foldername(name))[1])::uuid)
);

create function public.record_consent(ticket uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare found public.tickets := public.my_ticket(ticket);
begin
  if found.consent_at is null then
    update public.tickets set consent_at = now(), consent_by = auth.uid() where id = ticket;
    insert into public.ticket_events (ticket_id, note, created_by)
      values (ticket, 'Customer agreed to document copies', auth.uid());
  end if;
end
$$;

create function public.add_ticket_file(ticket uuid, document bigint, file_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare found public.tickets := public.my_ticket(ticket);
begin
  if found.consent_at is null then
    raise exception 'record the customer''s consent first';
  end if;
  if split_part(file_path, '/', 1) <> ticket::text
     or (document is not null and not exists (
           select 1 from public.ticket_documents where id = document and ticket_id = ticket)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.ticket_files (ticket_id, document_id, path, uploaded_by)
    values (ticket, document, file_path, auth.uid());
  insert into public.ticket_events (ticket_id, note, created_by)
    values (ticket, 'Copy uploaded' ||
      coalesce(': ' || (select name from public.ticket_documents where id = document), ''), auth.uid());
  update public.ticket_documents set received_by = auth.uid(), received_at = now()
    where id = document and received_at is null;
end
$$;

create function public.open_file(file bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare found public.ticket_files;
begin
  select * into found from public.ticket_files where id = file and removed_at is null;
  if found.id is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform public.my_ticket(found.ticket_id);
  insert into public.file_views (file_id, viewed_by) values (file, auth.uid());
  return found.path;
end
$$;

-- A wrong upload is hidden: by whoever uploaded it within 24 hours, else the manager or owner.
create function public.remove_file(file bigint, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  found public.ticket_files;
  ticket public.tickets;
begin
  select * into found from public.ticket_files where id = file and removed_at is null;
  ticket := public.my_ticket(found.ticket_id);
  if not (public.runs_branch(ticket.branch_id)
          or (found.uploaded_by = auth.uid() and found.uploaded_at > now() - interval '24 hours')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if btrim(coalesce(reason, '')) = '' then
    raise exception 'a reason is required';
  end if;
  update public.ticket_files set removed_by = auth.uid(), removed_at = now(), remove_reason = reason
    where id = file;
  insert into public.ticket_events (ticket_id, note, created_by)
    values (found.ticket_id, 'Copy removed: ' || reason, auth.uid());
end
$$;

create function public.file_list(ticket uuid)
returns table (id bigint, document_name text, uploaded_at timestamptz, uploaded_by_name text)
language sql stable security definer set search_path = '' as $$
  select f.id, d.name, f.uploaded_at, p.full_name
  from public.ticket_files f
  join public.tickets t on t.id = f.ticket_id and public.works_in(t.branch_id)
  join public.profiles p on p.id = f.uploaded_by
  left join public.ticket_documents d on d.id = f.document_id
  where f.ticket_id = ticket and f.removed_at is null
  order by f.id
$$;

-- Who opened the copies: for the manager and owner.
create function public.file_view_log(ticket uuid)
returns table (id bigint, file_id bigint, viewed_at timestamptz, viewed_by_name text)
language sql stable security definer set search_path = '' as $$
  select v.id, v.file_id, v.viewed_at, p.full_name
  from public.file_views v
  join public.ticket_files f on f.id = v.file_id
  join public.tickets t on t.id = f.ticket_id and public.runs_branch(t.branch_id)
  join public.profiles p on p.id = v.viewed_by
  where f.ticket_id = ticket
  order by v.id desc
  limit 100
$$;

revoke all on public.ticket_files, public.file_views from anon, authenticated;
grant all on public.ticket_files, public.file_views to service_role;
grant all on all sequences in schema public to service_role;

revoke execute on function public.can_upload(uuid), public.record_consent(uuid),
  public.add_ticket_file(uuid, bigint, text), public.open_file(bigint), public.remove_file(bigint, text),
  public.file_list(uuid), public.file_view_log(uuid)
  from public, anon;
grant execute on function public.can_upload(uuid), public.record_consent(uuid),
  public.add_ticket_file(uuid, bigint, text), public.open_file(bigint), public.remove_file(bigint, text),
  public.file_list(uuid), public.file_view_log(uuid)
  to authenticated, service_role;

alter table public.ticket_files enable row level security;
alter table public.file_views enable row level security;
