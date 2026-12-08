import { t } from '@/lib/messages';
import { Field } from '@/lib/ui';

type Job = {
  role?: string; designation?: string | null; joining_date?: string | null;
  shift_start?: string | null; shift_end?: string | null; branchIds?: string[];
  weekly_off?: number | null;
};

// Fields only the owner sets.
export function JobFields({ job, branches }: { job: Job; branches: { id: string; name: string }[] }) {
  return (
    <>
      <label>
        {t.role}
        <select name="role" defaultValue={job.role ?? 'staff'}>
          {Object.entries(t.roles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <fieldset>
        <legend>{t.branches}</legend>
        {branches.map((b) => (
          <label className="check" key={b.id}>
            <input type="checkbox" name="branch" value={b.id} defaultChecked={job.branchIds?.includes(b.id)} />
            {b.name}
          </label>
        ))}
      </fieldset>
      <Field label={t.designation} name="designation" defaultValue={job.designation ?? ''} />
      <Field label={t.joiningDate} name="joining_date" type="date" defaultValue={job.joining_date ?? ''} />
      <Field label={t.shiftStart} name="shift_start" type="time" defaultValue={job.shift_start ?? ''} />
      <Field label={t.shiftEnd} name="shift_end" type="time" defaultValue={job.shift_end ?? ''} />
      <label>
        {t.weeklyOff}
        <select name="weekly_off" defaultValue={job.weekly_off ?? ''}>
          <option value="">{t.noWeeklyOff}</option>
          {t.weekdays.map((name, number) => <option key={name} value={number}>{name}</option>)}
        </select>
      </label>
    </>
  );
}
