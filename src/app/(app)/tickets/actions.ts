'use server';

import { redirect } from 'next/navigation';
import { done, optional, paise, text } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { FILE_TYPES } from '@/lib/tickets';

const page = (form: FormData) => `/tickets/${text(form, 'ticket')}`;
const money = (form: FormData, key: string) => paise(optional(form, key)) ?? 0;

export async function createTicket(form: FormData) {
  const { db } = await requireUser();
  const { data, error } = await db.rpc('create_ticket', {
    branch: text(form, 'branch'),
    phone: text(form, 'mobile'),
    customer_name: text(form, 'name'),
    service: text(form, 'service'),
    charged: money(form, 'charged'),
    paid: money(form, 'paid'),
    mode: text(form, 'mode'),
  });
  if (error) done(`/tickets/new?mobile=${encodeURIComponent(text(form, 'mobile'))}`, error);
  redirect(`/tickets/${data}?ok=1`);
}

async function call(form: FormData, name: string, args: Record<string, unknown>) {
  const { db } = await requireUser();
  const { error } = await db.rpc(name, args);
  done(page(form), error);
}

export async function setStatus(form: FormData) {
  await call(form, 'set_ticket_status', {
    ticket: text(form, 'ticket'), new_status: text(form, 'status'), why: optional(form, 'note'),
  });
}

export async function addNote(form: FormData) {
  await call(form, 'add_ticket_note', { ticket: text(form, 'ticket'), what: text(form, 'note') });
}

export async function takeTicket(form: FormData) {
  await call(form, 'take_ticket', { ticket: text(form, 'ticket') });
}

export async function setDocument(form: FormData) {
  await call(form, 'set_document_received', {
    document: Number(text(form, 'document')), received: text(form, 'received') === 'true',
  });
}

export async function payTicket(form: FormData) {
  await call(form, 'pay_ticket', {
    ticket: text(form, 'ticket'), amount: money(form, 'amount'), mode: text(form, 'mode'),
  });
}

export async function refundTicket(form: FormData) {
  await call(form, 'refund_ticket', {
    ticket: text(form, 'ticket'), amount: money(form, 'amount'), mode: text(form, 'mode'),
    reason: text(form, 'reason'),
  });
}

export async function cancelMoney(form: FormData) {
  await call(form, 'cancel_entry', { entry: Number(text(form, 'id')), reason: text(form, 'reason') });
}

export async function recordConsent(form: FormData) {
  await call(form, 'record_consent', { ticket: text(form, 'ticket') });
}

export async function uploadFile(form: FormData) {
  const { db } = await requireUser();
  const ticket = text(form, 'ticket');
  const file = form.get('file') as File;
  const type = FILE_TYPES[file.type];
  if (!type) done(page(form), { message: t.wrongFileType });
  const path = `${ticket}/${crypto.randomUUID()}.${type}`;
  // Row rules refuse the upload without consent or from another branch.
  const upload = await db.storage.from('ticket-documents').upload(path, file, { contentType: file.type });
  if (upload.error) done(page(form), upload.error);
  const document = optional(form, 'document');
  const { error } = await db.rpc('add_ticket_file', {
    ticket, document: document && Number(document), file_path: path,
  });
  done(page(form), error);
}

export async function removeFile(form: FormData) {
  await call(form, 'remove_file', { file: Number(text(form, 'id')), reason: text(form, 'reason') });
}

export async function shareLink(form: FormData) {
  await call(form, 'share_ticket', { ticket: text(form, 'ticket'), fresh: text(form, 'fresh') === 'true' });
}
