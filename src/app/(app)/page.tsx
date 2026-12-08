import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';

export default async function Home() {
  const { db, me } = await requireUser();
  const { data: branches } = await db.from('branches').select('id, name, code').eq('is_active', true).order('name');
  return (
    <>
      <h1>{t.welcome}, {me.full_name}</h1>
      <p className="muted">{t.roles[me.role]}</p>
      <h2>{t.branches}</h2>
      {branches?.length ? branches.map((b) => <div className="card" key={b.id}>{b.name} ({b.code})</div>) : <p>{t.noBranch}</p>}
    </>
  );
}
