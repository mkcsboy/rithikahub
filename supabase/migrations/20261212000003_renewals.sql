-- Step 5c: renewal reminders. A delivered service is due again after its renewal period,
-- and shows from 30 days before until the customer gets a newer ticket for the same service.
create function public.renewals()
returns table (ticket_id uuid, number text, branch_id uuid, branch_name text, customer_name text, mobile text,
               service_name text, delivered_on date, renew_on date)
language sql stable security definer set search_path = '' as $$
  select t.id, t.number, b.id, b.name, c.name, c.mobile, s.name, d.delivered_on, r.renew_on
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

revoke execute on function public.renewals() from public, anon;
grant execute on function public.renewals() to authenticated, service_role;
