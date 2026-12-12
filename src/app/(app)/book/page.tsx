import Link from '@/lib/link';
import { Icon } from '@/lib/icons';
import { DayPicker, DayTabs, pickDay, rs, Stats, type DayQuery, type Summary } from '@/lib/day';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { KeepTyped } from '@/lib/keep-typed';
import { ServiceFields } from '@/lib/service-select';
import { Empty, Field, Flash } from '@/lib/ui';
import { addEntry, cancelEntry } from './actions';

type Kind = keyof typeof t.kinds;
type Entry = {
  id: number; kind: Kind; service_name: string | null; amount_paise: number; charge_paise: number;
  pay_mode: 'cash' | 'qr'; charge_mode: 'cash' | 'qr'; note: string | null; created_at: string; created_by_name: string | null;
  cancelled_at: string | null; cancel_reason: string | null; cancelled_by_name: string | null;
  ticket_id: string | null; ticket_number: string | null;
  quantity: number; cost_paise: number; usual_cost_paise: number | null;
};

const HAS_CHARGE: Kind[] = ['money_transfer', 'aeps_cash', 'qr_cash'];
const HAS_MODE: Kind[] = ['sale', 'recharge', 'ticket_payment', 'refund', ...HAS_CHARGE];
// taken on the ticket's own page, so not offered here
const FROM_TICKETS: Kind[] = ['ticket_payment', 'refund'];
const ADDABLE = (Object.keys(t.kinds) as Kind[]).filter((k) => !FROM_TICKETS.includes(k));

