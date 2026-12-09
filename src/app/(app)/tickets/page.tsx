import Link from '@/lib/link';
import { rs, today } from '@/lib/day';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { day, due, type Status, type Ticket } from '@/lib/tickets';
import { Empty, Flash } from '@/lib/ui';

type Query = { view?: string; search?: string; error?: string };

const closed: Status[] = ['delivered', 'cancelled', 'rejected'];
const tone: Partial<Record<Status, string>> = { documents_pending: 'warn-tag', ready: 'good', cancelled: 'bad', rejected: 'bad' };
// open tickets go into four columns, in the order work moves
const columns: [keyof typeof t.boardColumns, Status[]][] = [
  ['fresh', ['new']], ['documents', ['documents_pending']], ['working', ['in_progress', 'submitted']], ['ready', ['ready']],
];

const lateBy = (ticket: Ticket, now: string) =>
  closed.includes(ticket.status) || ticket.status === 'ready' ? 0 : Math.max(0, (Date.parse(now) - Date.parse(ticket.due_date)) / 86400000);

function TicketCard({ ticket, now, hot }: { ticket: Ticket; now: string; hot?: boolean }) {
  const late = lateBy(ticket, now);
  return (
    <Link className={`card tk${hot ? ' hot' : ''}${ticket.status === 'cancelled' || ticket.status === 'rejected' ? ' cancelled' : ''}`} href={`/tickets/${ticket.id}`}>
      <span className="top">
        {late ? <span className="tag bad">{t.overdueDays(late)}</span>
          : <span className={`tag ${tone[ticket.status] ?? ''}`}>{t.statuses[ticket.status]}</span>}
        <span className="muted">{ticket.number}</span>
      </span>
      <b>{ticket.service_name}</b>
      {ticket.customer_name}
      <span className="who">{t.handledBy} {ticket.handled_by_name}, {ticket.branch_name}</span>
      <span className="foot">
        <span>{t.dueDate} {day(ticket.due_date)}</span>
        {due(ticket) > 0 && <span className="money">{rs(due(ticket))}</span>}
        {ticket.missing_documents > 0 && <span>{t.missingDocuments}: {ticket.missing_documents}</span>}
      </span>
    </Link>
  );
}

export default async function Tickets({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { db } = await requireUser();
  const view = query.view && query.view in t.views ? query.view : 'open';
  // a search looks through every ticket, not only the chosen list
  const { data, error } = await db.rpc('ticket_list', {
    view_name: query.search ? 'all' : view, search: query.search ?? null,
  });
  const tickets = (data ?? []) as Ticket[];
  const now = today();
  const board = view === 'open' && !query.search;
  // the most overdue open ticket is shown as the dark, tilted card
  const hottest = [...tickets].sort((a, b) => lateBy(b, now) - lateBy(a, now))[0];
  const hot = hottest && lateBy(hottest, now) > 0 ? hottest.id : undefined;

  return (
    <>
      <h1>{t.tickets} {query.search && <span className="muted">{t.search}: {query.search}</span>}</h1>
      <Flash error={query.error ?? error?.message} />
      <p className="chips">
        {Object.entries(t.views).map(([key, label]) => (
          <Link key={key} href={`/tickets?view=${key}`} aria-current={!query.search && key === view ? 'page' : undefined}>
            {label}
          </Link>
        ))}
      </p>
      {!tickets.length && (
        <Empty icon="ticket" title={t.noTickets} hint={t.emptyTickets}>
          <Link className="cta" href="/tickets/new">{t.newTicket}</Link>
        </Empty>
      )}
      {board && !!tickets.length ? (
        <div className="board">
          {columns.map(([key, statuses]) => {
            const list = tickets.filter((x) => statuses.includes(x.status));
            return (
              <section key={key}>
                <h2 className="col-head">{t.boardColumns[key]} <span className="tag">{list.length}</span></h2>
                {list.map((x) => <TicketCard key={x.id} ticket={x} now={now} hot={x.id === hot} />)}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="cards-grid">
          {tickets.map((x) => <TicketCard key={x.id} ticket={x} now={now} />)}
        </div>
      )}
    </>
  );
}
