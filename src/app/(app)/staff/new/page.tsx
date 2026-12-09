import { redirect } from 'next/navigation';
import type { Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { Field, Flash } from '@/lib/ui';
import { createStaff } from '../actions';
import { JobFields } from '../job-fields';

export default async function NewStaff({ searchParams }: { searchParams: Promise<Notice> }) {
  const { db, me } = await requireUser();
  if (me.role !== 'owner') redirect('/staff');
  const { data: branches } = await db.from('branches').select('id, name').eq('is_active', true).order('name');
  return (
    <>
      <h1>{t.addStaff}</h1>
      <Flash {...await searchParams} />
      <form action={createStaff} className="card">
        <Field label={t.fullName} name="full_name" required />
        <Field label={t.email} name="email" type="email" required />
        <Field label={t.newPassword} name="password" type="password" minLength={10} autoComplete="new-password" required />
        <Field label={t.phone} name="phone" type="tel" />
        <JobFields job={{}} branches={branches ?? []} />
        <button>{t.add}</button>
      </form>
    </>
  );
}
