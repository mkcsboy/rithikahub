-- Step 5b: the owner's own expenses. They do not touch any drawer; they only reduce net.
-- Like other money records they are never edited or deleted: a wrong one is cancelled with a reason.
create table public.owner_expenses (
  id bigint generated always as identity primary key,
  branch_id uuid references public.branches (id), -- empty: general, for the whole business
  business_date date not null default public.today(),
  amount_paise bigint not null check (amount_paise > 0),
  purpose text not null check (btrim(purpose) <> ''),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  cancelled_by uuid references public.profiles (id),
  cancelled_at timestamptz,
  cancel_reason text
);
create index owner_expenses_day on public.owner_expenses (business_date);

create function public.cancel_owner_expense(expense bigint, reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'owner' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if btrim(coalesce(reason, '')) = '' then
    raise exception 'a reason is required';
  end if;
  update public.owner_expenses set cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = reason
    where id = expense and cancelled_at is null;
end
$$;

revoke all on public.owner_expenses from anon, authenticated;
grant select on public.owner_expenses to authenticated;
grant insert (branch_id, business_date, amount_paise, purpose) on public.owner_expenses to authenticated;
grant all on public.owner_expenses to service_role;
grant all on all sequences in schema public to service_role;

revoke execute on function public.cancel_owner_expense(bigint, text) from public, anon;
grant execute on function public.cancel_owner_expense(bigint, text) to authenticated, service_role;

alter table public.owner_expenses enable row level security;
create policy owner_expenses_read on public.owner_expenses for select to authenticated
  using (public.my_role() = 'owner');
create policy owner_expenses_add on public.owner_expenses for insert to authenticated
  with check (public.my_role() = 'owner' and business_date <= public.today());
