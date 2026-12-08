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

// GET is used when a deactivated person is sent here; the button uses POST.
export const GET = signOut;
export const POST = signOut;
