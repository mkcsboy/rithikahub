-- Step 3a: customers, tickets and ticket money. REQUIREMENTS.md sections 3.3 and 3.5.
-- All writes go through functions, so the money and status rules cannot be skipped.

-- Which services are quick day-book sales and which open a ticket. The owner decides.
alter table public.services add column needs_ticket boolean;
alter table public.services disable trigger user;
update public.services set needs_ticket = (category <> 'Counter');
alter table public.services enable trigger user;
alter table public.services alter column needs_ticket set not null;
alter table public.services
  add check (not needs_ticket or (actual_cost_paise is not null and expected_days is not null));

create or replace function public.stamp_service() returns trigger
language plpgsql security definer set search_path = '' as $$
declare usual boolean := new.category <> 'Counter';
begin
  if auth.uid() is not null and public.my_role() is distinct from 'owner' then
    if new.is_active is distinct from (case when tg_op = 'INSERT' then true else old.is_active end) then
      raise exception 'only the owner can disable or enable a service' using errcode = '42501';
    end if;
    if coalesce(new.needs_ticket, usual) is distinct from
       (case when tg_op = 'INSERT' then usual else old.needs_ticket end) then
      raise exception 'only the owner can choose which services need a ticket' using errcode = '42501';
    end if;
  end if;
  new.needs_ticket := coalesce(new.needs_ticket, usual);
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end
$$;

create or replace function public.log_service_change() returns trigger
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
                             'expected_days', 'renewal_period_months', 'is_active', 'needs_ticket'] loop
    if before -> key is distinct from after -> key then
      insert into public.service_change_log (service_id, changed_by, field, old_value, new_value)
        values (new.id, auth.uid(), key, before ->> key, after ->> key);
    end if;
  end loop;
  return new;
end
$$;

-- One customer list for all branches, found by mobile number.
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  mobile text not null unique check (mobile ~ '^[0-9]{10}$'),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.ticket_counters (
  branch_id uuid primary key references public.branches (id),
  last_number integer not null
);

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  branch_id uuid not null references public.branches (id),
  customer_id uuid not null references public.customers (id),
  service_id uuid not null references public.services (id),
  charged_paise bigint not null check (charged_paise >= 0),
  cost_paise bigint not null check (cost_paise >= 0), -- the service cost when the ticket was made
  status text not null default 'new' check (status in
    ('new', 'documents_pending', 'in_progress', 'submitted', 'ready', 'delivered', 'cancelled', 'rejected')),
  status_since timestamptz not null default now(),
  due_date date not null,
  handled_by uuid not null references public.profiles (id),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index tickets_branch on public.tickets (branch_id, status);
create index tickets_customer on public.tickets (customer_id);

create table public.ticket_documents (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.tickets (id),
  name text not null,
  received_by uuid references public.profiles (id),
  received_at timestamptz
);
create index ticket_documents_ticket on public.ticket_documents (ticket_id);

-- History: status changes, takeovers and notes.
create table public.ticket_events (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.tickets (id),
  status text,
  note text,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index ticket_events_ticket on public.ticket_events (ticket_id);

-- Ticket money lives in the day book, so it reaches the day's closing like any other entry.
alter table public.entries add column ticket_id uuid references public.tickets (id);
alter table public.entries drop constraint entries_kind_check;
alter table public.entries add constraint entries_kind_check check (kind in
  ('sale', 'money_transfer', 'aeps_cash', 'qr_cash', 'recharge', 'expense', 'top_up', 'handover',
   'ticket_payment', 'refund'));
alter table public.entries add check ((kind in ('ticket_payment', 'refund')) = (ticket_id is not null));
create index entries_ticket on public.entries (ticket_id) where ticket_id is not null;

alter table public.entries
  alter column cash_paise set expression as (
    case
      when kind in ('sale', 'recharge', 'ticket_payment') then case when pay_mode = 'cash' then amount_paise else 0 end
      when kind = 'money_transfer' then
        case when pay_mode = 'cash' then amount_paise else 0 end
        + case when charge_mode = 'cash' then charge_paise else 0 end
      when kind in ('aeps_cash', 'qr_cash') then
        case when pay_mode = 'cash' then charge_paise else 0 end - amount_paise
      when kind = 'refund' then case when pay_mode = 'cash' then -amount_paise else 0 end
      else -amount_paise
    end),
  alter column qr_paise set expression as (
    case
      when kind in ('sale', 'recharge', 'ticket_payment') then case when pay_mode = 'qr' then amount_paise else 0 end
      when kind = 'money_transfer' then
        case when pay_mode = 'qr' then amount_paise else 0 end
        + case when charge_mode = 'qr' then charge_paise else 0 end
      when kind in ('aeps_cash', 'qr_cash') then case when pay_mode = 'qr' then charge_paise else 0 end
      when kind = 'refund' then case when pay_mode = 'qr' then -amount_paise else 0 end
      else 0
    end);
-- income_paise stays 0 for ticket money: a ticket's revenue is charged minus cost, kept on the ticket.

-- A service that needs a ticket cannot also be sold as a quick sale (the money would count twice).
create function public.check_quick_sale() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.services where id = new.service_id and needs_ticket) then
    raise exception 'this service needs a ticket';
  end if;
  return new;
