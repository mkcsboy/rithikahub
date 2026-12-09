import Link from '@/lib/link';
import type { Notice } from '@/lib/form';
import { Icon } from '@/lib/icons';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { Flash } from '@/lib/ui';
import { clock, myDay } from './today';

export default async function Attendance({ searchParams }: { searchParams: Promise<Notice> }) {
  const { db, me } = await requireUser();
  const mine = await myDay(db, me.id);
  const { data: branches } = me.role === 'staff'
    ? { data: null }
    : await db.from('branches').select('id, name').eq('is_active', true).order('name');
  const date = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date());

  return (
    <>
      <h1>{t.attendance}</h1>
      <Flash {...await searchParams} />
      <div className="att-grid">
        <section className="card checkin">
          <div className="muted">{t.today}, {date}</div>
          <strong className="clock-big">{mine ? clock(mine.check_out ?? mine.check_in) : '—'}</strong>
          <span className={`tag ${mine ? 'good' : 'warn-tag'}`}>
            {!mine ? t.notYetIn : mine.check_out ? t.inAndOut(clock(mine.check_in), clock(mine.check_out)) : t.inSince(clock(mine.check_in))}
          </span>
          <p className="muted">{t.scanToMark}</p>
        </section>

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
    </>
  );
}
