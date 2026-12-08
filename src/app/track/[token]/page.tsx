import type { Metadata } from 'next';
import { rs } from '@/lib/day';
import type { Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { admin } from '@/lib/supabase';
import { day, FILE_ACCEPT, type Status } from '@/lib/tickets';
import { Field, Flash } from '@/lib/ui';
import { agree, sendCopy } from './actions';

// Not for search engines, and the address must not travel to other sites.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: 'no-referrer' };

type Tracked = {
  number: string; branch: string; service: string; status: Status; due_date: string; balance_paise: number;
  consented: boolean;
  documents: { id: number; name: string; sent: boolean }[];
  timeline: { status: Status; at: string }[];
};

export default async function Track({ params, searchParams }: {
  params: Promise<{ token: string }>; searchParams: Promise<Notice>;
}) {
  const { token } = await params;
  const { data } = /^[0-9a-f]{32}$/.test(token)
    ? await admin().rpc('track_ticket', { link: token })
    : { data: null };
  const ticket = data as Tracked | null;
  if (!ticket) return <main><h1>{t.appName}</h1><p>{t.linkNotWorking}</p></main>;

  const open = !['delivered', 'cancelled', 'rejected'].includes(ticket.status);
  const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
  const hidden = <input type="hidden" name="link" value={token} />;

  return (
    <main>
      <h1>{ticket.number}</h1>
      <Flash {...await searchParams} />
      <div className="card">
        <strong>{ticket.service}</strong>
        <div className="muted">{ticket.branch}</div>
        <div>{t.status}: <strong>{t.statuses[ticket.status]}</strong></div>
        {open && <div className="muted">{t.expectedBy} {day(ticket.due_date)}</div>}
        <div>{t.balanceDue}: <strong>{rs(ticket.balance_paise)}</strong></div>
      </div>

      {open && !!ticket.documents.length && (
        <>
          <h2>{t.pendingDocuments}</h2>
          <ul>
            {ticket.documents.map((d) => <li key={d.id}>{d.name}{d.sent && ` (${t.beingChecked})`}</li>)}
          </ul>
        </>
      )}

      {open && !ticket.consented && (
        <form action={agree} className="card">
          {hidden}
          <label className="check">
            <input type="checkbox" required /> {t.customerConsent}
          </label>
          <button>{t.agreeAndSend}</button>
        </form>
      )}
      {open && ticket.consented && (
        <form action={sendCopy} className="card" key={ticket.documents.filter((d) => d.sent).length}>
          {hidden}
          <label>
            {t.whichDocument}
            <select name="document">
              {ticket.documents.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="">{t.otherDocument}</option>
            </select>
          </label>
          <Field label={t.copyFile} name="file" type="file" accept={FILE_ACCEPT} required />
          <button>{t.upload}</button>
        </form>
      )}

      <h2>{t.progress}</h2>
      <ul className="muted">
        {ticket.timeline.map((e) => (
          <li key={e.at}>{when.format(new Date(e.at))}: {t.statuses[e.status]}</li>
        ))}
      </ul>
    </main>
  );
}
