import Link from '@/lib/link';
import { Columns, Donut, IncomeChart, Spark } from '@/lib/chart';
import { rs, today } from '@/lib/day';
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
type Report = { day: string; branch_id: string | null; source: string | null; revenue: number; expense: number };
type Query = { branch?: string; days?: string };

const sum = (rows: Report[], key: 'revenue' | 'expense') => rows.reduce((total, r) => total + r[key], 0);
const percent = (now: number, before: number) => (before ? Math.round(((now - before) / Math.abs(before)) * 100) : null);
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default async function Dashboard({ searchParams }: { searchParams: Promise<Query> }) {
  const { db, me } = await requireUser();
  if (me.role !== 'owner') return <Flash error={t.notAllowed} />;
  const query = await searchParams;
  const now = today();
  const days = query.days === '30' ? 30 : 7;
  const since = new Date(Date.parse(now) - 30 * 86400000).toISOString().slice(0, 10);
  // oldest first, this period then the one before it
  const dates = Array.from({ length: days * 2 }, (_, i) =>
    new Date(Date.parse(now) - (days * 2 - 1 - i) * 86400000).toISOString().slice(0, 10));
  const thisPeriod = dates.slice(days);

  const [board, closingRows, walletRows, leave, ownRows, renewalRows, report] = await Promise.all([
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
    db.rpc('report', { first_day: dates[0], last_day: now }),
  ]);
  const error = board.error ?? closingRows.error ?? walletRows.error ?? leave.error ?? ownRows.error
    ?? renewalRows.error ?? report.error;
  const all = (board.data ?? []) as Row[];
  const chosen = all.find((b) => b.branch_id === query.branch);
  const rows = chosen ? [chosen] : all;
  const shown = new Set(rows.map((b) => b.branch_id));
  const names = new Map(all.map((b) => [b.branch_id, b.branch_name]));
  const add = (key: Exclude<keyof Row, 'branch_id' | 'branch_name'>) => rows.reduce((total, r) => total + r[key], 0);

  // general expenses (no branch) count only in "all branches"
  const figures = ((report.data ?? []) as Report[]).filter((r) => !chosen || r.branch_id === chosen.branch_id);
  const current = figures.filter((r) => r.day >= thisPeriod[0]);
  const before = figures.filter((r) => r.day < thisPeriod[0]);
  const series = thisPeriod.map((date) => {
    const of = current.filter((r) => r.day === date);
    return { date, revenue: sum(of, 'revenue'), expense: sum(of, 'expense') };
  });
  const revenue = sum(current, 'revenue'), spent = sum(current, 'expense');
  const beforeRevenue = sum(before, 'revenue'), beforeSpent = sum(before, 'expense');
  const net = revenue - spent, beforeNet = beforeRevenue - beforeSpent;

  // revenue by service: the top three, the rest together
  const bySource = [...new Set(current.filter((r) => r.revenue > 0 && r.source).map((r) => r.source!))]
    .map((source) => ({ label: (t.kinds as Record<string, string>)[source] ?? source, value: sum(current.filter((r) => r.source === source), 'revenue') }))
    .sort((a, b) => b.value - a.value);
  const slices = bySource.length > 4
    ? [...bySource.slice(0, 3), { label: t.otherServices, value: bySource.slice(3).reduce((s, x) => s + x.value, 0) }]
    : bySource;

  const weekdayTotals = weekdays.map((label, index) => ({
    label,
    value: sum(current.filter((r) => new Date(`${r.day}T00:00:00Z`).getUTCDay() === index), 'revenue'),
  }));
  // Monday first
  const week = [...weekdayTotals.slice(1), weekdayTotals[0]];

  const compared = all.map((b) => {
    const of = ((report.data ?? []) as Report[]).filter((r) => r.branch_id === b.branch_id && r.day >= thisPeriod[0]);
    return { id: b.branch_id, name: b.branch_name, revenue: sum(of, 'revenue'), expense: sum(of, 'expense') };
  }).sort((a, b) => (b.revenue - b.expense) - (a.revenue - a.expense));
  const compareMax = Math.max(1, ...compared.flatMap((b) => [b.revenue, b.expense]));

  const renewalsDue = ((renewalRows.data ?? []) as { branch_id: string }[]).filter((r) => shown.has(r.branch_id));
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
  for (const { data } of attendance) for (const a of (data ?? []) as Attendance[]) people.set(a.profile_id, a);
  const states = Object.entries(t.states)
    .map(([key, label]) => ({ key, label, count: [...people.values()].filter((a) => a.state === key).length }))
    .filter((s) => s.count);
  const waiting = ((leave.data ?? []) as { profile_id: string; status: string }[])
    .filter((l) => l.status === 'pending' && (!chosen || people.has(l.profile_id))).length;

  const link = (branch: string | undefined, period: number) =>
    `/dashboard?days=${period}${branch ? `&branch=${branch}` : ''}`;
  const kpis = [
    { label: t.revenue, value: revenue, change: percent(revenue, beforeRevenue), values: series.map((d) => d.revenue) },
    { label: t.ownerExpenses, value: spent, change: percent(spent, beforeSpent), values: series.map((d) => d.expense), costly: true },
    { label: t.netShort, value: net, change: percent(net, beforeNet), values: series.map((d) => d.revenue - d.expense) },
  ];

  return (
    <>
      <h1>{t.dashboard}</h1>
      <Flash error={error?.message} />
      <div className="filters">
        <p className="chips">
          {[7, 30].map((n) => (
            <Link key={n} href={link(chosen?.branch_id, n)} aria-current={n === days ? 'page' : undefined}>{t.lastDays(n)}</Link>
          ))}
        </p>
        <p className="chips">
          <Link href={link(undefined, days)} aria-current={chosen ? undefined : 'page'}>{t.allBranches}</Link>
          {all.map((b) => (
            <Link key={b.branch_id} href={link(b.branch_id, days)} aria-current={b === chosen ? 'page' : undefined}>{b.branch_name}</Link>
          ))}
        </p>
      </div>

      {/* the filters stay in view on a computer; the figures under them scroll */}
      <div className="scroll-area">
      <div className="stats four">
        {kpis.map((k, i) => (
          <div key={k.label} className={i === 2 ? 'card ink' : 'card'}>
            <div className="muted">{k.label}, {t.lastDays(days).toLowerCase()}</div>
            <strong className="big">{rs(k.value)}</strong>
            {k.change !== null && (
              <span className={`tag ${(k.costly ? k.change <= 0 : k.change >= 0) ? 'good' : 'bad'}`}>{t.vsBefore(k.change, days)}</span>
            )}
            <Spark values={k.values} />
          </div>
        ))}
        <div className="card">
          <div className="muted">{t.today}, {day(now)}</div>
          <strong className="big">{rs(add('revenue_paise'))}</strong>
          <div className="mini">
            <span>{t.collected}</span><b>{rs(add('collected_paise'))}</b>
            <span>{t.shopExpenses}</span><b>{rs(add('expense_paise'))}</b>
            <span>{t.ownerExpenses}</span><b>{rs(own)}</b>
            <span>{t.net}</span><b>{rs(add('revenue_paise') - own)}</b>
          </div>
        </div>
      </div>

      <div className="bento dash">
        <section className="card tile w3">
          <h2>{t.overTime}</h2>
          {revenue === 0 && spent === 0 ? <p className="muted">{t.noMoneyYet}</p> : <><div className="only-wide"><IncomeChart points={series} wide /></div><div className="only-narrow"><IncomeChart points={series} /></div></>}
          <p className="legend"><span /> {t.revenue} <span className="out" /> {t.ownerExpenses}</p>
        </section>

        <section className="card tile">
          <h2>{t.servicesShare}</h2>
          {!slices.length ? <p className="muted">{t.noMoneyYet}</p> : (
            <>
              <Donut slices={slices} centre={rs(revenue)} />
              <ul className="share">
                {slices.map((s, i) => (
                  <li key={s.label}><i className={`dot s${i}`} />{s.label}<b>{Math.round((s.value / revenue) * 100)}%</b></li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="card tile wide">
          <h2 className="split">{t.branchesCompared} <Link href="/dashboard/charts" className="more-link">{t.charts}</Link></h2>
          {compared.map((b) => (
            <div className="duo" key={b.id}>
              <div><strong>{b.name}</strong><span className="muted">{t.netShort} {rs(b.revenue - b.expense)}</span></div>
              <div className="bar"><div><i style={{ width: `${(Math.max(b.revenue, 0) / compareMax) * 100}%` }} /></div><b>{rs(b.revenue)}</b></div>
              <div className="bar out"><div><i style={{ width: `${(Math.max(b.expense, 0) / compareMax) * 100}%` }} /></div><b>{rs(b.expense)}</b></div>
            </div>
          ))}
        </section>

        <section className="card tile wide">
          <h2>{t.bestWeekdays}</h2>
          {revenue === 0 ? <p className="muted">{t.noMoneyYet}</p> : <Columns items={week} />}
        </section>

        <section className="card tile">
          <h2>{t.needsAttention}</h2>
          <Link className="line" href="/tickets?view=overdue"><span>{t.overdueFiles}</span><span className={`tag ${add('overdue') ? 'bad' : ''}`}>{add('overdue')}</span></Link>
          <Link className="line" href="/tickets?view=dues"><span>{t.views.dues} <small className="muted">({add('dues')})</small></span><span className="tag">{rs(add('due_paise'))}</span></Link>
          <Link className="line" href="/dashboard/renewals"><span>{t.renewals}</span><span className="tag">{renewalsDue.length}</span></Link>
          <Link className="line" href="/attendance/leave"><span>{t.leaveWaiting}</span><span className="tag">{waiting}</span></Link>
          <Link className="line" href="/dashboard/expenses"><span>{t.ownerExpenses}</span><span className="tag">{rs(own)}</span></Link>
          {add('unreceived_paise') !== 0 && <p className="warn">{t.revenueWithDue}: {rs(add('unreceived_paise'))}</p>}
        </section>

        <section className="card tile">
          <h2>{t.cashMismatches}</h2>
          {!mismatches.length && <p className="muted">{t.none}</p>}
          {mismatches.slice(0, 5).map((c) => (
            <Link className="line" key={c.id} href={`/closing?branch=${c.branch_id}&date=${c.business_date}`}>
              <span>{names.get(c.branch_id)} <small className="muted">{day(c.business_date)}</small></span>
              <span className={`tag ${c.counted_paise < c.expected_paise ? 'bad' : 'warn-tag'}`}>{rs(c.counted_paise - c.expected_paise)}</span>
            </Link>
          ))}
        </section>

        <section className="card tile">
          <h2>{t.lowWallets}</h2>
          {!low.length && <p className="muted">{t.none}</p>}
          {low.map((w) => (
            <Link className="line" key={w.id} href={`/closing?branch=${w.branch_id}`}>
              <span>{names.get(w.branch_id)} {w.name}</span><span className="tag bad">{rs(w.wallet_readings[0].balance_paise)}</span>
            </Link>
          ))}
        </section>

        <section className="card tile">
          <h2>{t.attendanceToday}</h2>
          {!states.length && <p className="muted">{t.nobodyHere}</p>}
          <Link className="people" href={chosen ? `/attendance/day?branch=${chosen.branch_id}` : '/attendance/day'}>
            {states.map((s) => (
              <span key={s.key} className={`tag ${s.key === 'present' ? 'good' : s.key === 'late' || s.key === 'not_yet' ? 'warn-tag' : s.key === 'absent' ? 'bad' : ''}`}>
                {s.label} {s.count}
              </span>
            ))}
          </Link>
        </section>
      </div>
      </div>
    </>
  );
}
