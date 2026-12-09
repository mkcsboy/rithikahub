import Link from '@/lib/link';
import { IncomeChart } from '@/lib/chart';
import { rs, today, type Summary } from '@/lib/day';
import { Icon } from '@/lib/icons';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { due, type Ticket } from '@/lib/tickets';
import { Flash } from '@/lib/ui';

type Closing = { id: number; branch_id: string; business_date: string; expected_paise: number; counted_paise: number; verified_at: string | null };
type Report = { day: string; source: string | null; revenue: number; expense: number };
type Person = { profile_id: string; full_name: string; state: keyof typeof t.states };

const daysBack = (n: number) => Array.from({ length: n }, (_, back) =>
  new Date(Date.parse(today()) - back * 86400000).toISOString().slice(0, 10)).reverse();

// The Overview: tiles of different sizes, each answering one question. Money tiles are for the owner only.
export default async function Home() {
  const { db, me } = await requireUser();
  const owner = me.role === 'owner';
  const runs = me.role !== 'staff';
  const now = today();
  const fortnight = daysBack(14);

  const { data: branchRows, error: branchError } = await db.from('branches').select('id, name').eq('is_active', true).order('name');
  const branches = branchRows ?? [];
  const [summaries, closings, overdue, dues, missing, leave, attendance, report] = await Promise.all([
    Promise.all(branches.map((b) => db.rpc('day_summary', { branch: b.id, day: now }).single<Summary>())),
    db.from('day_closings').select('id, branch_id, business_date, expected_paise, counted_paise, verified_at')
      .gte('business_date', daysBack(30)[0]).order('id', { ascending: false }),
    db.rpc('ticket_list', { view_name: 'overdue' }),
    db.rpc('ticket_list', { view_name: 'dues' }),
    db.rpc('ticket_list', { view_name: 'missing' }),
    runs ? db.rpc('leave_list') : null,
    runs ? Promise.all(branches.map((b) => db.rpc('attendance_day', { branch: b.id, day: now }))) : null,
    owner ? db.rpc('report', { first_day: fortnight[0], last_day: now }) : null,
  ]);
  const error = branchError ?? summaries.find((s) => s.error)?.error ?? closings.error ?? overdue.error ?? dues.error
    ?? missing.error ?? leave?.error ?? report?.error;

  // only the latest closing of a branch and day counts
  const latest = new Map<string, Closing>();
  for (const c of (closings.data ?? []) as Closing[]) {
    const key = `${c.business_date} ${c.branch_id}`;
    if (!latest.has(key)) latest.set(key, c);
  }
  const closedToday = new Map([...latest.values()].filter((c) => c.business_date === now).map((c) => [c.branch_id, c]));
  const toVerify = [...latest.values()].filter((c) => c.counted_paise !== c.expected_paise && !c.verified_at).length;

  const cash = summaries.map((s, i) => ({ name: branches[i].name, paise: s.data?.expected_paise ?? 0 }));
  const dueList = (dues.data ?? []) as Ticket[];
  const waiting = ((leave?.data ?? []) as { profile_id: string; status: string }[])
    .filter((l) => l.status === 'pending' && l.profile_id !== me.id).length;

  const actions = [
    { label: t.overdueFiles, value: String((overdue.data ?? []).length), href: '/tickets?view=overdue', bad: true },
    { label: t.views.dues, value: rs(dueList.reduce((sum, x) => sum + due(x), 0)), href: '/tickets?view=dues', count: dueList.length },
    { label: t.missingDocuments, value: String((missing.data ?? []).length), href: '/tickets?view=missing' },
    ...(runs ? [{ label: t.leaveWaiting, value: String(waiting), href: '/attendance/leave' }] : []),
    ...(runs ? [{ label: t.mismatchesToVerify, value: String(toVerify), href: '/closing', bad: true }] : []),
  ];
  const actionCount = (overdue.data ?? []).length + dueList.length + (missing.data ?? []).length + (runs ? waiting + toVerify : 0);

  // a person in two branches is counted once
  const people = new Map<string, Person>();
  for (const r of attendance ?? []) for (const p of (r.data ?? []) as Person[]) people.set(p.profile_id, p);

  const rows = (report?.data ?? []) as Report[];
  const week = fortnight.slice(7).map((date) => ({
    date,
    revenue: rows.filter((r) => r.day === date).reduce((s, r) => s + r.revenue, 0),
    expense: rows.filter((r) => r.day === date).reduce((s, r) => s + r.expense, 0),
  }));
  const thisWeek = week.reduce((s, d) => s + d.revenue, 0);
  const weekBefore = rows.filter((r) => r.day < fortnight[7]).reduce((s, r) => s + r.revenue, 0);
  const change = weekBefore ? Math.round(((thisWeek - weekBefore) / Math.abs(weekBefore)) * 100) : null;
  const services = [...new Set(rows.filter((r) => r.day >= fortnight[7] && r.revenue > 0).map((r) => r.source ?? ''))]
    .map((source) => ({ source, paise: rows.filter((r) => r.day >= fortnight[7] && r.source === source).reduce((s, r) => s + r.revenue, 0) }))
    .sort((a, b) => b.paise - a.paise).slice(0, 4);
  const kinds: Record<string, string> = t.kinds;

  return (
    <>
      <h1>{t.welcome}, {me.full_name}</h1>
      <Flash error={error?.message} />
      <div className="bento">
        {owner && (
          <section className="card tile wide tall">
            <h2>{t.income7}</h2>
            <div className="headline">
              <strong className="big">{rs(thisWeek)}</strong>
              {change !== null && <span className={`tag ${change >= 0 ? 'good' : 'bad'}`}>{t.vsWeekBefore(change)}</span>}
            </div>
            <IncomeChart points={week} />
            <p className="legend"><span /> {t.revenue} <span className="out" /> {t.expenses}</p>
          </section>
        )}

        <section className="card tile ink">
          <h2><i className="live" />{t.cashNow}</h2>
          <strong className="big">{rs(cash.reduce((s, c) => s + c.paise, 0))}</strong>
          <p className="muted">{cash.map((c) => `${c.name} ${rs(c.paise)}`).join(', ')}</p>
        </section>

        <section className="card tile tall">
          <h2 className="split">{t.needsAction} <strong className="big">{actionCount}</strong></h2>
          {actions.map((a) => (
            <Link className="line" key={a.label} href={a.href}>
              <span>{a.label}{a.count ? <small className="muted"> ({a.count})</small> : null}</span>
              <span className={`tag ${a.bad && a.value !== '0' ? 'bad' : ''}`}>{a.value}</span>
            </Link>
          ))}
        </section>

        <section className="card tile">
          <h2>{t.closingToday}</h2>
          {branches.map((b) => {
            const c = closedToday.get(b.id);
            const gap = c ? c.counted_paise - c.expected_paise : 0;
            return (
              <Link className="line" key={b.id} href={`/closing?branch=${b.id}`}>
                <span>{b.name}</span>
                {!c ? <span className="tag warn-tag">{t.notClosed}</span>
                  : gap < 0 ? <span className="tag bad">{t.short(rs(-gap))}</span>
                  : gap > 0 ? <span className="tag warn-tag">{t.over(rs(gap))}</span>
                  : <span className="tag good">{c.verified_at ? t.verified : t.matched}</span>}
              </Link>
            );
          })}
        </section>

        {people.size > 0 && (
          <section className={`card tile ${owner ? 'wide' : ''}`}>
            <h2>{t.attendanceToday}</h2>
            <div className="people">
              {[...people.values()].map((p) => (
                <Link key={p.profile_id} href={`/staff/${p.profile_id}`} className="person-chip">
                  {p.full_name}
                  <span className={`tag ${p.state === 'present' ? 'good' : p.state === 'late' || p.state === 'not_yet' ? 'warn-tag' : p.state === 'absent' ? 'bad' : ''}`}>
                    {t.states[p.state]}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {owner && services.length > 0 && (
          <section className="card tile">
            <h2>{t.topServices}</h2>
            {services.map((s) => (
              <div className="meter" key={s.source}>
                <div><span>{kinds[s.source] ?? s.source}</span><b>{rs(s.paise)}</b></div>
                <i style={{ width: `${(s.paise / services[0].paise) * 100}%` }} />
              </div>
            ))}
          </section>
        )}

        <section className="card tile">
          <h2>{t.quickActions}</h2>
          <div className="quick">
            <Link href="/tickets/new" className="first"><Icon name="ticket" />{t.newTicket}</Link>
            <Link href="/book"><Icon name="book" />{t.addEntry}</Link>
            <Link href="/closing"><Icon name="lock" />{t.closeDay}</Link>
            <Link href="/attendance"><Icon name="clock" />{t.checkIn}</Link>
          </div>
        </section>
      </div>
    </>
  );
}
