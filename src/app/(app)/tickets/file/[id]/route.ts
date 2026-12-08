import { readCopy } from '@/lib/documents';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';

// The database checks the branch and logs the view; only then is the file sent.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { db } = await requireUser();
  const { data: path, error } = await db.rpc('open_file', { file: Number((await params).id) });
  if (error) return new Response(t.notAllowed, { status: 403 });
  return (await readCopy(path)) ?? new Response(t.copyMissing, { status: 404 });
}
