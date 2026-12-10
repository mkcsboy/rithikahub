// Nightly copy of all the app's data into Cloudflare R2 (free), because the free Supabase plan
// has no restore. One file per night: backups/YYYY-MM-DD.json. The last 30 nights are kept.
// Photos and document copies are not in it; they are files, not rows.

export const TABLES = [
  'branches', 'profiles', 'staff_details', 'staff_branches', 'staff_salary', 'services', 'service_change_log',
  'customers', 'tickets', 'ticket_counters', 'ticket_events', 'ticket_documents', 'ticket_files', 'file_views',
  'entries', 'day_closings', 'wallets', 'wallet_readings', 'owner_expenses',
  'attendance', 'attendance_corrections', 'holidays', 'leave_requests', 'leave_settings',
  'registered_phones', 'phone_resets', 'branch_secrets', 'owner_alerts', 'daily_reports',
];
const KEEP_DAYS = 30;
const PAGE = 1000;

async function allRows(db, table) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from(table).select('*').range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

async function allLogins(db) {
  const users = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw new Error(`logins: ${error.message}`);
    users.push(...data.users.map(({ id, email, created_at, last_sign_in_at }) => ({ id, email, created_at, last_sign_in_at })));
    if (data.users.length < PAGE) return users;
  }
}

export async function backup(db, bucket, now = new Date()) {
  const day = new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10); // India date
  const tables = {};
  for (const table of TABLES) tables[table] = await allRows(db, table);
  const copy = { made_at: now.toISOString(), logins: await allLogins(db), tables };
  await bucket.put(`backups/${day}.json`, JSON.stringify(copy), { httpMetadata: { contentType: 'application/json' } });

  // drop backups older than 30 days
  const oldest = new Date(now.getTime() - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
  const { objects } = await bucket.list({ prefix: 'backups/' });
  const old = objects.map((o) => o.key).filter((key) => key.slice(8, 18) < oldest);
  if (old.length) await bucket.delete(old);
  const rows = Object.values(tables).reduce((n, list) => n + list.length, 0);
  return `${day}: ${rows} rows, ${old.length} old backups removed`;
}
