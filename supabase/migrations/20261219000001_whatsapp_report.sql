-- Daily WhatsApp report to the owners, sent by the nightly job once every branch has closed.

-- Each owner's WhatsApp number and their CallMeBot key. An owner sees and changes only their own.
create table public.owner_alerts (
  profile_id uuid primary key references public.profiles (id),
  phone text not null check (phone ~ '^\+[0-9]{10,15}$'),
  api_key text not null check (btrim(api_key) <> '' and length(api_key) <= 64),
  updated_at timestamptz not null default now()
);
alter table public.owner_alerts enable row level security;
create policy owner_alerts_own on public.owner_alerts for all to authenticated
  using (profile_id = (select auth.uid()) and (select public.my_role()) = 'owner')
  with check (profile_id = (select auth.uid()) and (select public.my_role()) = 'owner');

-- One row per day once the report has gone out, so it is sent only once.
create table public.daily_reports (
  day date primary key,
  sent_at timestamptz not null default now(),
  sent_to int not null
);
alter table public.daily_reports enable row level security;
revoke all on public.daily_reports from anon, authenticated;

-- The day's figures for every active branch, with the same meanings as the dashboard.
create function public.daily_report(day date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with shop as (
    select b.id, b.name, e.*, k.*, c.*,
           (select count(*) from public.ticket_events v join public.tickets t on t.id = v.ticket_id
             where t.branch_id = b.id and v.status = 'delivered'
               and (v.created_at at time zone 'Asia/Kolkata')::date = daily_report.day) as delivered
    from public.branches b
    cross join lateral (
      select coalesce(sum(income_paise), 0)::bigint as income,
             coalesce(sum(case
               when kind in ('ticket_payment', 'sale') then amount_paise
               when kind = 'refund' then -amount_paise
               when kind in ('money_transfer', 'aeps_cash', 'qr_cash') then charge_paise
               else 0 end), 0)::bigint as collected,
             coalesce(sum(qr_paise), 0)::bigint as qr,
             coalesce(sum(amount_paise) filter (where kind = 'expense'), 0)::bigint as expense,
             count(*) as entries
      from public.entries
      where branch_id = b.id and business_date = daily_report.day and cancelled_at is null
    ) e
    cross join lateral (
      select coalesce(sum(charged_paise - cost_paise), 0)::bigint as ticket_revenue, count(*) as new_tickets
      from public.tickets
      where branch_id = b.id and status not in ('cancelled', 'rejected')
        and (created_at at time zone 'Asia/Kolkata')::date = daily_report.day
    ) k
    left join lateral (
      select expected_paise as expected, counted_paise as counted, verified_at is not null as verified
      from public.day_closings
      where branch_id = b.id and business_date = daily_report.day
      order by id desc limit 1
    ) c on true
    where b.is_active
  ), money_due as (
    select count(*) filter (where p.paid < t.charged_paise) as dues,
           coalesce(sum(t.charged_paise - p.paid) filter (where p.paid < t.charged_paise), 0)::bigint as due,
           count(*) filter (where t.status not in ('ready', 'delivered') and t.due_date < daily_report.day) as overdue
    from public.tickets t
    cross join lateral (select public.ticket_paid(t.id) as paid) p
    where t.status not in ('cancelled', 'rejected', 'delivered')
  )
  select jsonb_build_object(
    'day', daily_report.day,
    'branches', coalesce((select jsonb_agg(jsonb_build_object(
        'name', name, 'revenue', income + ticket_revenue, 'collected', collected, 'qr', qr,
        'expense', expense, 'entries', entries, 'new_tickets', new_tickets, 'delivered', delivered,
        'closed', expected is not null, 'expected', expected, 'counted', counted, 'verified', verified)
      order by name) from shop), '[]'::jsonb),
    'owner_expenses', (select coalesce(sum(amount_paise), 0)::bigint from public.owner_expenses
                       where business_date = daily_report.day and cancelled_at is null),
    'dues', (select dues from money_due), 'due', (select due from money_due), 'overdue', (select overdue from money_due))
$$;

-- Where to send it: every active owner who has saved a key.
create function public.report_recipients() returns table (phone text, api_key text)
language sql stable security definer set search_path = '' as $$
  select a.phone, a.api_key
  from public.owner_alerts a join public.profiles p on p.id = a.profile_id
  where p.role = 'owner' and p.is_active
$$;

revoke execute on function public.daily_report(date), public.report_recipients() from public, anon, authenticated;
grant execute on function public.daily_report(date), public.report_recipients() to service_role;
