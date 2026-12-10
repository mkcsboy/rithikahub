'use server';

import { cookies } from 'next/headers';
import { done, optional, text } from '@/lib/form';
import { requireUser } from '@/lib/session';

// A random mark kept on the phone, so one person's attendance comes from one phone.
async function phoneToken() {
  const store = await cookies();
  const token = store.get('rh_phone')?.value ?? crypto.randomUUID();
  store.set('rh_phone', token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: 400 * 24 * 60 * 60,
    secure: process.env.NODE_ENV === 'production',
  });
  return token;
}

export async function markAttendance(form: FormData) {
  const { db } = await requireUser();
  const branch = text(form, 'branch');
  const code = text(form, 'code');
  const number = (key: string) => (optional(form, key) === null ? null : Number(text(form, key)));
  const { error } = await db.rpc('mark_attendance', {
    branch, code, way: text(form, 'way'), phone: await phoneToken(), lat: number('lat'), lng: number('lng'),
  });
  done(error ? `/attendance/check?b=${encodeURIComponent(branch)}&c=${encodeURIComponent(code)}` : '/attendance', error);
}

export async function correctAttendance(form: FormData) {
  const { db } = await requireUser();
  const branch = text(form, 'branch');
  const date = text(form, 'date');
  const { error } = await db.rpc('correct_attendance', {
    target: text(form, 'person'), branch, day: date,
    time_in: text(form, 'time_in'), time_out: optional(form, 'time_out'), reason: text(form, 'reason'),
  });
  done(`/attendance/day?branch=${branch}&date=${date}`, error);
}

// The shop screen was closed or left: its code stops working at once.
export async function closeScreen(branch: string) {
  const { db } = await requireUser();
  await db.rpc('close_screen', { branch });
}

export async function closeScreenAndLeave(form: FormData) {
  await closeScreen(text(form, 'branch'));
  done('/attendance');
}
