import Link from '@/lib/link';
import type { Notice } from '@/lib/form';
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

  return (
    <>
      <h1>{t.attendance}</h1>
      <Flash {...await searchParams} />
      <div className="card">
        <strong>{t.today}</strong>
        <div>{t.checkedInAt}: {mine ? clock(mine.check_in) : '—'}</div>
        <div>{t.checkedOutAt}: {mine?.check_out ? clock(mine.check_out) : '—'}</div>
      </div>
      <p className="muted">{t.scanToMark}</p>
      {me.role !== 'staff' && <p><Link href="/attendance/day">{t.attendanceDay}</Link></p>}
      <p><Link href="/attendance/leave">{t.leave}</Link></p>
      <p><Link href="/attendance/holidays">{t.holidays}</Link></p>
      {!!branches?.length && (
        <>
          <h2>{t.shopScreen}</h2>
          {branches.map((b) => (
            <p key={b.id}><Link href={`/attendance/screen?branch=${b.id}`}>{b.name}</Link></p>
          ))}
        </>
      )}
    </>
  );
}
