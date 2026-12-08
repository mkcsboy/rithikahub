'use server';

import { copyPath, copyProblem, saveCopy } from '@/lib/documents';
import { done, optional, text } from '@/lib/form';
import { admin } from '@/lib/supabase';

// No login here: every call carries the link, and the database checks it.
const page = (form: FormData) => `/track/${encodeURIComponent(text(form, 'link'))}`;

export async function agree(form: FormData) {
  const { error } = await admin().rpc('track_consent', { link: text(form, 'link') });
  done(page(form), error);
}

export async function sendCopy(form: FormData) {
  const db = admin();
  const link = text(form, 'link');
  const chosen = optional(form, 'document');
  const document = chosen && Number(chosen);
  const file = form.get('file') as File;
  const problem = copyProblem(file);
  if (problem) done(page(form), problem);
  // Checked before anything is stored.
  const { data: ticket, error } = await db.rpc('track_can_upload', { link, document });
  if (error) done(page(form), error);
  const path = copyPath(ticket, file);
  await saveCopy(path, file);
  const saved = await db.rpc('track_add_file', { link, document, file_path: path });
  done(page(form), saved.error);
}
