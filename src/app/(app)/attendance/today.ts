import { today } from '@/lib/day';
import type { server } from '@/lib/supabase';

export const clock = (at: string) =>
  new Intl.DateTimeFormat('en-IN', { timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(at));

export async function myDay(db: Awaited<ReturnType<typeof server>>, me: string) {
  const { data } = await db.from('attendance').select('check_in, check_out')
    .eq('profile_id', me).eq('work_date', today()).maybeSingle();
  return data;
}
