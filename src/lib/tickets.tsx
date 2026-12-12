import { t } from './messages';

export type Status = keyof typeof t.statuses;
export type Ticket = {
  id: string; number: string; branch_id: string; branch_name: string; customer_name: string; mobile: string;
  service_name: string; status: Status; due_date: string; charged_paise: number; cost_paise: number; usual_cost_paise: number | null;
  paid_paise: number; missing_documents: number; handled_by_name: string; created_at: string;
};

// A cancelled or rejected ticket has nothing left to collect.
export const due = (ticket: Ticket) =>
  ticket.status === 'cancelled' || ticket.status === 'rejected' ? 0 : ticket.charged_paise - ticket.paid_paise;

export const day = (date: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(date));

// what a document copy may be (the bucket allows the same)
export const FILE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf',
};
export const FILE_ACCEPT = Object.keys(FILE_TYPES).join(',');

export function PayMode() {
  return (
    <label>
      {t.paidBy}
      <select name="mode">
        <option value="cash">{t.cash}</option>
        <option value="qr">{t.qr}</option>
      </select>
    </label>
  );
}
