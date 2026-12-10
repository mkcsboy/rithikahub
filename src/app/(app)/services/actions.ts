'use server';

import { done, optional, paise, text } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';

export async function saveService(form: FormData) {
  const { db } = await requireUser();
  const id = text(form, 'id');
  const days = optional(form, 'expected_days');
  const months = optional(form, 'renewal_months');
  const type = optional(form, 'needs_ticket'); // sent by the owner's form only
  const row = {
    ...(type && { needs_ticket: type === 'true' }),
    name: text(form, 'name'),
    category: text(form, 'category'),
    actual_cost_paise: paise(optional(form, 'cost')),
    price_paise: paise(optional(form, 'price')),
    expected_days: days === null ? null : Number(days),
    renewal_period_months: months === null ? null : Number(months),
    required_documents: text(form, 'documents').split('\n').map((d) => d.trim()).filter(Boolean),
  };
  const { data, error } = id
    ? await db.from('services').update(row).eq('id', id).select('id')
    : await db.from('services').insert(row).select('id');
  done('/services', error ?? (data?.length ? null : { message: t.notAllowed }));
}

export async function toggleService(form: FormData) {
  const { db } = await requireUser();
  const { data, error } = await db.from('services')
    .update({ is_active: text(form, 'active') === 'true' }).eq('id', text(form, 'id')).select('id');
  done('/services', error ?? (data?.length ? null : { message: t.notAllowed }));
}
