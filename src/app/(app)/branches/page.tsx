import { done, text, type Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { Field, Flash } from '@/lib/ui';

// The database allows these writes for the owner only.
async function saveBranch(form: FormData) {
  'use server';
  const { db } = await requireUser();
  const row = { name: text(form, 'name'), code: text(form, 'code').toUpperCase() };
  const id = text(form, 'id');
  const { data, error } = id
    ? await db.from('branches').update(row).eq('id', id).select('id')
    : await db.from('branches').insert(row).select('id');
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
  const { data: branches } = await db.from('branches').select('id, name, code, is_active').order('name');
  const owner = me.role === 'owner';
  return (
    <>
      <h1>{t.branches}</h1>
      <Flash {...await searchParams} />
      {branches?.map((b) => (
        <div className="card" key={b.id}>
          <strong>{b.name}</strong> ({b.code}) <span className="muted">{b.is_active ? t.active : t.disabled}</span>
          {owner && (
            <details>
              <summary>{t.edit}</summary>
              <form action={saveBranch}>
                <input type="hidden" name="id" value={b.id} />
                <Field label={t.name} name="name" defaultValue={b.name} required />
                <Field label={t.code} name="code" defaultValue={b.code} required />
                <button>{t.save}</button>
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
      {!branches?.length && <p>{t.noBranch}</p>}
      {owner && (
        <>
          <h2>{t.addBranch}</h2>
          <form action={saveBranch} className="card">
            <Field label={t.name} name="name" required />
            <Field label={t.code} name="code" required maxLength={6} />
            <button>{t.add}</button>
          </form>
        </>
      )}
    </>
  );
}
