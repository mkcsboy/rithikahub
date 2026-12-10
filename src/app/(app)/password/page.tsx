import type { Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { Field, Flash } from '@/lib/ui';
import { changePassword, saveWhatsApp, stopWhatsApp } from './actions';

export default async function Password({ searchParams }: { searchParams: Promise<Notice & { sent?: string }> }) {
  const { db, me } = await requireUser();
  const { sent, ...notice } = await searchParams;
  const owner = me.role === 'owner';
  const [alert, profile] = owner ? await Promise.all([
    db.from('owner_alerts').select('phone').eq('profile_id', me.id).maybeSingle().then((r) => r.data),
    db.from('profiles').select('phone').eq('id', me.id).maybeSingle().then((r) => r.data),
  ]) : [null, null];
  return (
    <>
      <h1>{t.changePassword}</h1>
      {sent && !notice.error ? <p className="flash" role="status">{t.whatsappSaved}</p> : <Flash {...notice} />}
      <form action={changePassword} className="card narrow">
        <Field label={t.currentPassword} name="current" type="password" autoComplete="current-password" required />
        <Field label={t.newPasswordOwn} name="password" type="password" minLength={10} autoComplete="new-password" required />
        <button>{t.save}</button>
      </form>
      {owner && (
        <section className="card narrow">
          <h2>{t.whatsappReport}</h2>
          <p className="muted">{t.whatsappHelp}</p>
          <form action={saveWhatsApp}>
            <Field label={t.whatsappNumber} name="phone" type="tel" inputMode="tel" defaultValue={alert?.phone ?? profile?.phone ?? ''} required />
            <Field label={t.whatsappKey} name="api_key" autoComplete="off" maxLength={64} required />
            <button>{t.save}</button>
          </form>
          {alert && <form action={stopWhatsApp}><button className="plain">{t.whatsappOff}</button></form>}
        </section>
      )}
    </>
  );
}
