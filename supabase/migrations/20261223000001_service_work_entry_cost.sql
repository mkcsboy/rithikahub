-- 1. One service name can have many kinds of work (the "category"): only the pair is unique.
-- 2. A blank deduction means 0.
-- 3. Staff may change the deduction on a day book sale or a new ticket. It is saved on that
--    entry only; the service list is not touched. The usual value is kept beside it, so a
--    change can be seen.
-- 4. A day book sale has a quantity.

alter table public.services drop constraint services_name_key;
create unique index services_name_work_key
  on public.services (lower(btrim(name)), lower(btrim(category)));

alter table public.services drop constraint services_check;
alter table public.services drop constraint services_check1;
alter table public.services add constraint services_ticket_days_check
  check (not needs_ticket or expected_days is not null);

alter table public.entries
  add column quantity integer not null default 1 check (quantity > 0),
  add column usual_cost_paise bigint;
-- no default: the trigger can then tell "not typed" from a typed 0
alter table public.entries alter column cost_paise drop default;
grant insert (quantity, cost_paise) on public.entries to authenticated;

create or replace function public.stamp_sale_cost() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'sale' then
    new.usual_cost_paise :=
      coalesce((select actual_cost_paise from public.services where id = new.service_id), 0) * new.quantity;
    new.cost_paise := coalesce(new.cost_paise, new.usual_cost_paise);
  else
    new.quantity := 1;
    new.usual_cost_paise := null;
    new.cost_paise := 0;
  end if;
  return new;
end
$$;

alter table public.tickets add column usual_cost_paise bigint;

