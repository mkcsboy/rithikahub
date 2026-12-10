import Link from '@/lib/link';
import { notFound } from 'next/navigation';
import { rs } from '@/lib/day';
import { rupees, type Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { photoLinks } from '@/lib/photos';
import { requireUser } from '@/lib/session';
import { day } from '@/lib/tickets';
import { Avatar, Field, Flash } from '@/lib/ui';
import { addSalary, resetPhone, saveBasic, saveJob, setActive, setPassword, uploadPhoto } from '../actions';
import { JobFields } from '../job-fields';

export default async function StaffProfile({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Notice>;
}) {
  const { id } = await params;
  const { db, me } = await requireUser();
  // Row Level Security returns nothing for a person the caller may not see.
  const { data: person } = await db.from('profiles')
    .select('id, full_name, email, phone, role, is_active, staff_details(*), staff_branches(branch_id, branches(name))')
    .eq('id', id).maybeSingle<any>();
  if (!person) notFound();

  const details = person.staff_details ?? {};
  const owner = me.role === 'owner';
  const { data: canEdit } = await db.rpc('can_manage_staff', { target: id });
  const canEditEmail = owner || (me.role === 'branch_manager' && canEdit && id !== me.id);
  const photo = details.photo_path ? (await photoLinks(db, [details.photo_path])).get(details.photo_path) : null;
  const branchNames = person.staff_branches.map((s: any) => s.branches?.name).filter(Boolean).join(', ');

  const salary = owner
    ? (await db.from('staff_salary').select('id, salary_amount_paise, effective_from, notes')
        .eq('profile_id', id).order('effective_from', { ascending: false })).data
    : null;
  const branches = owner ? (await db.from('branches').select('id, name').order('name')).data : null;
  // empty for anyone who may not see it
  const { data: work } = await db.rpc('staff_performance', { target: id });
  const performance = work as {
    handled: number; pending: number; overdue: number;
    mismatches: { branch: string; branch_id: string; date: string; difference: number }[];
  } | null;

  return (
    <>
      <h1>{person.full_name}</h1>
      <Flash {...await searchParams} />

      <h2>{t.idCard}</h2>
      <div className="card idcard person">
        <Avatar name={person.full_name} src={photo} large />
        <div>
          <strong>{person.full_name}</strong>
          <div>{details.staff_code}</div>
          <div className="muted">{details.designation ?? t.roles[person.role as keyof typeof t.roles]}</div>
          <div className="muted">{branchNames}</div>
          <div className="muted">{t.appName}{person.is_active ? '' : ` · ${t.disabled}`}</div>
        </div>
      </div>

      {performance && (
        <>
          <h2>{t.performance}</h2>
          <div className="stats three">
            <div className="card"><div className="muted">{t.ticketsHandled}</div><strong className="big">{performance.handled}</strong></div>
            <div className="card"><div className="muted">{t.ticketsPending}</div><strong className="big">{performance.pending}</strong></div>
            <div className="card"><div className="muted">{t.overdueFiles}</div><strong className={`big${performance.overdue ? ' bad-text' : ''}`}>{performance.overdue}</strong></div>
          </div>
          <div className="card">
            <strong>{t.cashMismatches}</strong>
            {!performance.mismatches.length && <div>{t.none}</div>}
            {performance.mismatches.map((m) => (
              <div key={`${m.branch_id} ${m.date}`}>
                <Link href={`/closing?branch=${m.branch_id}&date=${m.date}`}>{day(m.date)}, {m.branch}</Link>
                {' '}<span className="warn">{rs(m.difference)}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {canEdit && (
        <>
          <h2>{t.basicDetails}</h2>
          <form action={saveBasic} className="card">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="current_email" value={person.email} />
            <Field label={t.fullName} name="full_name" defaultValue={person.full_name} required />
            <Field label={t.email} name="email" type="email" defaultValue={person.email} readOnly={!canEditEmail} />
            <Field label={t.phone} name="phone" type="tel" defaultValue={person.phone ?? ''} />
            <Field label={t.emergencyName} name="emergency_name" defaultValue={details.emergency_contact_name ?? ''} />
            <Field label={t.emergencyPhone} name="emergency_phone" type="tel" defaultValue={details.emergency_contact_phone ?? ''} />
            <button>{t.save}</button>
          </form>
          <form action={uploadPhoto} className="card">
            <input type="hidden" name="id" value={id} />
            <Field label={t.photo} name="photo" type="file" accept="image/jpeg,image/png,image/webp" required />
            <button>{t.upload}</button>
          </form>
        </>
      )}

      {(owner || (me.role === 'branch_manager' && canEdit && id !== me.id)) && (
        <form action={resetPhone}>
          <input type="hidden" name="id" value={id} />
          <p><button className="plain">{t.resetPhone}</button></p>
        </form>
      )}

      {owner && (
        <>
          <h2>{t.jobDetails}</h2>
          <form action={saveJob} className="card">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="current_email" value={person.email} />
            <input type="hidden" name="full_name" value={person.full_name} />
            <input type="hidden" name="phone" value={person.phone ?? ''} />
            <JobFields
              job={{ ...details, role: person.role, branchIds: person.staff_branches.map((s: any) => s.branch_id) }}
              branches={branches ?? []}
            />
            <button>{t.save}</button>
          </form>

          {/* only staff are paid a salary here; managers and owners are not */}
          {person.role === 'staff' && <>
          <h2>{t.salary}</h2>
          {salary?.map((s) => (
            <div className="card" key={s.id}>
              ₹{rupees(s.salary_amount_paise)} <span className="muted">{s.effective_from} {s.notes}</span>
            </div>
          ))}
          <form action={addSalary} className="card">
            <input type="hidden" name="id" value={id} />
            <Field label={t.salaryAmount} name="amount" type="number" min="0" step="0.01" required />
            <Field label={t.effectiveFrom} name="effective_from" type="date" required />
            <Field label={t.notes} name="notes" />
            <button>{t.add}</button>
          </form>
          </>}

          {person.role !== 'owner' && (
            <>
              <h2>{t.setPassword}</h2>
              <form action={setPassword} className="card">
                <input type="hidden" name="id" value={id} />
                <p className="muted">{t.setPasswordHelp}</p>
                <Field label={t.newPasswordOwn} name="password" type="text" minLength={10} autoComplete="new-password" required />
                <button>{t.save}</button>
              </form>
            </>
          )}

          {id !== me.id && (
            <form action={setActive}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="active" value={String(!person.is_active)} />
              <button className="plain">{person.is_active ? t.deactivate : t.activate}</button>
            </form>
          )}
        </>
      )}
    </>
  );
}
