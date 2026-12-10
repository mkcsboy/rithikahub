import { notFound } from 'next/navigation';
import Link from '@/lib/link';
import { Icon } from '@/lib/icons';
import { rs, Totals } from '@/lib/day';
import { rupees, type Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { day, due, PayMode, type Status, type Ticket } from '@/lib/tickets';
import { Field, Flash } from '@/lib/ui';
import { Copies } from './copies';
import { addNote, cancelMoney, payTicket, refundTicket, setDocument, setStatus, takeTicket } from '../actions';

type Money = {
  id: number; kind: 'ticket_payment' | 'refund'; amount_paise: number; pay_mode: 'cash' | 'qr'; note: string | null;
  created_at: string; created_by_name: string; cancelled_at: string | null; cancel_reason: string | null;
};
type Event = { id: number; status: Status | null; note: string | null; created_at: string; created_by_name: string | null };

export default async function TicketPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Notice>;
}) {
  const { id } = await params;
  const { db, me } = await requireUser();
  // Row rules return nothing for another branch's ticket.
  const { data } = await db.rpc('ticket_list', { view_name: 'all', one_ticket: id });
  const ticket = (data as Ticket[] | null)?.[0];
  if (!ticket) notFound();

  const [{ data: documents }, { data: money }, { data: history }, { data: consent }] = await Promise.all([
    db.from('ticket_documents').select('id, name, received_at').eq('ticket_id', id).order('id'),
    db.rpc('ticket_money', { ticket: id }),
    db.rpc('ticket_history', { ticket: id }),
    db.from('tickets').select('consent_at').eq('id', id).single(),
  ]);
  const closed = ticket.status === 'cancelled' || ticket.status === 'rejected';
  const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
  const hidden = <input type="hidden" name="ticket" value={id} />;

  return (
    <>
      <Link className="back-link" href="/tickets"><Icon name="back" />{t.tickets}</Link>
      <h1>{ticket.number}</h1>
      <Flash {...await searchParams} />
      <div className="card">
        <strong>{ticket.customer_name}</strong> <a href={`tel:${ticket.mobile}`}>{ticket.mobile}</a>
        <div className="muted">
          {[ticket.service_name, ticket.branch_name, `${t.createdOn} ${day(ticket.created_at)}`,
            `${t.dueDate} ${day(ticket.due_date)}`].join(' · ')}
        </div>
        <div>{t.status}: <strong>{t.statuses[ticket.status]}</strong></div>
        <div className="muted">{t.handledBy}: {ticket.handled_by_name}</div>
        <form action={takeTicket}>
          {hidden}
          <button className="plain">{t.takeOver}</button>
        </form>
      </div>

      <Totals rows={[
        [t.totalCharge, ticket.charged_paise],
        [t.collected, ticket.paid_paise],
        [t.balanceDue, due(ticket), true],
        [t.serviceAmount, ticket.cost_paise],
        [t.revenue, ticket.charged_paise - ticket.cost_paise],
      ]} />
      {due(ticket) > 0 && <p className="warn">{t.notFullyReceived}</p>}
      {ticket.charged_paise < ticket.cost_paise && <p className="warn">{t.belowCost}</p>}


      <h2>{t.changeStatus}</h2>
      <form action={setStatus} className="card" key={ticket.status}>
        {hidden}
        <label>
          {t.status}
          <select name="status" required defaultValue="">
            <option value="" disabled>{t.choose}</option>
            {Object.entries(t.statuses).filter(([key]) => key !== ticket.status)
              .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <Field label={t.statusNote} name="note" />
        <button>{t.save}</button>
      </form>

      {!!documents?.length && (
        <>
          <h2>{t.documentsTitle}</h2>
          <div className="card">
            {documents.map((d) => (
              <form action={setDocument} className="row" key={d.id}>
                {hidden}
                <input type="hidden" name="document" value={d.id} />
                <input type="hidden" name="received" value={String(!d.received_at)} />
                <span>{d.received_at ? '✓ ' : ''}{d.name}</span>
                <button className="plain">{d.received_at ? t.markMissing : t.markReceived}</button>
              </form>
            ))}
          </div>
        </>
      )}

      <Copies db={db} ticket={id} consented={!!consent?.consent_at} documents={documents ?? []}
        canSeeViews={me.role !== 'staff'} />

      <h2>{t.payments}</h2>
      {!closed && due(ticket) > 0 && (
        <form action={payTicket} className="card" key={`pay-${ticket.paid_paise}`}>
          {hidden}
          <Field label={t.amount} name="amount" type="number" inputMode="decimal" min="0.01" step="0.01"
            max={rupees(due(ticket))} required />
          <PayMode />
          <button>{t.takePayment}</button>
        </form>
      )}
      {closed && ticket.paid_paise > 0 && me.role !== 'staff' && (
        <form action={refundTicket} className="card" key={`refund-${ticket.paid_paise}`}>
          {hidden}
          <Field label={t.amount} name="amount" type="number" inputMode="decimal" min="0.01" step="0.01"
            max={rupees(ticket.paid_paise)} required />
          <PayMode />
          <Field label={t.reason} name="reason" required />
          <button>{t.refund}</button>
        </form>
      )}
      {(money as Money[] | null)?.map((m) => (
        <div className={m.cancelled_at ? 'card cancelled' : 'card'} key={m.id}>
          <strong>{t.kinds[m.kind]}</strong> {rs(m.amount_paise)}
          <div className="muted">
            {[when.format(new Date(m.created_at)), m.created_by_name, m.pay_mode === 'qr' ? t.qr : t.cash, m.note]
              .filter(Boolean).join(' · ')}
          </div>
          {m.cancelled_at ? (
            <div className="muted">{t.cancelled}: {m.cancel_reason}</div>
          ) : (
            <details>
              <summary>{t.cancelEntry}</summary>
              <form action={cancelMoney}>
                {hidden}
                <input type="hidden" name="id" value={m.id} />
                <Field label={t.reason} name="reason" required />
                <button className="plain">{t.cancelEntry}</button>
              </form>
            </details>
          )}
        </div>
      ))}

      <h2>{t.history}</h2>
      <form action={addNote} className="row" key={`note-${history?.length ?? 0}`}>
        {hidden}
        <Field label={t.note} name="note" required />
        <button className="plain">{t.add}</button>
      </form>
      <ul className="muted">
        {(history as Event[] | null)?.map((e) => (
          <li key={e.id}>
            {when.format(new Date(e.created_at))},{' '}
            {/* no person: the customer, or the nightly deletion of old copies */}
            {e.created_by_name ?? (e.note?.startsWith('Copies deleted') ? t.automatic : t.theCustomer)}:{' '}
            {[e.status && t.statuses[e.status], e.note].filter(Boolean).join(' · ')}
          </li>
        ))}
      </ul>
    </>
  );
}
