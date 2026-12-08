-- Step 3c: private tracking link for customers. REQUIREMENTS.md section 3.4.
-- Customers have no login. Their page is built by the server, which alone may call the
-- track_* functions; visitors get no database access at all.

create table public.ticket_links (
  ticket_id uuid primary key references public.tickets (id),
  token text not null unique,
  expires_at timestamptz not null,
  created_by uuid not null references public.profiles (id)
);
revoke all on public.ticket_links from anon, authenticated;
grant all on public.ticket_links to service_role;
alter table public.ticket_links enable row level security;

-- A history line or a copy with no person is the customer's own.
alter table public.ticket_events alter column created_by drop not null;
alter table public.ticket_files alter column uploaded_by drop not null;

create or replace function public.ticket_history(ticket uuid)
returns table (id bigint, status text, note text, created_at timestamptz, created_by_name text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.status, e.note, e.created_at, p.full_name
  from public.ticket_events e
  join public.tickets t on t.id = e.ticket_id and public.works_in(t.branch_id)
  left join public.profiles p on p.id = e.created_by
  where e.ticket_id = ticket
  order by e.id desc
$$;

create or replace function public.file_list(ticket uuid)
returns table (id bigint, document_name text, uploaded_at timestamptz, uploaded_by_name text)
language sql stable security definer set search_path = '' as $$
  select f.id, d.name, f.uploaded_at, p.full_name
  from public.ticket_files f
  join public.tickets t on t.id = f.ticket_id and public.works_in(t.branch_id)
  left join public.profiles p on p.id = f.uploaded_by
  left join public.ticket_documents d on d.id = f.document_id
  where f.ticket_id = ticket and f.removed_at is null
  order by f.id
$$;

-- The branch's link for this ticket. A new one is made if asked for, or if the old one expired;
-- the old one then stops working. A link lasts 60 days.
create function public.share_ticket(ticket uuid, fresh boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare link text;
begin
  perform public.my_ticket(ticket);
  select token into link from public.ticket_links where ticket_id = ticket and expires_at > now();
  if link is null or fresh then
    link := replace(gen_random_uuid()::text, '-', '');
    insert into public.ticket_links (ticket_id, token, expires_at, created_by)
      values (ticket, link, now() + interval '60 days', auth.uid())
      on conflict (ticket_id) do update
        set token = excluded.token, expires_at = excluded.expires_at, created_by = excluded.created_by;
  end if;
  return link;
end
$$;

-- The link that works now, if any, without making one.
create function public.current_link(ticket uuid) returns text
language sql stable security definer set search_path = '' as $$
  select l.token from public.ticket_links l
  join public.tickets t on t.id = l.ticket_id and public.works_in(t.branch_id)
  where l.ticket_id = ticket and l.expires_at > now()
$$;

create function public.linked_ticket(link text) returns uuid
language sql stable security definer set search_path = '' as $$
  select ticket_id from public.ticket_links where token = link and expires_at > now()
$$;

-- What the customer sees: no staff names, no internal notes, no files, no service cost.
create function public.track_ticket(link text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'number', t.number,
    'branch', b.name,
    'service', s.name,
    'status', t.status,
    'due_date', t.due_date,
    'balance_paise', case when t.status in ('cancelled', 'rejected') then 0
                          else t.charged_paise - public.ticket_paid(t.id) end,
    'consented', t.consent_at is not null,
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name,
               'sent', exists (select 1 from public.ticket_files f
                               where f.document_id = d.id and f.removed_at is null)) order by d.id)
      from public.ticket_documents d where d.ticket_id = t.id and d.received_at is null), '[]'),
    'timeline', (
      select jsonb_agg(jsonb_build_object('status', e.status, 'at', e.created_at) order by e.id desc)
      from public.ticket_events e where e.ticket_id = t.id and e.status is not null))
  from public.tickets t
  join public.branches b on b.id = t.branch_id
  join public.services s on s.id = t.service_id
  where t.id = public.linked_ticket(link)
$$;

create function public.track_consent(link text) returns void
language sql security definer set search_path = '' as $$
  with agreed as (
    update public.tickets set consent_at = now()
    where id = public.linked_ticket(link) and consent_at is null
    returning id
  )
  insert into public.ticket_events (ticket_id, note) select id, 'Customer agreed to document copies' from agreed
$$;

-- May this link upload now? Returns the ticket, which names the storage folder.
-- At most 10 copies per ticket come from the customer.
create function public.track_can_upload(link text, document bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare found public.tickets;
begin
  select * into found from public.tickets where id = public.linked_ticket(link) for update;
  if found.id is null or found.consent_at is null or found.status in ('delivered', 'cancelled', 'rejected')
     or (document is not null and not exists (
           select 1 from public.ticket_documents where id = document and ticket_id = found.id)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if (select count(*) from public.ticket_files where ticket_id = found.id and uploaded_by is null) >= 10 then
    raise exception 'too many files: please bring the rest to the shop';
  end if;
  return found.id;
end
$$;

-- Records the customer's upload. Staff still check it before marking the document received.
create function public.track_add_file(link text, document bigint, file_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare found uuid := public.track_can_upload(link, document);
begin
  if split_part(file_path, '/', 1) <> found::text then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.ticket_files (ticket_id, document_id, path) values (found, document, file_path);
  insert into public.ticket_events (ticket_id, note) values (found, 'Copy uploaded by the customer' ||
    coalesce(': ' || (select name from public.ticket_documents where id = document), ''));
end
$$;

revoke execute on function public.share_ticket(uuid, boolean), public.current_link(uuid),
  public.linked_ticket(text), public.track_ticket(text), public.track_consent(text),
  public.track_can_upload(text, bigint), public.track_add_file(text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.share_ticket(uuid, boolean), public.current_link(uuid) to authenticated;
grant execute on function public.share_ticket(uuid, boolean), public.current_link(uuid),
  public.linked_ticket(text), public.track_ticket(text), public.track_consent(text),
  public.track_can_upload(text, bigint), public.track_add_file(text, bigint, text)
  to service_role;
