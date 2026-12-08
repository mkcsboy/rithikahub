-- Step 5d: the figures behind the charts and the branch ranking. Same rules as public.dashboard,
-- split by day, branch and source (a service, or a kind of day-book entry without one).
-- Returned as one JSON value so a long period is not cut off by the API's row limit.
create function public.report(first_day date, last_day date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with rows as (
    select e.business_date as day, e.branch_id, coalesce(s.name, e.kind) as source,
           e.income_paise as revenue, case when e.kind = 'expense' then e.amount_paise else 0 end as expense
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

revoke execute on function public.report(date, date) from public, anon;
grant execute on function public.report(date, date) to authenticated, service_role;
