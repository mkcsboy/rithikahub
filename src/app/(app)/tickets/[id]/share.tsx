import { headers } from 'next/headers';
import { rs } from '@/lib/day';
import { t } from '@/lib/messages';
import type { server } from '@/lib/supabase';
import { due, type Ticket } from '@/lib/tickets';
import { shareLink } from '../actions';

// The customer's private link, and a WhatsApp message with it already typed.
export async function Share({ db, ticket }: { db: Awaited<ReturnType<typeof server>>; ticket: Ticket }) {
  const { data: token } = await db.rpc('current_link', { ticket: ticket.id });
  const request = await headers();
  const host = request.get('host');
  const url = `${request.get('x-forwarded-proto') ?? 'http'}://${host}/track/${token}`;
  const message = [
    `${t.appName}: ${ticket.service_name} (${ticket.number})`,
    `${t.status}: ${t.statuses[ticket.status]}`,
    due(ticket) > 0 && `${t.balanceDue}: ${rs(due(ticket))}`,
    `${t.trackHere} ${url}`,
  ].filter(Boolean).join('\n');

  return (
    <>
      <h2>{t.customerLink}</h2>
      <div className="card">
        {token && (
          <>
            <p className="muted"><a href={url} target="_blank" rel="noreferrer">{url}</a></p>
            <p>
              <a href={`https://wa.me/91${ticket.mobile}?text=${encodeURIComponent(message)}`}
                target="_blank" rel="noreferrer">{t.sendWhatsApp}</a>
            </p>
          </>
        )}
        <form action={shareLink}>
          <input type="hidden" name="ticket" value={ticket.id} />
          <input type="hidden" name="fresh" value={String(!!token)} />
          <button className="plain">{token ? t.replaceLink : t.createLink}</button>
        </form>
      </div>
    </>
  );
}
