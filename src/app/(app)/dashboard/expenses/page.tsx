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

// Copies a staff expense into the owner's list; the database allows each one only once.
async function pickExpense(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const { data: entry } = await db.from('entries').select('id, branch_id, business_date, amount_paise, note')
    .eq('id', Number(text(form, 'entry'))).eq('kind', 'expense').is('cancelled_at', null).maybeSingle();
  if (!entry) return done('/dashboard/expenses', { message: t.notAllowed });
  const { error } = await db.from('owner_expenses').insert({
    branch_id: entry.branch_id,
    business_date: entry.business_date,
    amount_paise: entry.amount_paise,
    purpose: entry.note ?? '',
    entry_id: entry.id,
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
  cancelled_at: string | null; cancel_reason: string | null; entry_id: number | null;
};
type StaffExpense = { id: number; branch_id: string; business_date: string; amount_paise: number; note: string | null };

export default async function OwnerExpenses({ searchParams }: { searchParams: Promise<Notice> }) {
  const { db, me } = await requireUser();
  if (me.role !== 'owner') return <Flash error={t.notAllowed} />;
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const [{ data: branches }, { data }, { data: staff }, { data: picked }] = await Promise.all([
    db.from('branches').select('id, name, is_active').order('name'),
    db.from('owner_expenses').select('*').order('business_date', { ascending: false })
      .order('id', { ascending: false }).limit(100),
    db.from('entries').select('id, branch_id, business_date, amount_paise, note').eq('kind', 'expense')
      .is('cancelled_at', null).gte('business_date', since)
      .order('business_date', { ascending: false }).order('id', { ascending: false }),
    db.from('owner_expenses').select('entry_id').not('entry_id', 'is', null),
  ]);
  const taken = new Set(picked?.map((p) => p.entry_id));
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

      <section className="card entries">
        <h2>{t.staffExpensesPick}</h2>
        <p className="muted">{t.staffExpensesHint}</p>
        {!staff?.length && <p>{t.none}</p>}
        {(staff as StaffExpense[] | null)?.map((e) => (
          <div className="entry" key={e.id}>
            <div className="entry-head">
              <strong>{e.note}</strong>
              <b className="amt">{rs(e.amount_paise)}</b>
            </div>
            <div className="muted">{names.get(e.branch_id)} · {day(e.business_date)}</div>
            {taken.has(e.id) ? <span className="tag good">{t.addedToMine}</span> : (
              <form action={pickExpense}>
                <input type="hidden" name="entry" value={e.id} />
                <button className="plain">{t.addToMine}</button>
              </form>
            )}
          </div>
        ))}
      </section>

      <h2>{t.ownerExpenses}</h2>
      {!data?.length && <p>{t.none}</p>}
      {!!data?.length && <section className="card entries">
      {(data as Expense[]).map((e) => (
        <div className={e.cancelled_at ? 'entry cancelled' : 'entry'} key={e.id}>
          <div className="entry-head">
            <strong>{e.purpose}</strong>
            <b className="amt">{rs(e.amount_paise)}</b>
          </div>
          <div className="muted">
            {e.branch_id ? names.get(e.branch_id) : t.general} · {day(e.business_date)}{e.entry_id && ` · ${t.fromStaff}`}
          </div>
          {e.cancelled_at ? (
            <div className="warn">{t.cancelled}: {e.cancel_reason}</div>
          ) : (
            <details className="act">
              <summary aria-label={t.cancelEntry} title={t.cancelEntry}><Icon name="more" /></summary>
              <form action={cancelExpense}>
                <input type="hidden" name="expense" value={e.id} />
                <Field label={t.reason} name="reason" required />
                <button className="plain">{t.cancelEntry}</button>
              </form>
            </details>
          )}
        </div>
      ))}
      </section>}
    </>
  );
}
