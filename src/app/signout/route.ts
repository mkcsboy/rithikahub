import { NextResponse, type NextRequest } from 'next/server';
import { server } from '@/lib/supabase';

async function signOut(request: NextRequest) {
  const db = await server();
  await db.auth.signOut();
  const url = new URL('/login', request.url);
  const error = request.nextUrl.searchParams.get('error');
  if (error === 'inactive') url.searchParams.set('error', error);
  return NextResponse.redirect(url, 303);
}

// The button uses POST. GET is only for a deactivated person, whom the app sends here;
// a link from anywhere else cannot sign an active person out.
export async function GET(request: NextRequest) {
  const db = await server();
  const { data: { user } } = await db.auth.getUser();
  const { data: me } = user
    ? await db.from('profiles').select('is_active').eq('id', user.id).maybeSingle()
    : { data: null };
  if (me?.is_active) return NextResponse.redirect(new URL('/', request.url), 303);
  return signOut(request);
}
export const POST = signOut;
