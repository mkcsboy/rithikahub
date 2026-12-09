import Link from '@/lib/link';
import { rs } from '@/lib/day';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { day, due, type Ticket } from '@/lib/tickets';
import { Field, Flash } from '@/lib/ui';

type Query = { view?: string; search?: string; error?: string };

export default async function Tickets({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { db } = await requireUser();
  const view = query.view && query.view in t.views ? query.view : 'open';
  // a search looks through every ticket, not only the chosen list
  const { data, error } = await db.rpc('ticket_list', {
    view_name: query.search ? 'all' : view, search: query.search ?? null,
  });
  const tickets = (data ?? []) as Ticket[];

  return (
    <>
      <h1>{t.tickets}</h1>
      <Flash error={query.error ?? error?.message} />
      <p><Link href="/tickets/new">{t.newTicket}</Link></p>
      <form method="get" className="row">
        <Field label={t.searchTickets} name="search" defaultValue={query.search} />
        <button className="plain">{t.search}</button>
      </form>
      <p className="chips">
        {Object.entries(t.views).map(([key, label]) => (
          <Link key={key} href={`/tickets?view=${key}`} aria-current={!query.search && key === view ? 'page' : undefined}>
            {label}
          </Link>
        ))}
      </p>
      {!tickets.length && <p>{t.noTickets}</p>}
      {tickets.map((ticket) => (
        <Link className="card" href={`/tickets/${ticket.id}`} key={ticket.id}>
          <strong>{ticket.number}</strong> {ticket.customer_name}
          <div className="muted">
            {[ticket.service_name, t.statuses[ticket.status], `${t.dueDate} ${day(ticket.due_date)}`,
              ticket.branch_name, ticket.handled_by_name].join(' · ')}
          </div>
          {(due(ticket) > 0 || ticket.missing_documents > 0) && (
            <div className="warn">
              {[due(ticket) > 0 && `${t.balanceDue} ${rs(due(ticket))}`,
                ticket.missing_documents > 0 && `${t.missingDocuments}: ${ticket.missing_documents}`]
                .filter(Boolean).join(' · ')}
            </div>
          )}
        </Link>
      ))}
    </>
  );
}
