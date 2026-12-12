import { redirect, RedirectType } from 'next/navigation';
import { t } from './messages';

export const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
export const optional = (form: FormData, key: string) => text(form, key) || null;
export const paise = (rupees: string | null) => (rupees === null ? null : Math.round(Number(rupees) * 100));
export const rupees = (value: number | null) => (value === null ? '' : (value / 100).toFixed(2));

// Return to a page with the result of a database call.
// It replaces the page in the history, so Back skips the save and goes where the person came from.
export function done(path: string, error?: { code?: string; message: string } | null): never {
  const next = path.includes('?') ? '&' : '?';
  if (!error) redirect(`${path}${next}ok=1`, RedirectType.replace);
  const raw = error.code === '42501' ? t.notAllowed
    : error.message.includes('services_name_work_key') ? t.duplicateService : error.message;
  const message = raw.charAt(0).toUpperCase() + raw.slice(1) + (/[.!?]$/.test(raw) ? '' : '.');
  redirect(`${path}${next}error=${encodeURIComponent(message)}`, RedirectType.replace);
}

export type Notice = { ok?: string; error?: string };
