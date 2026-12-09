import Link from '@/lib/link';
import { rs, today, Totals } from '@/lib/day';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { day } from '@/lib/tickets';
import { Flash } from '@/lib/ui';

type Row = {
  branch_id: string; branch_name: string; collected_paise: number; service_paise: number; revenue_paise: number;
  unreceived_paise: number; expense_paise: number; overdue: number; dues: number; due_paise: number;
};
type Closing = {
  id: number; branch_id: string; business_date: string; expected_paise: number; counted_paise: number;
  note: string | null; verified_at: string | null;
};
type Wallet = {
  id: string; branch_id: string; name: string; low_balance_paise: number;
  wallet_readings: { balance_paise: number }[];
};
type Attendance = { profile_id: string; full_name: string; state: keyof typeof t.states };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const { db, me } = await requireUser();
  if (me.role !== 'owner') return <Flash error={t.notAllowed} />;
  const now = today();
  const since = new Date(Date.parse(now) - 30 * 86400000).toISOString().slice(0, 10);

  const [board, closingRows, walletRows, leave, ownRows, renewalRows] = await Promise.all([
    db.rpc('dashboard'),
    db.from('day_closings').select('*').gte('business_date', since).order('id', { ascending: false }),
    // the newest reading of each wallet: latest day, end of day before start of day
    db.from('wallets').select('id, branch_id, name, low_balance_paise, wallet_readings(balance_paise)')
      .eq('is_active', true).order('name')
      .order('business_date', { referencedTable: 'wallet_readings', ascending: false })
      .order('moment', { referencedTable: 'wallet_readings', ascending: true })
      .order('id', { referencedTable: 'wallet_readings', ascending: false })
      .limit(1, { referencedTable: 'wallet_readings' }),
    db.rpc('leave_list'),
    db.from('owner_expenses').select('branch_id, amount_paise').eq('business_date', now).is('cancelled_at', null),
    db.rpc('renewals'),
  ]);
  const error = board.error ?? closingRows.error ?? walletRows.error ?? leave.error ?? ownRows.error ?? renewalRows.error;
  const all = (board.data ?? []) as Row[];
  const picked = (await searchParams).branch;
  const chosen = all.find((b) => b.branch_id === picked);
  const rows = chosen ? [chosen] : all;
  const shown = new Set(rows.map((b) => b.branch_id));
  const names = new Map(all.map((b) => [b.branch_id, b.branch_name]));
  const sum = (key: Exclude<keyof Row, 'branch_id' | 'branch_name'>) => rows.reduce((total, r) => total + r[key], 0);

  const renewalsDue = ((renewalRows.data ?? []) as { branch_id: string }[]).filter((r) => shown.has(r.branch_id));

  // general expenses count only in "all branches"
  const own = ((ownRows.data ?? []) as { branch_id: string | null; amount_paise: number }[])
    .filter((e) => !chosen || e.branch_id === chosen.branch_id)
    .reduce((total, e) => total + e.amount_paise, 0);

  // only the latest closing of a branch and day counts
  const latest = new Map<string, Closing>();
  for (const c of (closingRows.data ?? []) as Closing[]) {
    const key = `${c.business_date} ${c.branch_id}`;
    if (!latest.has(key)) latest.set(key, c);
  }
  const mismatches = [...latest.entries()]
    .filter(([, c]) => shown.has(c.branch_id) && c.counted_paise !== c.expected_paise)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([, c]) => c);

  const low = ((walletRows.data ?? []) as Wallet[]).filter((w) =>
    shown.has(w.branch_id) && w.wallet_readings[0] && w.wallet_readings[0].balance_paise < w.low_balance_paise);

  // a person in two branches is counted once
  const attendance = await Promise.all(rows.map((b) => db.rpc('attendance_day', { branch: b.branch_id, day: now })));
  const people = new Map<string, Attendance>();
  for (const { data } of attendance) {
    for (const a of (data ?? []) as Attendance[]) people.set(a.profile_id, a);
  }
  const states = Object.entries(t.states)
    .map(([key, label]) => ({ label, list: [...people.values()].filter((a) => a.state === key) }))
    .filter((s) => s.list.length);

  const waiting = ((leave.data ?? []) as { profile_id: string; status: string }[])
    .filter((l) => l.status === 'pending' && (!chosen || people.has(l.profile_id)));

  return (
    <>
      <h1>{t.dashboard}</h1>
      <Flash error={error?.message} />
      <p className="chips">
        <Link href="/dashboard" aria-current={chosen ? undefined : 'page'}>{t.allBranches}</Link>
        {all.map((b) => (
          <Link key={b.branch_id} href={`/dashboard?branch=${b.branch_id}`}
            aria-current={b === chosen ? 'page' : undefined}>
            {b.branch_name}
          </Link>
        ))}
      </p>

      <h2>{t.today}, {day(now)}</h2>
      <Totals rows={[
        [t.collected, sum('collected_paise')],
        [t.serviceAmount, sum('service_paise')],
        [t.revenue, sum('revenue_paise')],
        [t.shopExpenses, sum('expense_paise')],
        [t.ownerExpenses, own],
        [t.net, sum('revenue_paise') - sum('expense_paise') - own, true],
      ]} />
      <p><Link href="/dashboard/expenses">{t.ownerExpenses}</Link></p>
      <p><Link href="/dashboard/charts">{t.charts}</Link></p>
      {sum('unreceived_paise') !== 0 && (
        <p className="warn">{t.revenueWithDue}: {rs(sum('unreceived_paise'))}</p>
      )}

      <h2>{t.followUp}</h2>
      <Link className="card" href="/tickets?view=overdue">{t.overdueFiles}: <strong>{sum('overdue')}</strong></Link>
      <Link className="card" href="/tickets?view=dues">
        {t.views.dues}: <strong>{rs(sum('due_paise'))}</strong> ({sum('dues')} {t.tickets.toLowerCase()})
      </Link>

      <Link className="card" href="/dashboard/renewals">{t.renewals}: <strong>{renewalsDue.length}</strong></Link>

      <h2>{t.cashMismatches}</h2>
      {!mismatches.length && <p>{t.none}</p>}
      {mismatches.map((c) => (
        <Link className="card" key={c.id} href={`/closing?branch=${c.branch_id}&date=${c.business_date}`}>
          <strong>{names.get(c.branch_id)}</strong> {day(c.business_date)}
          <div className="warn">{t.difference}: {rs(c.counted_paise - c.expected_paise)}</div>
          <div className="muted">{[c.note, c.verified_at ? t.verified : t.notVerified].filter(Boolean).join(' · ')}</div>
        </Link>
      ))}

      <h2>{t.lowWallets}</h2>
      {!low.length && <p>{t.none}</p>}
      {low.map((w) => (
        <Link className="card" key={w.id} href={`/closing?branch=${w.branch_id}`}>
          <strong>{names.get(w.branch_id)}</strong> {w.name}: {rs(w.wallet_readings[0].balance_paise)}
        </Link>
      ))}

      <h2>{t.attendanceToday}</h2>
      {!states.length && <p>{t.nobodyHere}</p>}
      {!!states.length && (
        <Link className="card" href={chosen ? `/attendance/day?branch=${chosen.branch_id}` : '/attendance/day'}>
          {states.map((s) => (
            <div key={s.label}>
              {s.label}: <strong>{s.list.length}</strong>{' '}
              <span className="muted">{s.list.map((a) => a.full_name).join(', ')}</span>
            </div>
          ))}
        </Link>
      )}

      <Link className="card" href="/attendance/leave">{t.leaveWaiting}: <strong>{waiting.length}</strong></Link>
    </>
  );
}