export default async function DayBook({ searchParams }: { searchParams: Promise<DayQuery> }) {
  const query = await searchParams;
  const { db, me } = await requireUser();
  const { branches, branch, date } = await pickDay(db, query);
  if (!branch) return <p>{t.noBranch}</p>;

  const kind: Kind = ADDABLE.find((k) => k === query.kind) ?? 'sale';
  const [{ data: totals }, { data: entries }, { data: services }] = await Promise.all([
    db.rpc('day_summary', { branch: branch.id, day: date }).single<Summary>(),
    db.rpc('day_entries', { branch: branch.id, day: date }),
    db.from('services').select('id, name, category, price_paise, actual_cost_paise').eq('is_active', true).eq('needs_ticket', false).order('name'),
  ]);
  // counter items first, because they are entered most often
  const items = [...(services ?? [])].sort((a, b) => Number(b.category === 'Counter') - Number(a.category === 'Counter'));
  const time = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short', timeZone: 'Asia/Kolkata' });
  const hidden = (
    <>
      <input type="hidden" name="branch" value={branch.id} />
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="kind" value={kind} />
    </>
  );

  return (
    <>
      <h1>{t.dayBook}</h1>
      <DayTabs page="book" branch={branch.id} date={date} />
      <DayPicker branches={branches} branch={branch.id} date={date} />
      <Flash ok={query.ok} error={query.error} />

      <div className="split-page">
      <section className="card add-entry">
      <h2>{t.addEntry}</h2>
      <p className="chips">
        {ADDABLE.map((k) => (
          <Link key={k} href={`/book?branch=${branch.id}&date=${date}&kind=${k}`} aria-current={k === kind ? 'page' : undefined}>
            {t.kinds[k]}
          </Link>
        ))}
      </p>
      {/* a new key after each save empties the boxes */}
      <form action={addEntry} key={`${kind}-${entries?.length ?? 0}`}>
        {hidden}
        <KeepTyped id={`book-${kind}`} />
        {kind === 'sale' ? (
          <ServiceFields labels={{ service: t.item, quantity: t.quantity, amount: t.amount, cost: t.cost }}
            amountName="amount" withQuantity
            choices={items.map((s) => ({ id: s.id, name: s.name, work: s.category, price: s.price_paise, cost: s.actual_cost_paise }))} />
        ) : (
          <Field label={t.amount} name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required />
        )}
        {HAS_CHARGE.includes(kind) && (
          <Field label={t.charge} name="charge" type="number" inputMode="decimal" min="0" step="0.01" required />
        )}
        {HAS_MODE.includes(kind) && (
          <label>
            {kind === 'aeps_cash' || kind === 'qr_cash' ? t.chargePaidBy
              : kind === 'money_transfer' ? t.amountPaidBy : t.paidBy}
            <select name="pay_mode">
              <option value="cash">{t.cash}</option>
              <option value="qr">{t.qr}</option>
            </select>
          </label>
        )}
        {kind === 'money_transfer' && (
          <label>
            {t.chargePaidBy}
            <select name="charge_mode">
              <option value="cash">{t.cash}</option>
              <option value="qr">{t.qr}</option>
            </select>
          </label>
        )}
        <Field label={kind === 'expense' ? t.whatFor : t.note} name="note" required={kind === 'expense'} />
        <button>{t.add}</button>
      </form>
      </section>


      {/* the day's totals scroll with the entries, so the form beside them has the full height */}
      <div className="list-col stack">
      {totals && (
        <Stats cards={[
          { label: t.expectedCash, value: totals.expected_paise,
            note: t.openingInOut(rs(totals.opening_paise), rs(totals.cash_in_paise), rs(totals.cash_out_paise)) },
          { label: t.cashIn, value: totals.cash_in_paise },
          { label: t.qrReceived, value: totals.qr_paise },
          { label: t.income, value: totals.income_paise, note: t.expensesOf(rs(totals.expense_paise)) },
        ]} />
      )}
      <section className="card entries">
      <h2 className="split">{t.entries} {!!entries?.length && <span className="tag">{t.entriesCount(entries.length)}</span>}</h2>
      {!entries?.length && <Empty icon="book" title={t.noEntries} hint={t.emptyEntries} />}
      {(entries as Entry[] | null)?.map((e) => (
        <div className={e.cancelled_at ? 'entry cancelled' : 'entry'} key={e.id}>
          <div className="entry-head">
            <strong>{e.service_name ?? t.kinds[e.kind]}{e.quantity > 1 && ` × ${e.quantity}`}</strong>
            {e.ticket_id && <Link className="tag-link" href={`/tickets/${e.ticket_id}`}>{e.ticket_number}</Link>}
            <b className="amt">{rs(e.amount_paise)}{HAS_CHARGE.includes(e.kind) && ` + ${rs(e.charge_paise)}`}</b>
          </div>
          <div className="muted">
            {[time.format(new Date(e.created_at)), e.created_by_name,
              e.kind === 'money_transfer'
                ? `${t.amountPaidBy}: ${e.pay_mode === 'qr' ? t.qr : t.cash}, ${t.chargePaidBy}: ${e.charge_mode === 'qr' ? t.qr : t.cash}`
                : HAS_MODE.includes(e.kind) ? (e.pay_mode === 'qr' ? t.qr : t.cash) : null]
              .filter(Boolean).join(' · ')}
          </div>
          {me.role === 'owner' && e.usual_cost_paise !== null && e.cost_paise !== e.usual_cost_paise && (
            <div><span className="tag warn-tag">{t.costChanged(rs(e.usual_cost_paise))}</span></div>
          )}
          {e.note && <div className="note">{e.note}</div>}
          {e.cancelled_at ? (
            <div className="muted">{t.cancelled}: {e.cancel_reason} ({e.cancelled_by_name})</div>
          ) : (
            <details className="act">
              <summary aria-label={t.cancelEntry} title={t.cancelEntry}><Icon name="more" /></summary>
              <form action={cancelEntry}>
                {hidden}
                <input type="hidden" name="id" value={e.id} />
                <Field label={t.reason} name="reason" required />
                <button className="plain">{t.cancelEntry}</button>
              </form>
            </details>
          )}
        </div>
      ))}
      </section>
      </div>
      </div>
    </>
  );
}
