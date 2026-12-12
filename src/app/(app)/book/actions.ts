'use server';

import { done, optional, paise, text } from '@/lib/form';
import { requireUser } from '@/lib/session';

const back = (form: FormData) =>
  `/book?branch=${text(form, 'branch')}&date=${text(form, 'date')}&kind=${text(form, 'kind')}`;

export async function addEntry(form: FormData) {
  const { db } = await requireUser();
  const { error } = await db.from('entries').insert({
    branch_id: text(form, 'branch'),
    business_date: text(form, 'date'),
    kind: text(form, 'kind'),
    service_id: optional(form, 'service'),
    amount_paise: paise(optional(form, 'amount')),
    charge_paise: paise(optional(form, 'charge')) ?? 0,
    pay_mode: optional(form, 'pay_mode') ?? 'cash',
    charge_mode: optional(form, 'charge_mode') ?? 'cash',
    // left out, the database uses the service's usual deduction
    ...(optional(form, 'cost') !== null && { cost_paise: paise(optional(form, 'cost')) }),
    ...(optional(form, 'quantity') !== null && { quantity: Number(text(form, 'quantity')) }),
    note: optional(form, 'note'),
  });
  done(back(form), error);
}

export async function cancelEntry(form: FormData) {
  const { db } = await requireUser();
  const { error } = await db.rpc('cancel_entry', { entry: Number(text(form, 'id')), reason: text(form, 'reason') });
  done(back(form), error);
}
