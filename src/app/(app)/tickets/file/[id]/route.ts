import { NextResponse } from 'next/server';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { admin } from '@/lib/supabase';

// The database checks the branch and logs the view; only then is a one-minute link made.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { db } = await requireUser();
  const { data: path, error } = await db.rpc('open_file', { file: Number((await params).id) });
  if (error) return new Response(t.notAllowed, { status: 403 });
  const link = await admin().storage.from('ticket-documents').createSignedUrl(path, 60);
  if (link.error) return new Response(link.error.message, { status: 502 });
  return NextResponse.redirect(link.data.signedUrl);
}
