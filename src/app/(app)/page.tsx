import Link from '@/lib/link';
import { IncomeChart } from '@/lib/chart';
import { rs, today, type Summary } from '@/lib/day';
import { Icon } from '@/lib/icons';
import { clock, myDay } from './attendance/today';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { day, due, type Ticket } from '@/lib/tickets';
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
  const [summaries, closings, overdue, dues, missing, leave, attendance, report, openList, mineDay, balance, entryLists] = await Promise.all([
    Promise.all(branches.map((b) => db.rpc('day_summary', { branch: b.id, day: now }).single<Summary>())),
    db.from('day_closings').select('id, branch_id, business_date, expected_paise, counted_paise, verified_at')
      .gte('business_date', daysBack(30)[0]).order('id', { ascending: false }),
    db.rpc('ticket_list', { view_name: 'overdue' }),
    db.rpc('ticket_list', { view_name: 'dues' }),
    db.rpc('ticket_list', { view_name: 'missing' }),
    runs ? db.rpc('leave_list') : null,
    runs ? Promise.all(branches.map((b) => db.rpc('attendance_day', { branch: b.id, day: now }))) : null,
    owner ? db.rpc('report', { first_day: fortnight[0], last_day: now }) : null,
    // the owner has the money charts; everyone else gets their own work and day
    owner ? null : db.rpc('ticket_list', { view_name: 'open' }),
    runs ? null : myDay(db, me.id),
    runs ? null : db.rpc('my_leave_balance'),
    owner ? null : Promise.all(branches.map((b) => db.rpc('day_entries', { branch: b.id, day: now }))),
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

  // work tiles for manager and staff
  const open = ((openList?.data ?? []) as Ticket[]);
  const stages = [
    { label: t.boardColumns.fresh, n: open.filter((x) => x.status === 'new').length },
    { label: t.boardColumns.documents, n: open.filter((x) => x.status === 'documents_pending').length },
    { label: t.boardColumns.working, n: open.filter((x) => x.status === 'in_progress' || x.status === 'submitted').length },
    { label: t.boardColumns.ready, n: open.filter((x) => x.status === 'ready').length },
  ];
  const stageMax = Math.max(1, ...stages.map((x) => x.n));
  const dueSoon = [...open].filter((x) => x.status !== 'ready').sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 5);
  const income = summaries.reduce((sum, x) => sum + (x.data?.income_paise ?? 0), 0);
  const cashIn = summaries.reduce((sum, x) => sum + (x.data?.cash_in_paise ?? 0), 0);
  const qrIn = summaries.reduce((sum, x) => sum + (x.data?.qr_paise ?? 0), 0);
  type Entry = { id: number; kind: keyof typeof t.kinds; service_name: string | null; amount_paise: number; created_at: string; created_by_name: string | null; cancelled_at: string | null; ticket_number: string | null };
  const latestEntries = (entryLists ?? []).flatMap((x) => (x.data ?? []) as Entry[])
    .filter((e) => !e.cancelled_at).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);
  const leaveLeft = (balance?.data as { allowed: number; approved: number; pending: number }[] | null)?.[0];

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
  const quickActions = (
    <section className="card tile">
      <h2>{t.quickActions}</h2>
      <div className="quick">
        <Link href="/tickets/new" className="first"><Icon name="ticket" />{t.newTicket}</Link>
        <Link href="/book"><Icon name="book" />{t.addEntry}</Link>
        <Link href="/closing"><Icon name="lock" />{t.closeDay}</Link>
        {runs
          ? <Link href="/attendance"><Icon name="clock" />{t.attendance}</Link>
          : <Link href="/attendance"><Icon name="clock" />{t.checkIn}</Link>}
      </div>
    </section>
  );

  return (
    <>
      <h1>{t.welcome}, {me.full_name}</h1>
      <Flash error={error?.message} />
      <div className={`bento${owner ? ' fit' : ''}`}>
        {!owner && (
          <>
            <section className={`card tile wide${open.length ? ' tall' : ''}`}>
              <h2 className="split">{t.ticketsInProgress} <strong className="big">{open.length}</strong></h2>
              {!open.length ? (
                <>
                  <p className="muted">{t.emptyTickets}</p>
                  <Link className="cta" href="/tickets/new">{t.newTicket}</Link>
                </>
              ) : stages.map((x) => (
                <div className="meter" key={x.label}>
                  <div><span>{x.label}</span><b>{x.n}</b></div>
                  <i style={{ width: `${(x.n / stageMax) * 100}%` }} />
                </div>
              ))}
              {(overdue.data ?? []).length > 0 && (
                <Link className="line" href="/tickets?view=overdue"><span>{t.overdueFiles}</span><span className="tag bad">{(overdue.data ?? []).length}</span></Link>
              )}
            </section>

            <section className="card tile">
              <h2>{t.receivedToday}</h2>
              <strong className="big">{rs(cashIn + qrIn)}</strong>
              <div className="mini">
                <span>{t.cashIn}</span><b>{rs(cashIn)}</b>
                <span>{t.qrReceived}</span><b>{rs(qrIn)}</b>
                <span>{t.income}</span><b>{rs(income)}</b>
              </div>
            </section>

            {!runs && <section className="card tile checkin">
              <h2>{t.myDay}</h2>
              <strong className="clock-big">{mineDay ? clock(mineDay.check_out ?? mineDay.check_in) : '—'}</strong>
              <span className={`tag ${mineDay ? 'good' : 'warn-tag'}`}>
                {!mineDay ? t.notYetIn : mineDay.check_out ? t.inAndOut(clock(mineDay.check_in), clock(mineDay.check_out)) : t.inSince(clock(mineDay.check_in))}
              </span>
              {leaveLeft && <span className="muted">{t.leaveLeft}: {leaveLeft.allowed - leaveLeft.approved - leaveLeft.pending} {t.days}</span>}
            </section>}

            <section className="card tile wide">
              <h2 className="split">{t.dueSoon} <Link href="/tickets" className="more-link">{t.tickets}</Link></h2>
              {!dueSoon.length && <p className="muted">{t.noTickets}</p>}
              {dueSoon.map((x) => (
                <Link className="line" key={x.id} href={`/tickets/${x.id}`}>
                  <span>{x.service_name} <small className="muted">{x.customer_name} · {x.number}</small></span>
                  <span className={`tag ${x.due_date < now ? 'bad' : x.due_date === now ? 'warn-tag' : ''}`}>{day(x.due_date)}</span>
                </Link>
              ))}
            </section>

            <section className="card tile wide">
              <h2 className="split">{t.latestEntries} <Link href="/book" className="more-link">{t.dayBook}</Link></h2>
              {!latestEntries.length && <p className="muted">{t.noEntries}</p>}
              {latestEntries.map((e) => (
                <Link className="line" key={e.id} href="/book">
                  <span>{e.service_name ?? t.kinds[e.kind]} <small className="muted">{[e.ticket_number, e.created_by_name].filter(Boolean).join(' · ')}</small></span>
                  <b>{rs(e.amount_paise)}</b>
                </Link>
              ))}
            </section>
          </>
        )}

        {owner && (
          <section className="card tile wide">
            <h2>{t.income7}</h2>
            <div className="headline">
              <strong className="big">{rs(thisWeek)}</strong>
              {change !== null && <span className={`tag ${change >= 0 ? 'good' : 'bad'}`}>{t.vsWeekBefore(change)}</span>}
            </div>
            <IncomeChart points={week} low />
            <p className="legend"><span /> {t.revenue} <span className="out" /> {t.ownerExpenses}</p>
          </section>
        )}

        <section className="card tile ink">
          <h2><i className="live" />{t.cashNow}</h2>
          <strong className="big">{rs(cash.reduce((s, c) => s + c.paise, 0))}</strong>
          <p className="muted">{cash.map((c) => `${c.name} ${rs(c.paise)}`).join(', ')}</p>
        </section>

        {/* the owner's first row: income, cash and the quick buttons, all seen without scrolling */}
        {owner && quickActions}

        <section className={`card tile${owner ? '' : ' tall'}`}>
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
          <section className="card tile">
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

        {!owner && quickActions}
      </div>
    </>
  );
}