end
$$;
create trigger check_quick_sale before insert on public.entries
  for each row when (new.kind = 'sale') execute function public.check_quick_sale();

-- Money received for a ticket, after refunds.
create function public.ticket_paid(ticket uuid) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(case when kind = 'refund' then -amount_paise else amount_paise end), 0)::bigint
  from public.entries where ticket_id = ticket and cancelled_at is null
$$;

-- The ticket, locked, if the caller works in its branch.
create function public.my_ticket(ticket uuid) returns public.tickets
language plpgsql security definer set search_path = '' as $$
declare found public.tickets;
begin
  select * into found from public.tickets where id = ticket for update;
  if found.id is null or not public.works_in(found.branch_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return found;
end
$$;

create function public.pay_ticket(ticket uuid, amount bigint, mode text) returns void
language plpgsql security definer set search_path = '' as $$
declare found public.tickets := public.my_ticket(ticket);
begin
  if found.status in ('cancelled', 'rejected') then
    raise exception 'this ticket is closed';
  end if;
  if amount > found.charged_paise - public.ticket_paid(ticket) then
    raise exception 'that is more than the amount due';
  end if;
  insert into public.entries (branch_id, kind, ticket_id, amount_paise, pay_mode, created_by)
    values (found.branch_id, 'ticket_payment', ticket, amount, mode, auth.uid());
end
$$;

create function public.refund_ticket(ticket uuid, amount bigint, mode text, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare found public.tickets := public.my_ticket(ticket);
begin
  if not public.runs_branch(found.branch_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if found.status not in ('cancelled', 'rejected') then
    raise exception 'refunds are only for cancelled or rejected tickets';
  end if;
  if btrim(coalesce(reason, '')) = '' then
    raise exception 'a reason is required';
  end if;
  if amount > public.ticket_paid(ticket) then
    raise exception 'that is more than the customer paid';
  end if;
  insert into public.entries (branch_id, kind, ticket_id, amount_paise, pay_mode, note, created_by)
    values (found.branch_id, 'refund', ticket, amount, mode, reason, auth.uid());
end
$$;

create function public.find_customer(phone text) returns text
language sql stable security definer set search_path = '' as $$
  select name from public.customers where mobile = phone and public.my_role() is not null
$$;

create function public.create_ticket(
  branch uuid, phone text, customer_name text, service uuid, charged bigint, paid bigint, mode text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  chosen public.services;
  customer uuid;
  ticket uuid;
  next_number integer;
begin
  if not public.works_in(branch) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into chosen from public.services where id = service and is_active and needs_ticket;
  if chosen.id is null then
    raise exception 'choose a service that needs a ticket';
  end if;
  if phone !~ '^[0-9]{10}$' then
    raise exception 'enter a 10 digit mobile number';
  end if;
  select id into customer from public.customers where mobile = phone;
  if customer is null then
    insert into public.customers (name, mobile, created_by)
      values (customer_name, phone, auth.uid()) returning id into customer;
  end if;
  insert into public.ticket_counters as c (branch_id, last_number) values (branch, 1)
    on conflict (branch_id) do update set last_number = c.last_number + 1
    returning last_number into next_number;
  insert into public.tickets
      (number, branch_id, customer_id, service_id, charged_paise, cost_paise, due_date, handled_by, created_by)
    select b.code || '-' || lpad(next_number::text, greatest(4, length(next_number::text)), '0'),
           b.id, customer, chosen.id, charged, chosen.actual_cost_paise,
           public.today() + chosen.expected_days, auth.uid(), auth.uid()
    from public.branches b where b.id = branch
    returning id into ticket;
  insert into public.ticket_documents (ticket_id, name)
    select ticket, unnest(chosen.required_documents);
  insert into public.ticket_events (ticket_id, status, created_by) values (ticket, 'new', auth.uid());
  if paid > 0 then
    perform public.pay_ticket(ticket, paid, mode);
  end if;
  return ticket;
end
$$;

create function public.set_ticket_status(ticket uuid, new_status text, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare found public.tickets := public.my_ticket(ticket);
begin
  if new_status = found.status then
    raise exception 'the ticket already has this status';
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

create function public.add_ticket_note(ticket uuid, what text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.my_ticket(ticket);
  if btrim(coalesce(what, '')) = '' then
    raise exception 'write a note';
  end if;
  insert into public.ticket_events (ticket_id, note, created_by) values (ticket, what, auth.uid());
end
$$;

-- A colleague takes the ticket over.
create function public.take_ticket(ticket uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.my_ticket(ticket);
  update public.tickets set handled_by = auth.uid() where id = ticket;
  insert into public.ticket_events (ticket_id, note, created_by) values (ticket, 'Took over', auth.uid());
end
$$;

create function public.set_document_received(document bigint, received boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare found public.ticket_documents;
begin
  select * into found from public.ticket_documents where id = document;
  perform public.my_ticket(found.ticket_id);
  update public.ticket_documents
    set received_by = case when received then auth.uid() end,
        received_at = case when received then now() end
    where id = document;
  insert into public.ticket_events (ticket_id, note, created_by)
    values (found.ticket_id,
            (case when received then 'Received: ' else 'Not received: ' end) || found.name, auth.uid());
end
$$;

-- Cancelling a ticket payment must not leave a delivered ticket unpaid or a refund without money.
create or replace function public.cancel_entry(entry bigint, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries;
  linked public.tickets;
begin
  select * into e from public.entries where id = entry;
  if e.id is null or not public.works_in(e.branch_id)
     or (e.created_at < now() - interval '24 hours' and not public.runs_branch(e.branch_id)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if e.kind = 'refund' and not public.runs_branch(e.branch_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if btrim(coalesce(reason, '')) = '' then
    raise exception 'a reason is required';
  end if;
  if e.kind = 'ticket_payment' and e.cancelled_at is null then
    linked := public.my_ticket(e.ticket_id);
    if linked.status = 'delivered' then
      raise exception 'change the ticket status before cancelling its payment';
    end if;
    if public.ticket_paid(e.ticket_id) < e.amount_paise then
      raise exception 'cancel the refund first';
    end if;
  end if;
  update public.entries set cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = reason
    where id = entry and cancelled_at is null;
end
$$;

-- Lists and one ticket's details, with the names a staff member cannot read directly.
-- view_name: open, overdue, missing, stuck, dues, all
create function public.ticket_list(view_name text default 'open', search text default null, one_ticket uuid default null)
returns table (id uuid, number text, branch_id uuid, branch_name text, customer_name text, mobile text,
               service_name text, status text, due_date date, charged_paise bigint, cost_paise bigint,
               paid_paise bigint, missing_documents bigint, handled_by_name text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, t.number, b.id, b.name, c.name, c.mobile, s.name, t.status, t.due_date,
         t.charged_paise, t.cost_paise, m.paid, d.missing, p.full_name, t.created_at
  from public.tickets t
  join public.branches b on b.id = t.branch_id
  join public.customers c on c.id = t.customer_id
  join public.services s on s.id = t.service_id
  join public.profiles p on p.id = t.handled_by
  cross join lateral (select public.ticket_paid(t.id) as paid) m
  cross join lateral (select count(*) as missing from public.ticket_documents
                      where ticket_id = t.id and received_at is null) d
  where public.works_in(t.branch_id)
    and (one_ticket is null or t.id = one_ticket)
    and (coalesce(btrim(search), '') = ''
         or c.mobile = btrim(search)
         or strpos(lower(t.number), lower(btrim(search))) > 0
         or strpos(lower(c.name), lower(btrim(search))) > 0)
    and case view_name
          when 'open' then t.status not in ('delivered', 'cancelled', 'rejected')
          when 'overdue' then t.status not in ('ready', 'delivered', 'cancelled', 'rejected')
                              and t.due_date < public.today()
          when 'missing' then t.status not in ('delivered', 'cancelled', 'rejected') and d.missing > 0
          -- at the office for more than 7 days
          when 'stuck' then t.status = 'submitted' and t.status_since < now() - interval '7 days'
          when 'dues' then t.status not in ('cancelled', 'rejected') and m.paid < t.charged_paise
          else true
        end
  order by t.due_date, t.number
  limit 200
$$;

create function public.ticket_history(ticket uuid)
returns table (id bigint, status text, note text, created_at timestamptz, created_by_name text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.status, e.note, e.created_at, p.full_name
  from public.ticket_events e
  join public.tickets t on t.id = e.ticket_id and public.works_in(t.branch_id)
  join public.profiles p on p.id = e.created_by
  where e.ticket_id = ticket
  order by e.id desc
$$;

create function public.ticket_money(ticket uuid)
returns table (id bigint, kind text, amount_paise bigint, pay_mode text, note text, created_at timestamptz,
               created_by_name text, cancelled_at timestamptz, cancel_reason text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.kind, e.amount_paise, e.pay_mode, e.note, e.created_at, p.full_name,
         e.cancelled_at, e.cancel_reason
  from public.entries e
  join public.tickets t on t.id = e.ticket_id and public.works_in(t.branch_id)
  join public.profiles p on p.id = e.created_by
  where e.ticket_id = ticket
  order by e.id desc
$$;

-- day_entries: same as before, plus the ticket number
drop function public.day_entries(uuid, date);
create function public.day_entries(branch uuid, day date)
returns table (id bigint, kind text, service_name text, amount_paise bigint, charge_paise bigint,
               pay_mode text, charge_mode text, note text, created_at timestamptz, created_by_name text,
               cancelled_at timestamptz, cancel_reason text, cancelled_by_name text,
               ticket_id uuid, ticket_number text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.kind, s.name, e.amount_paise, e.charge_paise, e.pay_mode, e.charge_mode, e.note, e.created_at,
         p.full_name, e.cancelled_at, e.cancel_reason, c.full_name, t.id, t.number
  from public.entries e
  left join public.services s on s.id = e.service_id
  left join public.tickets t on t.id = e.ticket_id
  left join public.profiles p on p.id = e.created_by
  left join public.profiles c on c.id = e.cancelled_by
  where e.branch_id = branch and e.business_date = day and public.works_in(branch)
  order by e.id desc
$$;

revoke all on public.customers, public.ticket_counters, public.tickets, public.ticket_documents,
  public.ticket_events from anon, authenticated;
grant select on public.customers, public.tickets, public.ticket_documents, public.ticket_events to authenticated;
grant all on public.customers, public.ticket_counters, public.tickets, public.ticket_documents,
  public.ticket_events to service_role;
grant all on all sequences in schema public to service_role;

-- my_ticket is only for the functions above, and check_quick_sale only for its trigger.
revoke execute on function public.check_quick_sale(), public.my_ticket(uuid), public.ticket_paid(uuid),
  public.pay_ticket(uuid, bigint, text), public.refund_ticket(uuid, bigint, text, text),
  public.find_customer(text), public.create_ticket(uuid, text, text, uuid, bigint, bigint, text),
  public.set_ticket_status(uuid, text, text), public.add_ticket_note(uuid, text), public.take_ticket(uuid),
  public.set_document_received(bigint, boolean), public.ticket_list(text, text, uuid),
  public.ticket_history(uuid), public.ticket_money(uuid), public.day_entries(uuid, date)
  from public, anon, authenticated;
grant execute on function public.pay_ticket(uuid, bigint, text), public.refund_ticket(uuid, bigint, text, text),
  public.find_customer(text), public.create_ticket(uuid, text, text, uuid, bigint, bigint, text),
  public.set_ticket_status(uuid, text, text), public.add_ticket_note(uuid, text), public.take_ticket(uuid),
  public.set_document_received(bigint, boolean), public.ticket_list(text, text, uuid),
  public.ticket_history(uuid), public.ticket_money(uuid), public.day_entries(uuid, date)
  to authenticated, service_role;

alter table public.customers enable row level security;
alter table public.ticket_counters enable row level security;
alter table public.tickets enable row level security;
alter table public.ticket_documents enable row level security;
alter table public.ticket_events enable row level security;

create policy tickets_read on public.tickets for select to authenticated
  using (public.works_in(branch_id));
create policy customers_read on public.customers for select to authenticated
  using (exists (select 1 from public.tickets t where t.customer_id = customers.id));
create policy ticket_documents_read on public.ticket_documents for select to authenticated
  using (exists (select 1 from public.tickets t where t.id = ticket_id));
create policy ticket_events_read on public.ticket_events for select to authenticated
  using (exists (select 1 from public.tickets t where t.id = ticket_id));
