'use server';

import { done, optional, paise, text } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';

const back = (form: FormData) => `/closing?branch=${text(form, 'branch')}&date=${text(form, 'date')}`;

export async function closeDay(form: FormData) {
  const { db } = await requireUser();
  const { error } = await db.rpc('close_day', {
    branch: text(form, 'branch'),
    day: text(form, 'date'),
    counted: paise(optional(form, 'counted')),
    why: optional(form, 'note'),
  });
  done(back(form), error);
}

export async function verifyClosing(form: FormData) {
  const { db } = await requireUser();
  const { error } = await db.rpc('verify_closing', { closing: Number(text(form, 'id')) });
  done(back(form), error);
}

export async function saveReadings(form: FormData) {
  const { db } = await requireUser();
  const rows = (['start', 'end'] as const).flatMap((moment) => {
    const balance = optional(form, moment);
    // only save what was typed and is different from what is already recorded
    if (balance === null || balance === text(form, `was_${moment}`)) return [];
    return [{ wallet_id: text(form, 'wallet'), business_date: text(form, 'date'), moment, balance_paise: paise(balance) }];
  });
  const { error } = rows.length ? await db.from('wallet_readings').insert(rows) : { error: null };
  done(back(form), error);
}

// The database allows these two for the owner only.
export async function addWallet(form: FormData) {
  const { db } = await requireUser();
  const { error } = await db.from('wallets').insert({
    branch_id: text(form, 'branch'),
    name: text(form, 'name'),
    low_balance_paise: paise(optional(form, 'low')) ?? 0,
  });
  done(back(form), error);
}

export async function saveOpening(form: FormData) {
  const { db } = await requireUser();
  const { data, error } = await db.from('branches')
    .update({ opening_cash_paise: paise(optional(form, 'opening')) })
    .eq('id', text(form, 'branch')).select('id');
  done(back(form), error ?? (data?.length ? null : { message: t.notAllowed }));
}
