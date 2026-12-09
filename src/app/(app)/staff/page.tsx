import Link from '@/lib/link';
import type { Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { photoLinks } from '@/lib/photos';
import { requireUser } from '@/lib/session';
import { Flash } from '@/lib/ui';

type Entry = { profile_id: string; full_name: string; designation: string | null; photo_path: string | null; branch_name: string };

export default async function Staff({ searchParams }: { searchParams: Promise<Notice> }) {
  const { db, me } = await requireUser();
  let people: { id: string; name: string; line: string; photo?: string | null }[];

  if (me.role === 'owner') {
    const { data } = await db.from('profiles')
      .select('id, full_name, role, is_active, staff_details(designation, photo_path), staff_branches(branches(name))')
      .order('full_name');
    people = (data ?? []).map((p: any) => ({
      id: p.id,
      name: p.full_name,
      photo: p.staff_details?.photo_path,
      line: [t.roles[p.role as keyof typeof t.roles], p.staff_details?.designation,
        p.staff_branches.map((s: any) => s.branches.name).join(', '), p.is_active ? null : t.disabled]
        .filter(Boolean).join(' · '),
    }));
  } else {
    const { data } = await db.rpc('branch_directory');
    const byPerson = new Map<string, Entry[]>();
    for (const row of (data ?? []) as Entry[]) byPerson.set(row.profile_id, [...(byPerson.get(row.profile_id) ?? []), row]);
    people = [...byPerson].map(([id, rows]) => ({
      id,
      name: rows[0].full_name,
      photo: rows[0].photo_path,
      line: [rows[0].designation, rows.map((r) => r.branch_name).join(', ')].filter(Boolean).join(' · '),
    }));
  }

  const links = await photoLinks(db, people.map((p) => p.photo));
  // Staff may only open their own profile; the database enforces the same.
  const canOpen = (id: string) => me.role !== 'staff' || id === me.id;

  return (
    <>
      <h1>{t.staff}</h1>
      <Flash {...await searchParams} />
      {me.role === 'owner' && <p><Link href="/staff/new">{t.addStaff}</Link></p>}
      {people.map((p) => (
        <div className="card person" key={p.id}>
          {p.photo && links.get(p.photo) ? <img className="avatar" src={links.get(p.photo)} alt="" /> : <span className="avatar" />}
          <div>
            {canOpen(p.id) ? <Link href={`/staff/${p.id}`}>{p.name}</Link> : <strong>{p.name}</strong>}
            <div className="muted">{p.line}</div>
          </div>
        </div>
      ))}
    </>
  );
}
