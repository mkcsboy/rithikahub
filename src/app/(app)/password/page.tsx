import type { Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { Field, Flash } from '@/lib/ui';
import { changePassword } from './actions';

export default async function Password({ searchParams }: { searchParams: Promise<Notice> }) {
  await requireUser();
  return (
    <>
      <h1>{t.changePassword}</h1>
      <Flash {...await searchParams} />
      <form action={changePassword} className="card narrow">
        <Field label={t.currentPassword} name="current" type="password" autoComplete="current-password" required />
        <Field label={t.newPasswordOwn} name="password" type="password" minLength={10} autoComplete="new-password" required />
        <button>{t.save}</button>
      </form>
    </>
  );
}
