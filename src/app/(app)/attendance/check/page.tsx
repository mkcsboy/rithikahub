import type { Notice } from '@/lib/form';
import { LocationButton } from '@/lib/location';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { Flash } from '@/lib/ui';
import { markAttendance } from '../actions';
import { clock, myDay } from '../today';

type Query = Notice & { b?: string; c?: string };

// Opened by scanning the shop screen.
export default async function Check({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { db, me } = await requireUser();
  const { data: branch } = await db.from('branches').select('id, name').eq('id', query.b ?? '').maybeSingle();
  const mine = await myDay(db, me.id);
  const way = mine ? 'out' : 'in';

  return (
    <>
      <h1>{t.attendance}</h1>
      <Flash error={query.error} />
      {!branch || !query.c ? (
        <p>{t.scanToMark}</p>
      ) : mine?.check_out ? (
        <p>{t.doneToday}</p>
      ) : (
        <form action={markAttendance} className="card">
          <input type="hidden" name="branch" value={branch.id} />
          <input type="hidden" name="code" value={query.c} />
          <input type="hidden" name="way" value={way} />
          <p>
            <strong>{branch.name}</strong>
            {mine && <span className="muted"> · {t.checkedInAt} {clock(mine.check_in)}</span>}
          </p>
          <LocationButton label={way === 'in' ? t.checkIn : t.checkOut} />
        </form>
      )}
    </>
  );
}