drop function public.create_ticket(uuid, text, text, uuid, bigint, bigint, text);
create function public.create_ticket(
  branch uuid, phone text, customer_name text, service uuid, charged bigint, paid bigint, mode text,
  cost bigint default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  chosen public.services;
  customer uuid;
  ticket uuid;
  next_number integer;
  usual bigint;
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
  usual := coalesce(chosen.actual_cost_paise, 0);
  insert into public.tickets
      (number, branch_id, customer_id, service_id, charged_paise, cost_paise, usual_cost_paise,
       due_date, handled_by, created_by)
    select b.code || '-' || lpad(next_number::text, greatest(4, length(next_number::text)), '0'),
           b.id, customer, chosen.id, charged, coalesce(cost, usual), usual,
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
revoke execute on function public.create_ticket(uuid, text, text, uuid, bigint, bigint, text, bigint) from public, anon;
grant execute on function public.create_ticket(uuid, text, text, uuid, bigint, bigint, text, bigint) to authenticated;

-- How a service is written in lists and reports. Counter items show the name only.
create function public.service_label(name text, work text) returns text
language sql immutable set search_path = '' as $$
  select case when lower(btrim(work)) = 'counter' then name else name || ' – ' || work end
$$;

drop function public.ticket_list(text, text, uuid);
create function public.ticket_list(view_name text default 'open', search text default null, one_ticket uuid default null)
returns table (id uuid, number text, branch_id uuid, branch_name text, customer_name text, mobile text,
               service_name text, status text, due_date date, charged_paise bigint, cost_paise bigint,
               paid_paise bigint, missing_documents bigint, handled_by_name text, created_at timestamptz,
               usual_cost_paise bigint)
language sql stable security definer set search_path = '' as $$
  select t.id, t.number, b.id, b.name, c.name, c.mobile, public.service_label(s.name, s.category), t.status,
         t.due_date, t.charged_paise, t.cost_paise, m.paid, d.missing, p.full_name, t.created_at, t.usual_cost_paise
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
          when 'stuck' then t.status = 'submitted' and t.status_since < now() - interval '7 days'
          when 'dues' then t.status not in ('cancelled', 'rejected') and m.paid < t.charged_paise
          else true
        end
  order by t.due_date, t.number
  limit 200
$$;
revoke execute on function public.ticket_list(text, text, uuid) from public, anon;
grant execute on function public.ticket_list(text, text, uuid) to authenticated;

drop function public.day_entries(uuid, date);
create function public.day_entries(branch uuid, day date)
returns table (id bigint, kind text, service_name text, amount_paise bigint, charge_paise bigint, pay_mode text,
               charge_mode text, note text, created_at timestamptz, created_by_name text, cancelled_at timestamptz,
               cancel_reason text, cancelled_by_name text, ticket_id uuid, ticket_number text,
               quantity integer, cost_paise bigint, usual_cost_paise bigint)
language sql stable security definer set search_path = '' as $$
  select e.id, e.kind, public.service_label(s.name, s.category), e.amount_paise, e.charge_paise, e.pay_mode,
         e.charge_mode, e.note, e.created_at, p.full_name, e.cancelled_at, e.cancel_reason, c.full_name,
         t.id, t.number, e.quantity, e.cost_paise, e.usual_cost_paise
  from public.entries e
  left join public.services s on s.id = e.service_id
  left join public.tickets t on t.id = e.ticket_id
  left join public.profiles p on p.id = e.created_by
  left join public.profiles c on c.id = e.cancelled_by
  where e.branch_id = branch and e.business_date = day and public.works_in(branch)
  order by e.id desc
$$;
revoke execute on function public.day_entries(uuid, date) from public, anon;
grant execute on function public.day_entries(uuid, date) to authenticated;

create or replace function public.renewals()
returns table (ticket_id uuid, number text, branch_id uuid, branch_name text, customer_name text, mobile text,
               service_name text, delivered_on date, renew_on date)
language sql stable security definer set search_path = '' as $$
  select t.id, t.number, b.id, b.name, c.name, c.mobile, public.service_label(s.name, s.category),
         d.delivered_on, r.renew_on
  from public.tickets t
  join public.services s on s.id = t.service_id and s.renewal_period_months is not null
  join public.branches b on b.id = t.branch_id
  join public.customers c on c.id = t.customer_id
  cross join lateral (select (t.status_since at time zone 'Asia/Kolkata')::date as delivered_on) d
  cross join lateral (
    select (d.delivered_on + make_interval(months => s.renewal_period_months))::date as renew_on
  ) r
  where public.my_role() = 'owner' and t.status = 'delivered' and r.renew_on <= public.today() + 30
    and not exists (
      select 1 from public.tickets n
      where n.customer_id = t.customer_id and n.service_id = t.service_id
        and n.created_at > t.created_at and n.status not in ('cancelled', 'rejected'))
  order by r.renew_on, t.number
$$;

create or replace function public.report(first_day date, last_day date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with rows as (
    select e.business_date as day, e.branch_id,
           coalesce(public.service_label(s.name, s.category), e.kind) as source,
           e.income_paise as revenue, 0::bigint as expense
    from public.entries e
    left join public.services s on s.id = e.service_id
    where e.cancelled_at is null and e.business_date between first_day and last_day
    union all
    select (t.created_at at time zone 'Asia/Kolkata')::date, t.branch_id,
           public.service_label(s.name, s.category), t.charged_paise - t.cost_paise, 0
    from public.tickets t
    join public.services s on s.id = t.service_id
    where t.status not in ('cancelled', 'rejected')
      and (t.created_at at time zone 'Asia/Kolkata')::date between first_day and last_day
    union all
    -- the owner's own expenses; no branch means general
    select business_date, branch_id, null, 0, amount_paise
    from public.owner_expenses
    where cancelled_at is null and business_date between first_day and last_day
  ), totals as (
    select day, branch_id, source, sum(revenue)::bigint as revenue, sum(expense)::bigint as expense
    from rows
    group by day, branch_id, source
    having sum(revenue) <> 0 or sum(expense) <> 0
  )
  select case when public.my_role() = 'owner'
    then coalesce((select jsonb_agg(totals order by day, source) from totals), '[]'::jsonb)
    else '[]'::jsonb end
$$;
