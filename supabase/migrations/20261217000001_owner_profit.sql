-- The owner's profit method (December 2026).
-- 1. A service has a usual customer price; staff may change it on each entry, never the cost.
-- 2. A day-book sale keeps the service cost of that moment, and its income is price minus cost.
-- 3. Staff expenses reduce only the drawer. The owner's profit is reduced by the owner's own
--    expenses, which may be typed in or picked from the staff expenses.

alter table public.services add column price_paise bigint check (price_paise >= 0);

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
  foreach key in array array['name', 'category', 'actual_cost_paise', 'price_paise', 'required_documents',
                             'expected_days', 'renewal_period_months', 'is_active', 'needs_ticket'] loop
    if before -> key is distinct from after -> key then
      insert into public.service_change_log (service_id, changed_by, field, old_value, new_value)
        values (new.id, auth.uid(), key, before ->> key, after ->> key);
    end if;
  end loop;
  return new;
end
$$;

-- Earlier sales keep a cost of 0, so their figures do not change.
alter table public.entries add column cost_paise bigint not null default 0 check (cost_paise >= 0);

alter table public.entries alter column income_paise set expression as (
  case
    when kind = 'sale' then amount_paise - cost_paise
    when kind = 'money_transfer' then round(charge_paise / 3.0)::bigint
    when kind in ('aeps_cash', 'qr_cash') then charge_paise
    else 0
  end);

-- Staff cannot write cost_paise (no column grant); it is copied from the service here.
create function public.stamp_sale_cost() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.cost_paise := case when new.kind = 'sale'
    then coalesce((select actual_cost_paise from public.services where id = new.service_id), 0)
    else 0 end;
  return new;
end
$$;
revoke execute on function public.stamp_sale_cost() from public, anon, authenticated;

create trigger stamp_sale_cost before insert on public.entries
  for each row execute function public.stamp_sale_cost();

-- An owner expense picked from a staff expense points to it, so it is picked only once.
alter table public.owner_expenses add column entry_id bigint unique references public.entries (id);
grant insert (entry_id) on public.owner_expenses to authenticated;

-- Charts and branch ranking: only the owner's expenses reduce net.
create or replace function public.report(first_day date, last_day date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with rows as (
    select e.business_date as day, e.branch_id, coalesce(s.name, e.kind) as source,
           e.income_paise as revenue, 0::bigint as expense
    from public.entries e
    left join public.services s on s.id = e.service_id
    where e.cancelled_at is null and e.business_date between first_day and last_day
    union all
    select (t.created_at at time zone 'Asia/Kolkata')::date, t.branch_id, s.name,
           t.charged_paise - t.cost_paise, 0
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
