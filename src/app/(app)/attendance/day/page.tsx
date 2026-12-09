import { DayPicker, pickDay, type DayQuery } from '@/lib/day';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { Avatar, Field, Flash } from '@/lib/ui';
import { correctAttendance } from '../actions';
import { clock } from '../today';

type Row = {
  profile_id: string; full_name: string; check_in: string | null; check_out: string | null;
  at_branch: string | null; state: keyof typeof t.states; holiday: string | null;
};
type Correction = {
  id: number; profile_id: string; old_check_in: string | null; old_check_out: string | null;
  new_check_in: string; new_check_out: string | null; reason: string; corrected_at: string; corrected_by_name: string;
};

const tone: Partial<Record<Row['state'], string>> = { present: 'good', late: 'warn-tag', absent: 'bad', not_yet: 'warn-tag' };

// "09:30" in Indian time, as a time box wants it
const boxTime = (at: string | null) =>
  at ? new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(at)) : '';
const span = (from: string | null, to: string | null) =>
  from ? `${clock(from)} – ${to ? clock(to) : '…'}` : '—';

export default async function AttendanceDay({ searchParams }: { searchParams: Promise<DayQuery> }) {
  const query = await searchParams;
  const { db, me } = await requireUser();
  if (me.role === 'staff') return <p>{t.notAllowed}</p>;
  const { branches, branch, date } = await pickDay(db, query);
  if (!branch) return <p>{t.noBranch}</p>;

  const [{ data }, { data: corrections }] = await Promise.all([
    db.rpc('attendance_day', { branch: branch.id, day: date }),
    db.rpc('correction_list', { branch: branch.id, day: date }),
  ]);
  const rows = (data ?? []) as Row[];

  return (
    <>
      <h1>{t.attendanceDay}</h1>
      <DayPicker branches={branches} branch={branch.id} date={date} />
      <Flash ok={query.ok} error={query.error} />
      {rows[0]?.holiday && <p>{t.states.holiday}: {rows[0].holiday}</p>}
      <p className="people">
        {Object.entries(t.states)
          .map(([key, label]) => [key as Row['state'], label, rows.filter((r) => r.state === key).length] as const)
          .filter(([, , n]) => n > 0)
          .map(([key, label, n]) => <span key={key} className={`tag ${tone[key] ?? ''}`}>{label} {n}</span>)}
      </p>
      {!rows.length && <p>{t.nobodyHere}</p>}
      <div className="card">
      {rows.map((r) => (
        <div className="att-row" key={r.profile_id}>
          <div className="att-head">
            <Avatar name={r.full_name} />
            <div>
              <strong>{r.full_name}</strong>
              <div className="muted">
                {span(r.check_in, r.check_out)}
                {r.at_branch && r.at_branch !== branches.find((b) => b.id === branch.id)?.name && ` · ${r.at_branch}`}
              </div>
            </div>
            <span className={`tag ${tone[r.state] ?? ''}`}>{t.states[r.state]}</span>
          </div>
          {(corrections as Correction[] | null)?.filter((c) => c.profile_id === r.profile_id).map((c) => (
            <div className="muted" key={c.id}>
              {t.corrected} {c.corrected_by_name}: {span(c.old_check_in, c.old_check_out)} → {span(c.new_check_in, c.new_check_out)} ({c.reason})
            </div>
          ))}
          {(me.role === 'owner' || r.profile_id !== me.id) && (
            <details>
              <summary>{t.correct}</summary>
              <form action={correctAttendance}>
                <input type="hidden" name="branch" value={branch.id} />
                <input type="hidden" name="date" value={date} />
                <input type="hidden" name="person" value={r.profile_id} />
                <Field label={t.checkedInAt} name="time_in" type="time" defaultValue={boxTime(r.check_in)} required />
                <Field label={t.checkedOutAt} name="time_out" type="time" defaultValue={boxTime(r.check_out)} />
                <Field label={t.reason} name="reason" required />
                <button className="plain">{t.save}</button>
              </form>
            </details>
          )}
        </div>
      ))}
      </div>
    </>
  );
}
