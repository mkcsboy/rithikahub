import type { ReactNode } from 'react';
import Link from '@/lib/link';
import { rupees } from './form';
import { t } from './messages';
import type { server } from './supabase';

export type DayQuery = { branch?: string; date?: string; kind?: string; ok?: string; error?: string };
export type Summary = {
  opening_paise: number; expected_paise: number; cash_in_paise: number; cash_out_paise: number;
  qr_paise: number; income_paise: number; expense_paise: number;
};

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
export const rs = (value: number) => `${value < 0 ? '−' : ''}₹${rupees(Math.abs(value))}`;

// The branch and date a page is about. Row Level Security limits the branch list.
export async function pickDay(db: Awaited<ReturnType<typeof server>>, query: DayQuery) {
  const { data } = await db.from('branches').select('id, name, opening_cash_paise').eq('is_active', true).order('name');
  const branches = (data ?? []) as { id: string; name: string; opening_cash_paise: number }[];
  const branch = branches.find((b) => b.id === query.branch) ?? branches[0];
  const date = /^\d{4}-\d{2}-\d{2}$/.test(query.date ?? '') ? query.date! : today();
  return { branches, branch, date };
}

export function DayPicker({ branches, branch, date }: {
  branches: { id: string; name: string }[]; branch: string; date: string;
}) {
  return (
    <form method="get" className="row">
      <label>
        {t.branch}
        <select name="branch" defaultValue={branch}>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      <label>
        {t.date}
        <input type="date" name="date" defaultValue={date} max={today()} />
      </label>
      <button className="plain">{t.show}</button>
    </form>
  );
}

// Warnings about these figures sit inside the same box.
export function Totals({ rows, children }: { rows: [string, number, boolean?][]; children?: ReactNode }) {
  return (
    <div className="card">
      <dl className="totals">
        {rows.map(([label, value, strong]) => (
          <div key={label} className={strong ? 'strong' : undefined}>
            <dt>{label}</dt>
            <dd>{rs(value)}</dd>
          </div>
        ))}
      </dl>
      {children && <p className="totals-notes">{children}</p>}
    </div>
  );
}

export function DayTabs({ page, branch, date }: { page: 'book' | 'closing'; branch: string; date: string }) {
  return (
    <p className="chips">
      <Link href={`/book?branch=${branch}&date=${date}`} aria-current={page === 'book' ? 'page' : undefined}>{t.dayBook}</Link>
      <Link href={`/closing?branch=${branch}&date=${date}`} aria-current={page === 'closing' ? 'page' : undefined}>{t.closing}</Link>
    </p>
  );
}

// A row of number cards; the first one is the dark, most important one.
// One box: the main figure large, the others beside it (in rows on a phone).
export function Stats({ cards }: { cards: { label: string; value: number; note?: string }[] }) {
  return (
    <div className="card summary">
      {cards.map((c, i) => (
        <div key={c.label} className={i ? 'summary-item' : 'summary-main'}>
          <div className="muted">{c.label}</div>
          <strong className={i ? undefined : 'big'}>{rs(c.value)}</strong>
          {c.note && <div className="muted">{c.note}</div>}
        </div>
      ))}
    </div>
  );
}
