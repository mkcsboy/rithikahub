-- Step 5a: the owner's dashboard. REQUIREMENTS.md section 3.7.
-- One row per branch; the screen adds them up for "all branches".
-- Money is for the given day. Overdue files and dues are as they stand now.
create function public.dashboard(day date default public.today())
returns table (branch_id uuid, branch_name text, collected_paise bigint, service_paise bigint,
               revenue_paise bigint, unreceived_paise bigint, expense_paise bigint,
               overdue bigint, dues bigint, due_paise bigint)
language sql stable security definer set search_path = '' as $$
  select b.id, b.name, e.collected, k.service, e.income + k.revenue, k.unreceived, e.expense,
         o.overdue, o.dues, o.due
  from public.branches b
  cross join lateral (
    -- collected: the shop's money from customers. A transfer's or recharge's own amount is not the shop's.
    select coalesce(sum(case
             when kind in ('ticket_payment', 'sale') then amount_paise
             when kind = 'refund' then -amount_paise
             when kind in ('money_transfer', 'aeps_cash', 'qr_cash') then charge_paise
             else 0
           end), 0)::bigint as collected,
           coalesce(sum(income_paise), 0)::bigint as income,
           coalesce(sum(amount_paise) filter (where kind = 'expense'), 0)::bigint as expense
    from public.entries
    where entries.branch_id = b.id and business_date = dashboard.day and cancelled_at is null
  ) e
  cross join lateral (
    -- tickets made that day; cancelled and rejected ones are taken out
    select coalesce(sum(cost_paise), 0)::bigint as service,
           coalesce(sum(charged_paise - cost_paise), 0)::bigint as revenue,
           coalesce(sum(charged_paise - cost_paise)
             filter (where public.ticket_paid(id) < charged_paise), 0)::bigint as unreceived
    from public.tickets
    where tickets.branch_id = b.id and status not in ('cancelled', 'rejected')
      and (created_at at time zone 'Asia/Kolkata')::date = dashboard.day
  ) k
  cross join lateral (
    -- the same meaning of overdue and dues as the ticket lists
    select count(*) filter (where t.status not in ('ready', 'delivered') and t.due_date < public.today()) as overdue,
           count(*) filter (where p.paid < t.charged_paise) as dues,
           coalesce(sum(t.charged_paise - p.paid) filter (where p.paid < t.charged_paise), 0)::bigint as due
    from public.tickets t
    cross join lateral (select public.ticket_paid(t.id) as paid) p
    where t.branch_id = b.id and t.status not in ('cancelled', 'rejected')
  ) o
  where public.my_role() = 'owner' and b.is_active
  order by b.name
$$;

revoke execute on function public.dashboard(date) from public, anon;
grant execute on function public.dashboard(date) to authenticated, service_role;
