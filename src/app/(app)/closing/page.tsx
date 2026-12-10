import Link from '@/lib/link';
import { Waterfall } from '@/lib/chart';
import { DayPicker, DayTabs, pickDay, rs, Totals, type DayQuery, type Summary } from '@/lib/day';
import { rupees } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { Empty, Field, Flash } from '@/lib/ui';
import { addWallet, closeDay, saveOpening, saveReadings, verifyClosing } from './actions';

type Closing = {
  id: number; branch_id: string; opening_paise: number; expected_paise: number; counted_paise: number;
  note: string | null; closed_at: string; verified_at: string | null;
};

export default async function ClosingPage({ searchParams }: { searchParams: Promise<DayQuery> }) {
  const query = await searchParams;
  const { db, me } = await requireUser();
  const { branches, branch, date } = await pickDay(db, query);
  if (!branch) return <p>{t.noBranch}</p>;
  const owner = me.role === 'owner';

  const [{ data: totals }, { data: closingRows }, { data: wallets }] = await Promise.all([
    db.rpc('day_summary', { branch: branch.id, day: date }).single<Summary>(),
    db.from('day_closings').select('*').eq('business_date', date).order('id', { ascending: false }),
    db.from('wallets').select('id, name, low_balance_paise, wallet_readings(id, business_date, moment, balance_paise)')
      .eq('branch_id', branch.id).eq('is_active', true).eq('wallet_readings.business_date', date).order('name'),
  ]);
  const closings = (closingRows ?? []) as Closing[];
  const history = closings.filter((c) => c.branch_id === branch.id);
  const latest = history[0];

  // The owner sees every branch for the chosen date, with mismatches.
  const overview = owner
    ? await Promise.all(branches.map(async (b) => ({
        branch: b,
        closing: closings.find((c) => c.branch_id === b.id),
        totals: (await db.rpc('day_summary', { branch: b.id, day: date }).single<Summary>()).data,
      })))
    : [];

  const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
  const hidden = (
    <>
      <input type="hidden" name="branch" value={branch.id} />
      <input type="hidden" name="date" value={date} />
    </>
  );

  return (
    <>
      <h1>{t.closing}</h1>
      <DayTabs page="closing" branch={branch.id} date={date} />
      <DayPicker branches={branches} branch={branch.id} date={date} />
      <Flash ok={query.ok} error={query.error} />

      {/* the count form stays in view on a computer; the figures beside it scroll */}
      <div className="split-page">
      <section className="card add-entry">
      <h2>{t.countTheCash}</h2>
      <form action={closeDay} key={history.length}>
        {hidden}
        <Field label={t.countedCash} name="counted" type="number" inputMode="decimal" min="0" step="0.01" required />
        <Field label={t.mismatchNote} name="note" />
        <button>{t.closeDay}</button>
      </form>
      {history.length > 1 && (
        <ul className="muted">
          {history.slice(1).map((c) => (
            <li key={c.id}>{when.format(new Date(c.closed_at))}: {t.counted} {rs(c.counted_paise)}, {t.expected} {rs(c.expected_paise)}</li>
          ))}
        </ul>
      )}
      </section>


      <div className="list-col stack">
      {totals && (
        <section className="card">
          <h2>{t.expectedCash}</h2>
          <p className="muted">{t.expectedWhy}</p>
          <Waterfall opening={totals.opening_paise} cashIn={totals.cash_in_paise} cashOut={totals.cash_out_paise} />
        </section>
      )}

      {latest && (
        <section className="card">
          <h2>{t.afterClosing}</h2>
          {totals && totals.expected_paise !== latest.expected_paise && <p className="flash error">{t.changedAfter}</p>}
          <Totals rows={[
            [t.expected, latest.expected_paise],
            [t.counted, latest.counted_paise],
            [t.difference, latest.counted_paise - latest.expected_paise, true],
            [t.giveOwner, Math.max(latest.counted_paise - latest.opening_paise, 0), true],
            [t.keepDrawer, Math.min(latest.counted_paise, latest.opening_paise)],
          ]} />
          <p className="muted">{[latest.note, latest.verified_at ? t.verified : t.notVerified].filter(Boolean).join(' · ')}</p>
          {!latest.verified_at && me.role !== 'staff' && (
            <form action={verifyClosing}>
              {hidden}
              <input type="hidden" name="id" value={latest.id} />
              <button className="plain">{t.verify}</button>
            </form>
          )}
        </section>
      )}

      <h2>{t.wallets}</h2>
      <div className="cards-grid">
      {!wallets?.length && <Empty icon="key" title={t.noWallets} hint={t.emptyWallets} />}
      {wallets?.map((w: any) => {
        // the newest reading of each moment counts
        const last = (moment: string) => w.wallet_readings
          .filter((r: any) => r.moment === moment).sort((a: any, b: any) => b.id - a.id)[0]?.balance_paise as number | undefined;
        const start = last('start');
        const end = last('end');
        const now = end ?? start;
        return (
          <form action={saveReadings} className="card" key={`${w.id}-${w.wallet_readings.length}`}>
            {hidden}
            <input type="hidden" name="wallet" value={w.id} />
            <input type="hidden" name="was_start" value={rupees(start ?? null)} />
            <input type="hidden" name="was_end" value={rupees(end ?? null)} />
            <strong>{w.name}</strong>
            {now !== undefined && now < w.low_balance_paise && <span className="warn"> {t.lowBalance}</span>}
            <div className="row">
              <Field label={t.walletStart} name="start" type="number" inputMode="decimal" min="0" step="0.01" defaultValue={rupees(start ?? null)} />
              <Field label={t.walletEnd} name="end" type="number" inputMode="decimal" min="0" step="0.01" defaultValue={rupees(end ?? null)} />
            </div>
            {start !== undefined && end !== undefined && <p className="muted">{t.change}: {rs(end - start)}</p>}
            <button className="plain">{t.save}</button>
          </form>
        );
      })}
      </div>

      {owner && (
        <>
          <details>
            <summary>{t.addWallet}</summary>
            <form action={addWallet} className="card">
              {hidden}
              <Field label={t.name} name="name" required />
              <Field label={t.lowLimit} name="low" type="number" min="0" step="0.01" />
              <button>{t.add}</button>
            </form>
          </details>
          <details>
            <summary>{t.openingCash}</summary>
            <form action={saveOpening} className="card" key={branch.id}>
              {hidden}
              <Field label={t.amount} name="opening" type="number" min="0" step="0.01" defaultValue={rupees(branch.opening_cash_paise)} required />
              <button>{t.saveOpening}</button>
            </form>
          </details>

          <h2>{t.allBranches}</h2>
          <div className="cards-grid">
          {overview.map(({ branch: b, closing, totals: s }) => (
            <div className="card" key={b.id}>
              <Link className="card-title" href={`/closing?branch=${b.id}&date=${date}`}>{b.name}</Link>
              <div className="muted">
                {t.expected} {rs(s?.expected_paise ?? 0)} · {t.qrReceived} {rs(s?.qr_paise ?? 0)} · {t.income} {rs(s?.income_paise ?? 0)}
              </div>
              {closing ? (
                <div className={closing.counted_paise === closing.expected_paise ? 'muted' : 'warn'}>
                  {t.counted} {rs(closing.counted_paise)} · {t.difference} {rs(closing.counted_paise - closing.expected_paise)} ·{' '}
                  {closing.verified_at ? t.verified : t.notVerified}
                </div>
              ) : <div className="muted">{t.notClosed}</div>}
            </div>
          ))}
          </div>
        </>
      )}
      </div>
      </div>
    </>
  );
}
