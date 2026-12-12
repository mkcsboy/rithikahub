import { rupees, type Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { KeepTyped } from '@/lib/keep-typed';
import { Field, Flash } from '@/lib/ui';
import { saveService, toggleService } from './actions';

type Service = {
  id: string; name: string; category: string; actual_cost_paise: number | null; price_paise: number | null; expected_days: number | null;
  renewal_period_months: number | null; required_documents: string[]; is_active: boolean; needs_ticket: boolean;
};

// Only the owner chooses between a quick sale and a ticket.
function ServiceForm({ service, isOwner }: { service?: Service; isOwner: boolean }) {
  return (
    <form action={saveService}>
      <input type="hidden" name="id" value={service?.id ?? ''} />
      {!service && <KeepTyped id="service" />}
      <Field label={t.serviceName} name="name" list="service-names" defaultValue={service?.name} required />
      <Field label={t.category} name="category" defaultValue={service?.category} required />
      {isOwner && (
        <label>
          {t.serviceType}
          <select name="needs_ticket" required defaultValue={service ? String(service.needs_ticket) : ''}>
            <option value="" disabled>{t.choose}</option>
            <option value="false">{t.quickSale}</option>
            <option value="true">{t.needsTicket}</option>
          </select>
        </label>
      )}
      <Field label={t.cost} name="cost" type="number" min="0" step="0.01" defaultValue={rupees(service?.actual_cost_paise ?? null)} />
      <Field label={t.price} name="price" type="number" min="0" step="0.01" defaultValue={rupees(service?.price_paise ?? null)} />
      <p className="muted">{t.priceHint}</p>
      <Field label={t.expectedDays} name="expected_days" type="number" min="0" defaultValue={service?.expected_days ?? ''} />
      <Field label={t.renewalMonths} name="renewal_months" type="number" min="1" defaultValue={service?.renewal_period_months ?? ''} />
      <label>
        {t.documents}
        <textarea name="documents" rows={3} defaultValue={service?.required_documents.join('\n')} />
      </label>
      <button>{service ? t.save : t.add}</button>
    </form>
  );
}

export default async function Services({ searchParams }: { searchParams: Promise<Notice> }) {
  const { db, me } = await requireUser();
  const canEdit = me.role !== 'staff';
  const { data } = await db.from('services').select('*').order('name').order('category');
  // The database returns history to managers and the owner only.
  const { data: log } = canEdit ? await db.rpc('service_history') : { data: [] };
  const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

  return (
    <>
      <h1>{t.services}</h1>
      <Flash {...await searchParams} />
      <datalist id="service-names">
        {[...new Set(data?.map((s) => s.name))].map((name) => <option key={name} value={name} />)}
      </datalist>
      <div className={canEdit ? 'split-page' : undefined}>
      <section className="card entries">
      <h2 className="split">{t.services} <span className="tag">{t.servicesCount(data?.length ?? 0)}</span></h2>
      {(data as Service[] | null)?.map((s) => (
        <div className={s.is_active ? 'entry' : 'entry cancelled'} key={s.id}>
          <div className="entry-head">
            <strong>{s.name}</strong>
            <span className="muted">{s.category}</span>
            <span className="amt">
              <span className={`tag ${s.needs_ticket ? 'good' : ''}`}>{s.needs_ticket ? t.needsTicket : t.quickSale}</span>
              {!s.is_active && <> <span className="tag">{t.disabled}</span></>}
            </span>
          </div>
          <div className="muted">
            {[s.actual_cost_paise !== null && `${t.cost.split(':')[0]} ₹${rupees(s.actual_cost_paise)}`,
              s.price_paise !== null && `${t.price.replace(' (₹)', '')} ₹${rupees(s.price_paise)}`,
              s.expected_days !== null && `${s.expected_days} ${t.days}`,
              s.required_documents.join(', ')].filter(Boolean).join(' · ')}
          </div>
          {canEdit && (
            <details>
              <summary>{t.edit}</summary>
              <ServiceForm service={s} isOwner={me.role === 'owner'} />
              {me.role === 'owner' && (
                <form action={toggleService}>
                  <input type="hidden" name="id" value={s.id} />
                  <input type="hidden" name="active" value={String(!s.is_active)} />
                  <p><button className="plain">{s.is_active ? t.disable : t.enable}</button></p>
                </form>
              )}
              <p className="muted">{t.history}</p>
              <ul className="muted">
                {log?.filter((l: any) => l.service_id === s.id).map((l: any) => (
                  <li key={l.id}>
                    {when.format(new Date(l.changed_at))}, {l.changed_by_name ?? '—'}: {l.field} {l.old_value ?? ''} → {l.new_value ?? ''}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ))}
      </section>
      {canEdit && (
        <section className="card add-entry">
          <h2>{t.addService}</h2>
          <ServiceForm isOwner={me.role === 'owner'} />
        </section>
      )}
      </div>
    </>
  );
}
