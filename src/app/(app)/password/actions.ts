'use server';

import { done, text } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { sendWhatsApp } from '../../../../worker/report.mjs';

export async function changePassword(form: FormData) {
  const { db } = await requireUser();
  const current = String(form.get('current'));
  const password = String(form.get('password'));
  if (password.length < 10 || /^\d+$/.test(password)) done('/password', { message: t.weakPassword });
  // someone using a phone that was left signed in must still know the old password
  const { data: { user } } = await db.auth.getUser();
  const check = await db.auth.signInWithPassword({ email: user!.email!, password: current });
  if (check.error) done('/password', { message: t.wrongPassword });
  const { error } = await db.auth.updateUser({ password });
  done('/password', error);
}

// The owner's own number and CallMeBot key for the daily report. A test message proves they work.
export async function saveWhatsApp(form: FormData) {
  const { db, me } = await requireUser();
  if (me.role !== 'owner') done('/password', { message: t.notAllowed });
  const digits = text(form, 'phone').replace(/\D/g, '');
  const phone = '+' + (digits.length === 10 ? '91' + digits : digits);
  const key = text(form, 'api_key');
  if (!(await sendWhatsApp(phone, key, t.whatsappTest).catch(() => false))) done('/password', { message: t.whatsappFailed });
  const { error } = await db.from('owner_alerts')
    .upsert({ profile_id: me.id, phone, api_key: key, updated_at: new Date().toISOString() });
  if (error) done('/password', error);
  done('/password?sent=1');
}

export async function stopWhatsApp() {
  const { db, me } = await requireUser();
  const { error } = await db.from('owner_alerts').delete().eq('profile_id', me.id);
  done('/password', error);
}
