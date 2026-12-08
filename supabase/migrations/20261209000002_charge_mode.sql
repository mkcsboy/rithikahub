-- A money transfer's amount and charge can be paid differently: either one by cash or GPay/QR.
-- pay_mode stays the amount's mode; charge_mode is used by money transfers only.
-- (Hand cash has no payment for the amount, so its charge keeps using pay_mode.)

alter table public.entries
  add column charge_mode text not null default 'cash' check (charge_mode in ('cash', 'qr'));
update public.entries set charge_mode = pay_mode where kind = 'money_transfer';
alter table public.entries add check (kind = 'money_transfer' or charge_mode = 'cash');

alter table public.entries
  alter column cash_paise set expression as (
    case
      when kind in ('sale', 'recharge') then case when pay_mode = 'cash' then amount_paise else 0 end
      when kind = 'money_transfer' then
        case when pay_mode = 'cash' then amount_paise else 0 end
        + case when charge_mode = 'cash' then charge_paise else 0 end
      when kind in ('aeps_cash', 'qr_cash') then
        case when pay_mode = 'cash' then charge_paise else 0 end - amount_paise
      else -amount_paise
    end),
  alter column qr_paise set expression as (
    case
      when kind in ('sale', 'recharge') then case when pay_mode = 'qr' then amount_paise else 0 end
      when kind = 'money_transfer' then
        case when pay_mode = 'qr' then amount_paise else 0 end
        + case when charge_mode = 'qr' then charge_paise else 0 end
      when kind in ('aeps_cash', 'qr_cash') then case when pay_mode = 'qr' then charge_paise else 0 end
      else 0
    end);

grant insert (charge_mode) on public.entries to authenticated;

-- same as before, plus charge_mode
drop function public.day_entries(uuid, date);
create function public.day_entries(branch uuid, day date)
returns table (id bigint, kind text, service_name text, amount_paise bigint, charge_paise bigint,
               pay_mode text, charge_mode text, note text, created_at timestamptz, created_by_name text,
               cancelled_at timestamptz, cancel_reason text, cancelled_by_name text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.kind, s.name, e.amount_paise, e.charge_paise, e.pay_mode, e.charge_mode, e.note, e.created_at,
         p.full_name, e.cancelled_at, e.cancel_reason, c.full_name
  from public.entries e
  left join public.services s on s.id = e.service_id
  left join public.profiles p on p.id = e.created_by
  left join public.profiles c on c.id = e.cancelled_by
  where e.branch_id = branch and e.business_date = day and public.works_in(branch)
  order by e.id desc
$$;
revoke execute on function public.day_entries(uuid, date) from public, anon;
grant execute on function public.day_entries(uuid, date) to authenticated, service_role;
