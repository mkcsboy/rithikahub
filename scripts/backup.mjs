// Saves a copy of all database records to backups/<date and time>.json on this computer.
// The free Supabase plan keeps no backups. Run with: npm run backup
// Not included: login passwords, staff photos and document copies.
// The file holds customers' details: keep it private.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
const db = createClient(url, key, { auth: { persistSession: false } });
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

// The database lists its own tables, so a new table is picked up without changing this script.
const response = await fetch(`${url}/rest/v1/`, { headers: { apikey: key } });
if (!response.ok) throw new Error(`Could not list the tables (${response.status}).`);
const { definitions } = await response.json();

const PAGE = 1000;
async function all(table) {
  const columns = Object.entries(definitions[table].properties);
  const ids = columns.filter(([, column]) => column.description?.includes('<pk/>')).map(([name]) => name);
  const rows = [];
  for (;;) {
    let query = db.from(table).select('*').range(rows.length, rows.length + PAGE - 1);
    for (const id of ids) query = query.order(id);
    const page = must(await query);
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

const saved = { taken_at: new Date().toISOString(), tables: {} };
for (const table of Object.keys(definitions).sort()) saved.tables[table] = await all(table);

// who signs in with which email (passwords cannot be read)
saved.logins = [];
for (let page = 1; ; page++) {
  const { users } = must(await db.auth.admin.listUsers({ page, perPage: PAGE }));
  saved.logins.push(...users.map(({ id, email }) => ({ id, email })));
  if (users.length < PAGE) break;
}

mkdirSync('backups', { recursive: true });
const file = `backups/${saved.taken_at.slice(0, 19).replace(/:/g, '-')}.json`;
writeFileSync(file, JSON.stringify(saved));
for (const [table, rows] of Object.entries(saved.tables)) console.log(`${table}: ${rows.length}`);
console.log(`logins: ${saved.logins.length}\nSaved ${file}`);
