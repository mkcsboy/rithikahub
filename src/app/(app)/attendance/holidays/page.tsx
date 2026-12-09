import { done, text, type Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { day } from '@/lib/tickets';
import { Empty, Field, Flash } from '@/lib/ui';

// The database allows these writes for the owner only.
async function addHoliday(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const { error } = await db.from('holidays').insert({ day: text(form, 'day'), name: text(form, 'name') });
  done('/attendance/holidays', error);
}

async function removeHoliday(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const { data, error } = await db.from('holidays').delete().eq('day', text(form, 'day')).select('day');
  done('/attendance/holidays', error ?? (data?.length ? null : { message: t.notAllowed }));
}

export default async function Holidays({ searchParams }: { searchParams: Promise<Notice> }) {
  const { db, me } = await requireUser();
  const { data } = await db.from('holidays').select('day, name').order('day', { ascending: false }).limit(100);
  const owner = me.role === 'owner';

  return (
    <>
      <h1>{t.holidays}</h1>
      <Flash {...await searchParams} />
      {!data?.length && <Empty icon="book" title={t.noHolidays} hint={t.emptyHolidays} />}
      {data?.map((h) => (
        <div className="card row" key={h.day}>
          <span><strong>{day(h.day)}</strong> {h.name}</span>
          {owner && (
            <form action={removeHoliday}>
              <input type="hidden" name="day" value={h.day} />
              <button className="plain">{t.remove}</button>
            </form>
          )}
        </div>
      ))}
      {owner && (
        <form action={addHoliday} className="card">
          <Field label={t.date} name="day" type="date" required />
          <Field label={t.name} name="name" required />
          <button>{t.add}</button>
        </form>
      )}
    </>
  );
}
