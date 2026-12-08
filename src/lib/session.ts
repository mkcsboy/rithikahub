import { redirect } from 'next/navigation';
import { server } from './supabase';

export type Role = 'staff' | 'branch_manager' | 'owner';

export async function requireUser() {
  const db = await server();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect('/login');
  const { data: me } = await db.from('profiles').select('id, full_name, role, is_active').eq('id', user.id).maybeSingle();
  // A deactivated person cannot read any row, including their own profile.
  if (!me?.is_active) redirect('/signout?error=inactive');
  return { db, me: me as { id: string; full_name: string; role: Role; is_active: boolean } };
}
