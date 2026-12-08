import type { server } from './supabase';

// Photos are private; each page view gets links that expire after five minutes.
export async function photoLinks(db: Awaited<ReturnType<typeof server>>, paths: (string | null | undefined)[]) {
  const wanted = [...new Set(paths.filter((p): p is string => !!p))];
  if (!wanted.length) return new Map<string, string>();
  const { data } = await db.storage.from('staff-photos').createSignedUrls(wanted, 300);
  return new Map((data ?? []).flatMap((row) => (row.path && row.signedUrl ? [[row.path, row.signedUrl] as const] : [])));
}
