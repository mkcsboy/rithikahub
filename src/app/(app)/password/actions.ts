'use server';

import { done } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';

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
