-- Step 2: daily book, wallets, expenses, day closing. REQUIREMENTS.md section 3.5.
-- Money rows are never edited or deleted: a wrong entry is cancelled with a reason,
-- and wallet readings and closings are added again (the latest one counts).

alter table public.branches
  add column opening_cash_paise bigint not null default 0 check (opening_cash_paise >= 0);

create function public.today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create table public.entries (
  id bigint generated always as identity primary key,
  branch_id uuid not null references public.branches (id),
  business_date date not null default public.today(),
  kind text not null check (kind in
    ('sale', 'money_transfer', 'aeps_cash', 'qr_cash', 'recharge', 'expense', 'top_up', 'handover')),
  service_id uuid references public.services (id),
  amount_paise bigint not null check (amount_paise > 0),
  charge_paise bigint not null default 0 check (charge_paise >= 0),
  -- how the customer paid; for hand cash, how the charge was paid
  pay_mode text not null default 'cash' check (pay_mode in ('cash', 'qr')),
  note text,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  cancelled_by uuid references public.profiles (id),
  cancelled_at timestamptz,
  cancel_reason text,

  -- effect on the cash drawer
  cash_paise bigint not null generated always as (
    case
      when kind in ('sale', 'recharge') then case when pay_mode = 'cash' then amount_paise else 0 end
      when kind = 'money_transfer' then case when pay_mode = 'cash' then amount_paise + charge_paise else 0 end
      when kind in ('aeps_cash', 'qr_cash') then
        case when pay_mode = 'cash' then charge_paise else 0 end - amount_paise
      else -amount_paise
    end) stored,
  -- received by GPay/QR: counted in sales, never in the drawer
  qr_paise bigint not null generated always as (
    case
      when pay_mode <> 'qr' then 0
      when kind in ('sale', 'recharge') then amount_paise
      when kind = 'money_transfer' then amount_paise + charge_paise
      when kind in ('aeps_cash', 'qr_cash') then charge_paise
      else 0
    end) stored,
  -- shop income: one third of a money transfer charge, the whole hand cash charge, nothing on recharge
  income_paise bigint not null generated always as (
    case
      when kind = 'sale' then amount_paise
      when kind = 'money_transfer' then round(charge_paise / 3.0)::bigint
      when kind in ('aeps_cash', 'qr_cash') then charge_paise
      else 0
    end) stored,

  check ((kind = 'sale') = (service_id is not null)),
  check (kind in ('money_transfer', 'aeps_cash', 'qr_cash') or charge_paise = 0),
  check (kind not in ('expense', 'top_up', 'handover') or pay_mode = 'cash'),
  check (kind <> 'expense' or btrim(coalesce(note, '')) <> '')
);
create index entries_day on public.entries (branch_id, business_date);

create table public.wallets (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  name text not null check (btrim(name) <> ''),
  low_balance_paise bigint not null default 0 check (low_balance_paise >= 0),
  is_active boolean not null default true,
  unique (branch_id, name)
);

