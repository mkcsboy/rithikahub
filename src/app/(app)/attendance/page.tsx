import Link from '@/lib/link';
import type { Notice } from '@/lib/form';
import { Icon } from '@/lib/icons';
import { t } from '@/lib/messages';
import { today } from '@/lib/day';
import { requireUser } from '@/lib/session';
import { Flash } from '@/lib/ui';
import { clock, myDay } from './today';

export default async function Attendance({ searchParams }: { searchParams: Promise<Notice> }) {
  const { db, me } = await requireUser();
  const staff = me.role === 'staff';
  // only staff mark attendance; managers and owners run the shop screen
  const mine = staff ? await myDay(db, me.id) : null;
  const { data: branches } = me.role === 'staff'
    ? { data: null }
    : await db.from('branches').select('id, name').eq('is_active', true).order('name');
  // 14-day heat-map, one database call per branch
  const days = Array.from({ length: 14 }, (_, back) =>
    new Date(Date.parse(today()) - (13 - back) * 86400000).toISOString().slice(0, 10));
  type Cell = { day: string; profile_id: string; full_name: string; state: keyof typeof t.states };
  const ranges = await Promise.all((branches ?? []).map((b) =>
    db.rpc('attendance_range', { branch: b.id, first_day: days[0], last_day: days[13] })));
  const people = new Map<string, { name: string; states: Map<string, Cell['state']> }>();
  for (const r of ranges) for (const c of (r.data ?? []) as Cell[]) {
    const p = people.get(c.profile_id) ?? { name: c.full_name, states: new Map() };
    // someone in two branches: a day counts once, real attendance wins
    if (!p.states.has(c.day) || c.state === 'present' || c.state === 'late') p.states.set(c.day, c.state);
    people.set(c.profile_id, p);
  }
  const weekday = (d: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'narrow', timeZone: 'UTC' }).format(new Date(d));
  const date = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date());

  return (
    <>
      <h1>{t.attendance}</h1>
      <Flash {...await searchParams} />
      <div className={staff ? 'att-grid' : undefined}>
        {staff && <section className="card checkin">
          <div className="muted">{t.today}, {date}</div>
          <strong className="clock-big">{mine ? clock(mine.check_out ?? mine.check_in) : '—'}</strong>
          <span className={`tag ${mine ? 'good' : 'warn-tag'}`}>
            {!mine ? t.notYetIn : mine.check_out ? t.inAndOut(clock(mine.check_in), clock(mine.check_out)) : t.inSince(clock(mine.check_in))}
          </span>
          <p className="muted">{t.scanToMark}</p>
        </section>}

        <section className="card">
          <div className="quick">
            {me.role !== 'staff' && <Link href="/attendance/day"><Icon name="users" />{t.attendanceDay}</Link>}
            <Link href="/attendance/leave"><Icon name="clock" />{t.leave}</Link>
            <Link href="/attendance/holidays"><Icon name="book" />{t.holidays}</Link>
          </div>
          {!!branches?.length && (
            <>
              <h2>{t.shopScreen}</h2>
              <div className="people">
                {branches.map((b) => (
                  <Link key={b.id} className="person-chip" href={`/attendance/screen?branch=${b.id}`}>
                    <Icon name="shop" />{b.name}
                  </Link>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      {people.size > 0 && (
        <section className="card heat-card">
          <h2 className="split">{t.attendance} <span className="muted">{t.lastTwoWeeks}</span></h2>
          <div className="heat" style={{ gridTemplateColumns: `minmax(90px, 140px) repeat(14, minmax(14px, 34px))` }}>
            <span />
            {days.map((d) => <span key={d} className="hd">{weekday(d)}</span>)}
            {[...people.values()].sort((a, b) => a.name.localeCompare(b.name)).map((p) => (
              <div key={p.name} className="heat-row">
                <span className="hn">{p.name}</span>
                {days.map((d) => {
                  const s = p.states.get(d);
                  return <b key={d} className={`hs ${s ?? 'none'}`} title={`${p.name}, ${d}: ${s ? t.states[s] : '—'}`} />;
                })}
              </div>
            ))}
          </div>
          <div className="heat-key">
            {(['present', 'late', 'absent', 'on_leave', 'weekly_off'] as const).map((s) => (
              <span key={s}><b className={`hs ${s}`} />{t.states[s]}</span>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
