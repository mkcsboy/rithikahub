import { rupees } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { PayMode } from '@/lib/tickets';
import { Field, Flash } from '@/lib/ui';
import { createTicket } from '../actions';

type Query = { mobile?: string; error?: string };

// Two steps: the mobile number first, so a returning customer is not typed again.
export default async function NewTicket({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { db } = await requireUser();
  const mobile = (query.mobile ?? '').replace(/\D/g, '').slice(-10);
  const ready = mobile.length === 10;
  const [{ data: known }, { data: branches }, { data: services }] = ready
    ? await Promise.all([
        db.rpc('find_customer', { phone: mobile }),
        db.from('branches').select('id, name').eq('is_active', true).order('name'),
        db.from('services').select('id, name, actual_cost_paise').eq('is_active', true).eq('needs_ticket', true).order('name'),
      ])
    : [{ data: null }, { data: null }, { data: null }];

  return (
    <>
      <h1>{t.newTicket}</h1>
      <Flash error={query.error} />
      <form method="get" className="row">
        <Field label={t.mobile} name="mobile" type="tel" inputMode="numeric" defaultValue={mobile} required />
        <button className="plain">{t.find}</button>
      </form>
      {ready && (
        <form action={createTicket} className="card" key={mobile}>
          <input type="hidden" name="mobile" value={mobile} />
          <Field label={t.customerName} name="name" defaultValue={known ?? ''} readOnly={!!known} required />
          <label>
            {t.branch}
            <select name="branch" required>
              {branches?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <label>
            {t.service}
            <select name="service" required defaultValue="">
              <option value="" disabled>{t.choose}</option>
              {services?.map((s) => (
                <option key={s.id} value={s.id}>{s.name} ({t.serviceAmount} ₹{rupees(s.actual_cost_paise)})</option>
              ))}
            </select>
          </label>
          <Field label={t.chargeInput} name="charged" type="number" inputMode="decimal" min="0" step="0.01" required />
          <Field label={t.receivedNow} name="paid" type="number" inputMode="decimal" min="0" step="0.01" defaultValue="0" required />
          <PayMode />
          <button>{t.createTicket}</button>
        </form>
      )}
    </>
  );
}