-- Balances are typed in at the start and end of the day, not changed by each sale.
create table public.wallet_readings (
  id bigint generated always as identity primary key,
  wallet_id uuid not null references public.wallets (id),
  business_date date not null default public.today(),
  moment text not null check (moment in ('start', 'end')),
  balance_paise bigint not null check (balance_paise >= 0),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.day_closings (
  id bigint generated always as identity primary key,
  branch_id uuid not null references public.branches (id),
  business_date date not null,
  opening_paise bigint not null,
  expected_paise bigint not null,
  counted_paise bigint not null check (counted_paise >= 0),
  note text,
  closed_by uuid not null references public.profiles (id),
  closed_at timestamptz not null default now(),
  verified_by uuid references public.profiles (id),
  verified_at timestamptz
);
create index day_closings_day on public.day_closings (branch_id, business_date, id desc);

create function public.works_in(branch uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() = 'owner' or branch in (select public.my_branch_ids()), false)
$$;

create function public.runs_branch(branch uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() = 'owner'
    or (public.my_role() = 'branch_manager' and branch in (select public.my_branch_ids())), false)
$$;

-- Staff may write for today and yesterday; older days need the manager or owner.
create function public.day_is_open(branch uuid, day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.works_in(branch) and day <= public.today()
    and (day >= public.today() - 1 or public.runs_branch(branch))
$$;

create function public.cancel_entry(entry bigint, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.entries;
begin
  select * into e from public.entries where id = entry;
  if e.id is null or not public.works_in(e.branch_id)
     or (e.created_at < now() - interval '24 hours' and not public.runs_branch(e.branch_id)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if btrim(coalesce(reason, '')) = '' then
    raise exception 'a reason is required';
  end if;
  update public.entries set cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = reason
    where id = entry and cancelled_at is null;
end
$$;

-- Totals for one branch and day. Runs as the caller, so Row Level Security applies.
create function public.day_summary(branch uuid, day date)
returns table (opening_paise bigint, expected_paise bigint, cash_in_paise bigint, cash_out_paise bigint,
               qr_paise bigint, income_paise bigint, expense_paise bigint)
language sql stable set search_path = '' as $$
  select b.opening_cash_paise,
    (b.opening_cash_paise + coalesce(sum(e.cash_paise), 0))::bigint,
    coalesce(sum(e.cash_paise) filter (where e.cash_paise > 0), 0)::bigint,
    coalesce(-sum(e.cash_paise) filter (where e.cash_paise < 0), 0)::bigint,
    coalesce(sum(e.qr_paise), 0)::bigint,
    coalesce(sum(e.income_paise), 0)::bigint,
    coalesce(sum(e.amount_paise) filter (where e.kind = 'expense'), 0)::bigint
  from public.branches b
  left join public.entries e
    on e.branch_id = b.id and e.business_date = day and e.cancelled_at is null
  where b.id = branch
  group by b.id
$$;

-- The day's entries with the name of whoever entered or cancelled each one.
create function public.day_entries(branch uuid, day date)
returns table (id bigint, kind text, service_name text, amount_paise bigint, charge_paise bigint,
               pay_mode text, note text, created_at timestamptz, created_by_name text,
               cancelled_at timestamptz, cancel_reason text, cancelled_by_name text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.kind, s.name, e.amount_paise, e.charge_paise, e.pay_mode, e.note, e.created_at,
         p.full_name, e.cancelled_at, e.cancel_reason, c.full_name
  from public.entries e
  left join public.services s on s.id = e.service_id
  left join public.profiles p on p.id = e.created_by
  left join public.profiles c on c.id = e.cancelled_by
  where e.branch_id = branch and e.business_date = day and public.works_in(branch)
  order by e.id desc
$$;

-- The database works out the expected cash; the person only types what they counted.
create function public.close_day(branch uuid, day date, counted bigint, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  if not public.day_is_open(branch, day) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into s from public.day_summary(branch, day);
  if counted <> s.expected_paise and btrim(coalesce(why, '')) = '' then
    raise exception 'the cash does not match: add a note';
  end if;
  insert into public.day_closings
      (branch_id, business_date, opening_paise, expected_paise, counted_paise, note, closed_by)
    values (branch, day, s.opening_paise, s.expected_paise, counted, why, auth.uid());
end
$$;

create function public.verify_closing(closing bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.day_closings;
begin
  select * into c from public.day_closings where id = closing;
  if c.id is null or not public.runs_branch(c.branch_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.day_closings set verified_by = auth.uid(), verified_at = now()
    where id = closing and verified_at is null;
end
$$;

revoke all on public.entries, public.wallets, public.wallet_readings, public.day_closings
  from anon, authenticated;
grant select on public.entries, public.wallets, public.wallet_readings, public.day_closings to authenticated;
-- Only these columns can be supplied, so nobody can fake who entered something or when.
grant insert (branch_id, business_date, kind, service_id, amount_paise, charge_paise, pay_mode, note)
  on public.entries to authenticated;
grant insert (wallet_id, business_date, moment, balance_paise) on public.wallet_readings to authenticated;
grant insert, update on public.wallets to authenticated;
grant all on public.entries, public.wallets, public.wallet_readings, public.day_closings to service_role;
grant all on all sequences in schema public to service_role;

revoke execute on function public.today(), public.works_in(uuid), public.runs_branch(uuid),
  public.day_is_open(uuid, date), public.cancel_entry(bigint, text), public.day_summary(uuid, date),
  public.day_entries(uuid, date), public.close_day(uuid, date, bigint, text), public.verify_closing(bigint)
  from public, anon;
grant execute on function public.today(), public.works_in(uuid), public.runs_branch(uuid),
  public.day_is_open(uuid, date), public.cancel_entry(bigint, text), public.day_summary(uuid, date),
  public.day_entries(uuid, date), public.close_day(uuid, date, bigint, text), public.verify_closing(bigint)
  to authenticated, service_role;

alter table public.entries enable row level security;
alter table public.wallets enable row level security;
alter table public.wallet_readings enable row level security;
alter table public.day_closings enable row level security;

create policy entries_read on public.entries for select to authenticated
  using (public.works_in(branch_id));
create policy entries_add on public.entries for insert to authenticated
  with check (public.day_is_open(branch_id, business_date));

create policy wallets_read on public.wallets for select to authenticated
  using (public.works_in(branch_id));
create policy wallets_add on public.wallets for insert to authenticated
  with check (public.my_role() = 'owner');
create policy wallets_edit on public.wallets for update to authenticated
  using (public.my_role() = 'owner') with check (public.my_role() = 'owner');

create policy readings_read on public.wallet_readings for select to authenticated
  using (exists (select 1 from public.wallets w where w.id = wallet_id));
create policy readings_add on public.wallet_readings for insert to authenticated
  with check (exists (select 1 from public.wallets w
                      where w.id = wallet_id and public.day_is_open(w.branch_id, business_date)));

create policy closings_read on public.day_closings for select to authenticated
  using (public.works_in(branch_id));
