import Link from '@/lib/link';
import { Icon } from '@/lib/icons';
import { rs, today } from '@/lib/day';
import { done, optional, paise, text, type Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { day } from '@/lib/tickets';
import { Field, Flash } from '@/lib/ui';

// The database allows these for the owner only.
async function addExpense(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const { error } = await db.from('owner_expenses').insert({
    branch_id: optional(form, 'branch'),
    business_date: text(form, 'date'),
    amount_paise: paise(text(form, 'amount')),
    purpose: text(form, 'purpose'),
  });
  done('/dashboard/expenses', error);
}

async function cancelExpense(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const { error } = await db.rpc('cancel_owner_expense', {
    expense: Number(text(form, 'expense')), reason: text(form, 'reason'),
  });
  done('/dashboard/expenses', error);
}

type Expense = {
  id: number; branch_id: string | null; business_date: string; amount_paise: number; purpose: string;
  cancelled_at: string | null; cancel_reason: string | null;
};

export default async function OwnerExpenses({ searchParams }: { searchParams: Promise<Notice> }) {
  const { db, me } = await requireUser();
  if (me.role !== 'owner') return <Flash error={t.notAllowed} />;
  const [{ data: branches }, { data }] = await Promise.all([
    db.from('branches').select('id, name, is_active').order('name'),
    db.from('owner_expenses').select('*').order('business_date', { ascending: false })
      .order('id', { ascending: false }).limit(100),
  ]);
  const names = new Map(branches?.map((b) => [b.id, b.name]));

  return (
    <>
      <Link className="back-link" href="/dashboard"><Icon name="back" />{t.dashboard}</Link>
      <h1>{t.ownerExpenses}</h1>
      <Flash {...await searchParams} />
      <form action={addExpense} className="card">
        <label>
          {t.branch}
          <select name="branch">
            <option value="">{t.general}</option>
            {branches?.filter((b) => b.is_active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <Field label={t.date} name="date" type="date" defaultValue={today()} max={today()} required />
        <Field label={t.amount} name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required />
        <Field label={t.whatFor} name="purpose" required />
        <button>{t.add}</button>
        <p className="muted">{t.notFromDrawer}</p>
      </form>

      {!data?.length && <p>{t.none}</p>}
      {(data as Expense[] | null)?.map((e) => (
        <div className="card" key={e.id}>
          <div className="row">
            <strong>{rs(e.amount_paise)}</strong>
            <span>{e.branch_id ? names.get(e.branch_id) : t.general} · {day(e.business_date)}</span>
          </div>
          <div>{e.purpose}</div>
          {e.cancelled_at ? (
            <div className="warn">{t.cancelled}: {e.cancel_reason}</div>
          ) : (
            <details>
              <summary>{t.cancelEntry}</summary>
              <form action={cancelExpense}>
                <input type="hidden" name="expense" value={e.id} />
                <Field label={t.reason} name="reason" required />
                <button className="plain">{t.cancelEntry}</button>
              </form>
            </details>
          )}
        </div>
      ))}
    </>
  );
}
