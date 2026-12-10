import { done, optional, text, type Notice } from '@/lib/form';
import { LocationButton } from '@/lib/location';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { Field, Flash } from '@/lib/ui';

// The database allows these writes for the owner only.
async function saveBranch(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const grace = optional(form, 'grace'); // on the edit form only
  const row = {
    name: text(form, 'name'), code: text(form, 'code').toUpperCase(),
    phone: optional(form, 'phone')?.replace(/\D/g, '').slice(-10) ?? null,
    ...(grace !== null && { grace_minutes: Number(grace) }),
  };
  const id = text(form, 'id');
  const { data, error } = id
    ? await db.from('branches').update(row).eq('id', id).select('id')
    : await db.from('branches').insert(row).select('id');
  done('/branches', error ?? (data?.length ? null : { message: t.notAllowed }));
}

async function saveLocation(form: FormData) {
  'use server';
  const { db } = await requireUser();
  if (!optional(form, 'lat')) done('/branches', { message: t.locationFailed });
  const { data, error } = await db.from('branches')
    .update({ latitude: Number(text(form, 'lat')), longitude: Number(text(form, 'lng')), radius_m: Number(text(form, 'radius')) })
    .eq('id', text(form, 'id')).select('id');
  done('/branches', error ?? (data?.length ? null : { message: t.notAllowed }));
}

async function toggleBranch(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const { data, error } = await db.from('branches')
    .update({ is_active: text(form, 'active') === 'true' }).eq('id', text(form, 'id')).select('id');
  done('/branches', error ?? (data?.length ? null : { message: t.notAllowed }));
}

export default async function Branches({ searchParams }: { searchParams: Promise<Notice> }) {
  const { db, me } = await requireUser();
  const { data: branches } = await db.from('branches').select('id, name, code, phone, is_active, latitude, radius_m, grace_minutes').order('name');
  const owner = me.role === 'owner';
  return (
    <>
      <h1>{t.branches}</h1>
      <Flash {...await searchParams} />
      <div className="cards-grid">
      {branches?.map((b) => (
        <div className={b.is_active ? 'card' : 'card cancelled'} key={b.id}>
          <h2 className="split branch-head">
            <span>{b.name} <span className="muted">{b.code}</span></span>
            <span className={`tag ${b.is_active ? 'good' : ''}`}>{b.is_active ? t.active : t.disabled}</span>
          </h2>
          {b.phone && <p className="muted">{b.phone}</p>}
          {b.is_active && b.latitude === null && <p className="flash warn-flash">{t.locationNeeded}</p>}
          {owner && (
            <details>
              <summary>{t.edit}</summary>
              <form action={saveBranch}>
                <input type="hidden" name="id" value={b.id} />
                <Field label={t.name} name="name" defaultValue={b.name} required />
                <Field label={t.code} name="code" defaultValue={b.code} required />
                <Field label={t.shopPhone} name="phone" type="tel" inputMode="tel" defaultValue={b.phone ?? ''} />
                <Field label={t.grace} name="grace" type="number" min="0" max="120" defaultValue={b.grace_minutes} required />
                <button>{t.save}</button>
              </form>
              <form action={saveLocation}>
                <input type="hidden" name="id" value={b.id} />
                <p className="muted">{t.shopLocation}: {b.latitude === null ? t.locationMissing : t.locationSet}</p>
                <Field label={t.radius} name="radius" type="number" min="20" max="1000" defaultValue={b.radius_m} required />
                <LocationButton label={t.saveLocation} />
              </form>
              <form action={toggleBranch}>
                <input type="hidden" name="id" value={b.id} />
                <input type="hidden" name="active" value={String(!b.is_active)} />
                <p><button className="plain">{b.is_active ? t.disable : t.enable}</button></p>
              </form>
            </details>
          )}
        </div>
      ))}
      </div>
      {!branches?.length && <p>{t.noBranch}</p>}
      {owner && (
        <>
          <h2>{t.addBranch}</h2>
          <form action={saveBranch} className="card">
            <Field label={t.name} name="name" required />
            <Field label={t.code} name="code" required maxLength={6} />
            <Field label={t.shopPhone} name="phone" type="tel" inputMode="tel" />
            <button>{t.add}</button>
          </form>
        </>
      )}
    </>
  );
}
