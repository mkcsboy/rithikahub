import Link from 'next/link';
import { today } from '@/lib/day';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { day } from '@/lib/tickets';
import { Flash } from '@/lib/ui';

type Renewal = {
  ticket_id: string; number: string; branch_name: string; customer_name: string; mobile: string;
  service_name: string; delivered_on: string; renew_on: string;
};

export default async function Renewals() {
  const { db, me } = await requireUser();
  if (me.role !== 'owner') return <Flash error={t.notAllowed} />;
  const { data, error } = await db.rpc('renewals');
  const rows = (data ?? []) as Renewal[];
  const now = today();

  return (
    <>
      <h1>{t.renewals}</h1>
      <p><Link href="/dashboard">{t.dashboard}</Link></p>
      <Flash error={error?.message} />
      <p className="muted">{t.renewalsHelp}</p>
      {!rows.length && <p>{t.none}</p>}
      {rows.map((r) => (
        <div className="card" key={r.ticket_id}>
          <strong>{r.customer_name}</strong> {r.mobile}
          <div>{r.service_name}</div>
          <div className={r.renew_on < now ? 'warn' : undefined}>{t.renewOn}: {day(r.renew_on)}</div>
          <div className="muted">
            <Link href={`/tickets/${r.ticket_id}`}>{r.number}</Link>
            {` · ${r.branch_name} · ${t.statuses.delivered} ${day(r.delivered_on)}`}
          </div>
          <p>
            <a href={`https://wa.me/91${r.mobile}?text=${encodeURIComponent(
              t.renewalMessage(r.customer_name, r.service_name, day(r.renew_on), r.branch_name))}`}
              target="_blank" rel="noreferrer">{t.sendWhatsApp}</a>
          </p>
        </div>
      ))}
    </>
  );
}
