// Runs the real migrations in an in-memory Postgres and checks REQUIREMENTS.md section 2.
// Only the parts Supabase provides (auth, storage, API roles) are stubbed.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const OWNER = id(1), MANAGER = id(2), STAFF = id(3), COLLEAGUE = id(4), OTHER = id(5), NEW = id(6);
const A = id(101), B = id(102);

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema public, auth, storage to anon, authenticated, service_role;
  grant select, insert on storage.objects to authenticated;
  -- Supabase grants everything on new public tables by default; the migration must revoke it.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

// Run one statement as a signed-in user (or as anon) and return the rows.
async function as(user, sql, params = []) {
  await db.exec(`set role ${user ? 'authenticated' : 'anon'}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? '']);
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}
const count = async (user, table) => (await as(user, `select count(*)::int n from ${table}`))[0].n;
const denied = (promise) => assert.rejects(promise, /permission denied|row-level security|not allowed|only the owner/);
// An update blocked by row-level security changes no rows instead of failing.
const unchanged = async (user, sql) => assert.equal((await as(user, `${sql} returning 1`)).length, 0);

before(async () => {
  await db.exec(SUPABASE_STUB);
  const dir = new URL('../supabase/migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(file, dir), 'utf8'));

  for (const [user, role] of [[OWNER, 'owner'], [MANAGER, 'branch_manager'], [STAFF, 'staff'],
                              [COLLEAGUE, 'staff'], [OTHER, 'staff']]) {
    await db.query('insert into auth.users values ($1, $2)', [user, `${user.slice(-2)}@test.local`]);
    await db.query('insert into public.profiles (id, full_name, email, phone, role) values ($1,$2,$3,$4,$5)',
      [user, `${role} ${user.slice(-2)}`, `${user.slice(-2)}@test.local`, '900000000', role]);
    await db.query('insert into public.staff_details (profile_id) values ($1)', [user]);
  }
  await db.query('insert into auth.users values ($1, $2)', [NEW, 'new@test.local']);
  await db.query(`insert into public.branches (id, name, code) values ($1,'A','AA'), ($2,'B','BB')`, [A, B]);
  for (const [user, branch] of [[MANAGER, A], [STAFF, A], [COLLEAGUE, A], [OTHER, B]]) {
    await db.query('insert into public.staff_branches values ($1,$2)', [user, branch]);
  }
  await db.query('insert into public.staff_salary (profile_id, salary_amount_paise, effective_from) values ($1, 100, now())', [STAFF]);
});

test('visitors who are not signed in can read nothing', async () => {
  for (const t of ['profiles', 'branches', 'staff_details', 'staff_salary', 'services']) {
    await denied(as(null, `select * from public.${t}`));
  }
  await denied(as(null, 'select * from public.branch_directory()'));
});

test('branches: own for staff and manager, all and editable for owner', async () => {
  assert.equal(await count(STAFF, 'public.branches'), 1);
  assert.equal(await count(MANAGER, 'public.branches'), 1);
  assert.equal(await count(OWNER, 'public.branches'), 2);
  for (const user of [STAFF, MANAGER]) {
    await denied(as(user, `insert into public.branches (name, code) values ('X','XX')`));
    await unchanged(user, `update public.branches set name = 'hacked'`);
    await denied(as(user, 'delete from public.branches'));
  }
  await as(OWNER, `insert into public.branches (name, code) values ('C','CC')`);
  await as(OWNER, `update public.branches set is_active = false where code = 'CC'`);
  await denied(as(OWNER, 'delete from public.branches'));
});

test('profiles: staff see own, manager own branch, owner all', async () => {
  assert.equal(await count(STAFF, 'public.profiles'), 1);
  assert.equal(await count(STAFF, 'public.staff_details'), 1);
  assert.equal(await count(MANAGER, 'public.profiles'), 3);
  assert.equal(await count(MANAGER, 'public.staff_details'), 3);
  assert.equal(await count(OWNER, 'public.profiles'), 5);
});

test('colleagues: staff see only name, designation, branch, photo in own branch', async () => {
  const rows = await as(STAFF, 'select * from public.branch_directory()');
  assert.equal(rows.length, 3);
  assert.deepEqual(Object.keys(rows[0]).sort(),
    ['branch_id', 'branch_name', 'designation', 'full_name', 'photo_path', 'profile_id']);
});

test('nobody changes their own role or writes profile tables directly', async () => {
  for (const user of [STAFF, MANAGER, OWNER]) {
    await denied(as(user, `update public.profiles set role = 'owner'`));
    await denied(as(user, `update public.staff_details set designation = 'boss'`));
    await denied(as(user, `insert into public.staff_branches values ('${user}', '${B}')`));
  }
});

test('basic details: self, manager for own-branch staff, owner for anyone', async () => {
  const edit = (user, target) =>
    as(user, `select public.update_basic_details($1, 'New name', '911', 'Kin', '922')`, [target]);
  await edit(STAFF, STAFF);
  await edit(MANAGER, STAFF);
  await edit(OWNER, OTHER);
  await denied(edit(STAFF, COLLEAGUE));
  await denied(edit(MANAGER, OTHER));
  await denied(edit(MANAGER, OWNER));
  const [row] = await as(STAFF, 'select emergency_contact_name from public.staff_details');
  assert.equal(row.emergency_contact_name, 'Kin');
});

test('only the owner adds staff, changes roles, or deactivates', async () => {
  const save = (user) => as(user,
    `select public.save_staff($1,'N','new@test.local',null,'staff','Clerk',null,null,null,$2)`, [NEW, [A, B]]);
  await denied(save(STAFF));
  await denied(save(MANAGER));
  await save(OWNER);
  assert.equal(await count(OWNER, `public.staff_branches where profile_id = '${NEW}'`), 2);
  // editing again must not use up another staff code
  const lastCode = async () => (await db.query('select last_value from public.staff_code_seq')).rows[0].last_value;
  const before = await lastCode();
  await save(OWNER);
  assert.equal(await lastCode(), before);
  await denied(as(MANAGER, `select public.set_staff_active($1, false)`, [STAFF]));
  await denied(as(OWNER, `select public.set_staff_active($1, false)`, [OWNER]));
});

test('salary is owner only', async () => {
  assert.equal(await count(STAFF, 'public.staff_salary'), 0);
  assert.equal(await count(MANAGER, 'public.staff_salary'), 0);
  assert.equal(await count(OWNER, 'public.staff_salary'), 1);
  const add = `insert into public.staff_salary (profile_id, salary_amount_paise, effective_from) values ('${STAFF}', 1, now())`;
  await denied(as(STAFF, add));
  await denied(as(MANAGER, add));
  await as(OWNER, add);
  await denied(as(OWNER, 'delete from public.staff_salary'));
});

test('services: staff view, manager add and edit, only owner disables; all logged', async () => {
  const add = (name) => `insert into public.services (name, category, actual_cost_paise, expected_days)
                         values ('${name}', 'Government', 100, 7)`;
  await denied(as(STAFF, add('s')));
  await as(MANAGER, add('PAN'));
  assert.equal(await count(STAFF, 'public.services'), 1);
  await unchanged(STAFF, `update public.services set actual_cost_paise = 1`);
  await as(MANAGER, `update public.services set actual_cost_paise = 200`);
  await denied(as(MANAGER, `update public.services set is_active = false`));
  await as(OWNER, `update public.services set is_active = false`);
  await denied(as(OWNER, 'delete from public.services'));

  assert.equal(await count(STAFF, 'public.service_change_log'), 0);
  const log = await as(MANAGER, 'select field, old_value, new_value, changed_by from public.service_change_log order by id');
  assert.deepEqual(log.map((r) => r.field), ['created', 'actual_cost_paise', 'is_active']);
  assert.deepEqual([log[1].old_value, log[1].new_value, log[1].changed_by], ['100', '200', MANAGER]);
  await denied(as(OWNER, 'delete from public.service_change_log'));
});

test('history names whoever made a change, even outside the manager branch', async () => {
  await as(OWNER, `update public.services set expected_days = 9`);
  const [latest] = await as(MANAGER, 'select * from public.service_history()');
  assert.match(latest.changed_by_name, /^owner/);
  assert.equal((await as(STAFF, 'select * from public.service_history()')).length, 0);
  await denied(as(null, 'select * from public.service_history()'));
});

test('only counter items may leave cost and days empty', async () => {
  await as(OWNER, `insert into public.services (name, category) values ('Xerox', 'Counter')`);
  await assert.rejects(as(OWNER, `insert into public.services (name, category) values ('Y', 'Government')`), /check constraint/);
});

test('staff photos follow the same rules', async () => {
  const upload = (user, target) =>
    as(user, `insert into storage.objects values ('staff-photos', '${target}/p.jpg')`);
  await upload(STAFF, STAFF);
  await upload(MANAGER, COLLEAGUE);
  await upload(OWNER, OTHER);
  await denied(upload(STAFF, COLLEAGUE));
  await denied(upload(MANAGER, OTHER));
  assert.equal(await count(STAFF, 'storage.objects'), 2); // own branch only
  await denied(as(STAFF, `select public.set_staff_photo($1, $2)`, [STAFF, `${OTHER}/p.jpg`]));
});

// ---- Step 2: daily book, wallets, closing ----
const rupee = (n) => Math.round(n * 100);
const addEntry = (user, branch, kind, amount, { charge = 0, mode = 'cash', note = null, service = null, daysAgo = 0 } = {}) =>
  as(user, `insert into public.entries (branch_id, business_date, kind, service_id, amount_paise, charge_paise, pay_mode, note)
            values ($1, public.today() - $2::int, $3, $4, $5, $6, $7, $8)`,
    [branch, daysAgo, kind, service, rupee(amount), rupee(charge), mode, note]);
const summary = async (user, branch) =>
  (await as(user, 'select * from public.day_summary($1, public.today())', [branch]))[0];
const money = (row) => [Number(row.cash_paise) / 100, Number(row.qr_paise) / 100, Number(row.income_paise) / 100];
const lastEntry = async () => (await db.query('select * from public.entries order by id desc limit 1')).rows[0];

test('money transfer: amount and charge can each be cash or QR', async () => {
  const cases = [
    // amount mode, charge mode, [cash, qr, income]
    ['cash', 'cash', [5560, 0, 20]],
    ['cash', 'qr', [5500, 60, 20]],
    ['qr', 'cash', [60, 5500, 20]],
    ['qr', 'qr', [0, 5560, 20]],
  ];
  // a day long past, so the totals tests below are not affected
  for (const [mode, chargeMode, expected] of cases) {
    const [row] = await as(OWNER, `insert into public.entries
        (branch_id, business_date, kind, amount_paise, charge_paise, pay_mode, charge_mode)
        values ($1, public.today() - 30, 'money_transfer', 550000, 6000, $2, $3) returning *`, [A, mode, chargeMode]);
    assert.deepEqual([row.cash_paise, row.qr_paise, row.income_paise].map((v) => Number(v) / 100), expected,
      `${mode} + ${chargeMode}`);
  }
  await assert.rejects(as(OWNER, `insert into public.entries (branch_id, kind, amount_paise, charge_mode)
      values ($1, 'recharge', 1, 'qr')`, [A]), /check constraint/);
});

test('each entry type moves cash, QR and income as agreed', async () => {
  const { id: xerox } = (await db.query(`select id from public.services where name = 'Xerox'`)).rows[0];
  const cases = [
    // kind, amount, options, [cash, qr, income]
    ['sale', 10, { service: xerox }, [10, 0, 10]],
    ['sale', 10, { service: xerox, mode: 'qr' }, [0, 10, 10]],
    ['money_transfer', 5500, { charge: 60 }, [5560, 0, 20]],
    ['money_transfer', 1000, { charge: 50 }, [1050, 0, 16.67]],
    ['aeps_cash', 100, { charge: 10 }, [-90, 0, 10]],
    ['qr_cash', 100, { charge: 10, mode: 'qr' }, [-100, 10, 10]],
    ['recharge', 200, {}, [200, 0, 0]],
    ['expense', 50, { note: 'tea' }, [-50, 0, 0]],
    ['top_up', 500, {}, [-500, 0, 0]],
  ];
  for (const [kind, amount, options, expected] of cases) {
    await addEntry(STAFF, A, kind, amount, options);
    assert.deepEqual(money(await lastEntry()), expected, `${kind} ${amount}`);
  }
});

test('expected cash matches the hand calculation and ignores QR', async () => {
  await db.query('update public.branches set opening_cash_paise = $1 where id = $2', [rupee(2000), A]);
  // 10 + 5560 + 1050 - 90 - 100 + 200 - 50 - 500 = 6080, plus 2000 opening
  const s = await summary(STAFF, A);
  assert.equal(Number(s.expected_paise), rupee(8080));
  assert.equal(Number(s.qr_paise), rupee(20));
  assert.equal(Number(s.expense_paise), rupee(50));
});

test('entries: own branch only, no editing, no faking, expenses need a note', async () => {
  await denied(addEntry(OTHER, A, 'recharge', 1));
  assert.equal(await count(OTHER, 'public.entries'), 0);
  assert.equal((await as(OTHER, 'select * from public.day_entries($1, public.today())', [A])).length, 0);
  await addEntry(OWNER, B, 'recharge', 1);
  for (const user of [STAFF, MANAGER, OWNER]) {
    await denied(as(user, 'update public.entries set amount_paise = 1'));
    await denied(as(user, 'delete from public.entries'));
    await denied(as(user, `insert into public.entries (branch_id, kind, amount_paise, created_by)
                           values ('${A}', 'recharge', 1, '${OWNER}')`));
  }
  await assert.rejects(addEntry(STAFF, A, 'expense', 5), /check constraint/);
  await assert.rejects(addEntry(STAFF, A, 'sale', 5), /check constraint/);
});

test('late entries: staff up to yesterday, manager and owner older days, nobody the future', async () => {
  await addEntry(STAFF, A, 'recharge', 1, { daysAgo: 1 });
  await denied(addEntry(STAFF, A, 'recharge', 1, { daysAgo: 2 }));
  await addEntry(MANAGER, A, 'recharge', 1, { daysAgo: 2 });
  await denied(addEntry(OWNER, A, 'recharge', 1, { daysAgo: -1 }));
});

test('cancelling: anyone in the branch within 24 hours, then only manager or owner', async () => {
  const add = async () => { await addEntry(STAFF, A, 'recharge', 7); return (await lastEntry()).id; };
  const cancel = (user, entry, why = 'typed twice') => as(user, 'select public.cancel_entry($1, $2)', [entry, why]);
  const fresh = await add();
  await denied(cancel(OTHER, fresh));
  await assert.rejects(cancel(COLLEAGUE, fresh, ' '), /reason/);
  const before = Number((await summary(STAFF, A)).expected_paise);
  await cancel(COLLEAGUE, fresh);
  assert.equal(Number((await summary(STAFF, A)).expected_paise), before - rupee(7));
  const old = await add();
  await db.query(`update public.entries set created_at = now() - interval '25 hours' where id = $1`, [old]);
  await denied(cancel(STAFF, old));
  await cancel(MANAGER, old);
  assert.equal((await db.query('select cancelled_by from public.entries where id = $1', [old])).rows[0].cancelled_by, MANAGER);
});

test('closing: expected is computed, a mismatch needs a note, manager verifies', async () => {
  const expected = Number((await summary(STAFF, A)).expected_paise);
  const close = (user, counted, note = null) =>
    as(user, 'select public.close_day($1, public.today(), $2, $3)', [A, counted, note]);
  await denied(close(OTHER, expected));
  await assert.rejects(close(STAFF, expected - 100), /add a note/);
  await close(STAFF, expected - 100, 'one rupee short');
  const [row] = await as(STAFF, 'select * from public.day_closings order by id desc');
  assert.equal(Number(row.expected_paise), expected);
  await denied(as(STAFF, 'select public.verify_closing($1)', [row.id]));
  await as(MANAGER, 'select public.verify_closing($1)', [row.id]);
  await denied(as(STAFF, 'update public.day_closings set counted_paise = 0'));
  // a late entry leaves the stored figure, so the screen can flag the difference
  await addEntry(STAFF, A, 'recharge', 5);
  assert.equal(Number((await summary(STAFF, A)).expected_paise), expected + rupee(5));
});

test('wallets: owner creates, branch people record balances, history stays', async () => {
  const create = (user) => as(user, `insert into public.wallets (branch_id, name) values ($1, 'AEPS')`, [A]);
  await denied(create(STAFF));
  await denied(create(MANAGER));
  await create(OWNER);
  const [{ id: wallet }] = await as(STAFF, 'select id from public.wallets');
  const read = (user) => as(user,
    `insert into public.wallet_readings (wallet_id, moment, balance_paise) values ($1, 'start', 100)`, [wallet]);
  await read(STAFF);
  await read(MANAGER);
  await denied(read(OTHER));
  assert.equal(await count(OTHER, 'public.wallet_readings'), 0);
  await denied(as(OWNER, 'delete from public.wallet_readings'));
});

test('a deactivated person loses all access and keeps their history', async () => {
  await as(OWNER, `select public.set_staff_active($1, false)`, [STAFF]);
  for (const t of ['profiles', 'branches', 'staff_details', 'staff_branches', 'services']) {
    assert.equal(await count(STAFF, `public.${t}`), 0, t);
  }
  assert.equal((await as(STAFF, 'select * from public.branch_directory()')).length, 0);
  await denied(as(STAFF, `select public.update_basic_details($1,'x',null,null,null)`, [STAFF]));
  assert.equal(await count(OWNER, `public.profiles where id = '${STAFF}'`), 1);
});

// ---- Step 3a: tickets ----
let SERVICE;
const newTicket = async (user, { branch = A, phone = '9000000001', charged = 500, paid = 0, mode = 'cash' } = {}) =>
  (await as(user, 'select public.create_ticket($1, $2, $3, $4, $5, $6, $7) id',
    [branch, phone, 'Customer', SERVICE, rupee(charged), rupee(paid), mode]))[0].id;
const one = async (user, ticket) => (await as(user, `select * from public.ticket_list('all', null, $1)`, [ticket]))[0];
const status = (user, ticket, next, why = null) =>
  as(user, 'select public.set_ticket_status($1, $2, $3)', [ticket, next, why]);
const pay = (user, ticket, amount, mode = 'cash') =>
  as(user, 'select public.pay_ticket($1, $2, $3)', [ticket, rupee(amount), mode]);
const refund = (user, ticket, amount, why = 'rejected by office') =>
  as(user, 'select public.refund_ticket($1, $2, $3, $4)', [ticket, rupee(amount), 'cash', why]);
const cancelPayment = async (user, ticket) => {
  const { id } = (await db.query(`select max(id) id from public.entries
    where ticket_id = $1 and kind = 'ticket_payment' and cancelled_at is null`, [ticket])).rows[0];
  return as(user, 'select public.cancel_entry($1, $2)', [id, 'mistake']);
};
const drawer = async () => Number((await summary(STAFF, A)).expected_paise) / 100;

test('only the owner chooses which services need a ticket; those cannot be quick sales', async () => {
  await db.query('update public.profiles set is_active = true'); // the test above deactivated someone
  const [row] = await as(MANAGER, `insert into public.services (name, category, actual_cost_paise, required_documents, expected_days)
    values ('Passport', 'Government', 35000, '{Photo,Address proof}', 7) returning id, needs_ticket`);
  SERVICE = row.id;
  assert.equal(row.needs_ticket, true);
  await denied(as(MANAGER, `update public.services set needs_ticket = false where id = $1`, [SERVICE]));
  await denied(as(MANAGER, `insert into public.services (name, category, needs_ticket) values ('Z', 'Counter', true)`));
  await assert.rejects(addEntry(STAFF, A, 'sale', 5, { service: SERVICE }), /needs a ticket/);
  await as(OWNER, `update public.services set needs_ticket = false where id = $1`, [SERVICE]);
  await addEntry(STAFF, A, 'sale', 5, { service: SERVICE, daysAgo: 1 });
  await assert.rejects(newTicket(STAFF), /needs a ticket/);
  await as(OWNER, `update public.services set needs_ticket = true where id = $1`, [SERVICE]);
});

test('a ticket goes from New to Delivered only when fully paid; cash reaches the drawer', async () => {
  const before = await drawer();
  const ticket = await newTicket(STAFF, { paid: 200 });
  let row = await one(STAFF, ticket);
  assert.equal(row.number, 'AA-0001');
  assert.deepEqual([row.status, Number(row.paid_paise), Number(row.cost_paise), Number(row.missing_documents)],
    ['new', rupee(200), rupee(350), 2]);
  assert.equal(await drawer(), before + 200);

  await assert.rejects(status(STAFF, ticket, 'delivered'), /full amount/);
  await assert.rejects(pay(STAFF, ticket, 301), /more than the amount due/);
  await status(COLLEAGUE, ticket, 'in_progress');
  await pay(COLLEAGUE, ticket, 300, 'qr');
  assert.equal(await drawer(), before + 200); // QR stays out of the drawer
  await status(STAFF, ticket, 'delivered');
  await assert.rejects(cancelPayment(STAFF, ticket), /change the ticket status/);
  // a finished ticket is reopened only by a manager or the owner, with a reason
  await assert.rejects(status(STAFF, ticket, 'ready', 'mistake'), /manager or the owner/);
  await assert.rejects(status(MANAGER, ticket, 'ready'), /reason is required/);
  await status(MANAGER, ticket, 'ready', 'delivered by mistake');
  await cancelPayment(STAFF, ticket);
  row = await one(STAFF, ticket);
  assert.equal(Number(row.paid_paise), rupee(200));
});

test('documents, notes and takeover are recorded', async () => {
  const ticket = await newTicket(STAFF);
  assert.equal((await one(STAFF, ticket)).number, 'AA-0002');
  const docs = await as(COLLEAGUE, 'select id from public.ticket_documents where ticket_id = $1', [ticket]);
  await as(COLLEAGUE, 'select public.set_document_received($1, true)', [docs[0].id]);
  await as(COLLEAGUE, 'select public.take_ticket($1)', [ticket]);
  await as(COLLEAGUE, `select public.add_ticket_note($1, 'Called customer')`, [ticket]);
  const row = await one(STAFF, ticket);
  assert.equal(Number(row.missing_documents), 1);
  assert.equal(row.handled_by_name, 'staff 04');
  assert.equal((await as(STAFF, 'select * from public.ticket_history($1)', [ticket])).length, 4);
  assert.equal((await as(STAFF, `select public.find_customer('9000000001') n`))[0].n, 'Customer');
});

test('refunds: manager or owner, only on cancelled or rejected tickets, never more than paid', async () => {
  const ticket = await newTicket(STAFF, { paid: 500 });
  await assert.rejects(refund(MANAGER, ticket, 100), /cancelled or rejected/);
  await assert.rejects(status(STAFF, ticket, 'rejected'), /reason/);
  await status(STAFF, ticket, 'rejected', 'wrong documents');
  await assert.rejects(pay(STAFF, ticket, 1), /closed/);
  await denied(refund(STAFF, ticket, 100));
  await assert.rejects(refund(MANAGER, ticket, 501), /more than the customer paid/);
  const before = await drawer();
  await refund(MANAGER, ticket, 400);
  assert.equal(await drawer(), before - 400);
  assert.equal(Number((await one(STAFF, ticket)).paid_paise), rupee(100));
  await assert.rejects(cancelPayment(MANAGER, ticket), /cancel the refund first/);
});

test('another branch sees and changes nothing; nobody writes ticket tables directly', async () => {
  const ticket = await newTicket(STAFF);
  assert.equal(await one(OTHER, ticket), undefined);
  for (const table of ['tickets', 'customers', 'ticket_documents', 'ticket_events']) {
    assert.equal(await count(OTHER, `public.${table}`), 0);
    await denied(as(null, `select * from public.${table}`));
  }
  assert.equal((await as(OTHER, 'select * from public.ticket_history($1)', [ticket])).length, 0);
  assert.equal((await as(OTHER, 'select * from public.ticket_money($1)', [ticket])).length, 0);
  await denied(newTicket(OTHER));
  await denied(pay(OTHER, ticket, 1));
  await denied(status(OTHER, ticket, 'ready'));
  await denied(as(OTHER, 'select public.take_ticket($1)', [ticket]));
  await denied(as(OWNER, 'update public.tickets set charged_paise = 0'));
  await denied(as(STAFF, 'select public.my_ticket($1)', [ticket]));
  await denied(as(STAFF, `insert into public.entries (branch_id, kind, amount_paise, ticket_id)
                          values ($1, 'ticket_payment', 1, $2)`, [A, ticket]));
  assert.ok(await one(OWNER, ticket));
});

test('follow-up lists: overdue, stuck at office, dues', async () => {
  const ticket = await newTicket(STAFF, { phone: '9000000002' });
  const numbers = async (view) =>
    (await as(STAFF, 'select number from public.ticket_list($1, $2)', [view, '9000000002'])).length;
  assert.deepEqual([await numbers('overdue'), await numbers('stuck'), await numbers('dues')], [0, 0, 1]);
  await status(STAFF, ticket, 'submitted');
  await db.query(`update public.tickets set due_date = public.today() - 1, status_since = now() - interval '8 days'
                  where id = $1`, [ticket]);
  assert.deepEqual([await numbers('overdue'), await numbers('stuck'), await numbers('missing')], [1, 1, 1]);
});

// ---- Step 3b: document copies ----
test('document copies: consent first, own branch only, every view logged', async () => {
  const ticket = await newTicket(STAFF, { phone: '9000000003' });
  const [doc] = await as(STAFF, 'select id from public.ticket_documents where ticket_id = $1 order by id', [ticket]);
  const path = `${ticket}/a.jpg`;
  const upload = (user, name) => as(user, `insert into storage.objects values ('ticket-documents', $1)`, [name]);
  const add = (user, name, document = doc.id) =>
    as(user, 'select public.add_ticket_file($1, $2, $3)', [ticket, document, name]);

  await denied(upload(STAFF, path));
  await assert.rejects(add(STAFF, path), /consent/);
  await denied(as(OTHER, 'select public.record_consent($1)', [ticket]));
  await as(STAFF, 'select public.record_consent($1)', [ticket]);
  // copies live in Cloudflare R2 now; the old Supabase bucket takes nothing, even after consent
  await denied(upload(STAFF, path));
  await denied(add(STAFF, `${A}/a.jpg`));
  await add(STAFF, path);
  assert.equal(Number((await one(STAFF, ticket)).missing_documents), 1);

  // the bucket and the file tables cannot be read around the log
  for (const user of [STAFF, MANAGER, OWNER]) {
    assert.equal((await as(user, `select * from storage.objects where bucket_id = 'ticket-documents'`)).length, 0);
    await denied(as(user, 'select * from public.ticket_files'));
    await denied(as(user, 'select * from public.file_views'));
  }
  const [file] = await as(COLLEAGUE, 'select * from public.file_list($1)', [ticket]);
  assert.equal((await as(OTHER, 'select * from public.file_list($1)', [ticket])).length, 0);
  await denied(as(OTHER, 'select public.open_file($1)', [file.id]));
  assert.equal((await as(COLLEAGUE, 'select public.open_file($1) p', [file.id]))[0].p, path);
  const log = await as(MANAGER, 'select * from public.file_view_log($1)', [ticket]);
  assert.deepEqual(log.map((v) => v.viewed_by_name), ['staff 04']);
  assert.equal((await as(STAFF, 'select * from public.file_view_log($1)', [ticket])).length, 0);

  const remove = (user, why = 'wrong photo') => as(user, 'select public.remove_file($1, $2)', [file.id, why]);
  await denied(remove(COLLEAGUE)); // not the uploader
  await assert.rejects(remove(STAFF, ' '), /reason/);
  await remove(STAFF);
  assert.equal((await as(STAFF, 'select * from public.file_list($1)', [ticket])).length, 0);
  await denied(as(STAFF, 'select public.open_file($1)', [file.id]));
});

test('copies expire 45 days after the work is finished; records stay; only the server deletes', async () => {
  const ticket = await newTicket(STAFF, { phone: '9000000045' });
  await as(STAFF, 'select public.record_consent($1)', [ticket]);
  await as(STAFF, 'select public.add_ticket_file($1, null, $2)', [ticket, `${ticket}/old.jpg`]);
  const mine = async () => (await server('select * from public.expired_copies()'))
    .filter((copy) => copy.path.startsWith(ticket));
  const age = (finished, uploaded) => Promise.all([
    db.query(`update public.tickets set status_since = now() - $2 * interval '1 day' where id = $1`, [ticket, finished]),
    db.query(`update public.ticket_files set uploaded_at = now() - $2 * interval '1 day' where ticket_id = $1`, [ticket, uploaded]),
  ]);

  await age(100, 100);
  assert.equal((await mine()).length, 0); // still open
  await status(STAFF, ticket, 'cancelled', 'customer left');
  await age(44, 100);
  assert.equal((await mine()).length, 0);
  await age(46, 1);
  assert.equal((await mine()).length, 0); // added after it finished
  await age(46, 100);
  const [copy] = await mine();

  for (const user of [null, STAFF, OWNER]) {
    await denied(as(user, 'select * from public.expired_copies()'));
    await denied(as(user, 'select public.copies_deleted($1)', [[copy.id]]));
  }
  await server('select public.copies_deleted($1)', [[copy.id]]);
  assert.equal((await mine()).length, 0);
  assert.equal((await as(STAFF, 'select * from public.file_list($1)', [ticket])).length, 0);
  await denied(as(STAFF, 'select public.open_file($1)', [copy.id]));
  const kept = await db.query('select deleted_at from public.ticket_files where ticket_id = $1', [ticket]);
  assert.equal(kept.rows.length, 1);
  const history = await as(STAFF, 'select note from public.ticket_history($1)', [ticket]);
  assert.ok(history.some((e) => e.note === 'Copies deleted after 45 days: 1'));
});

test('the document store refuses to grow past 9 GB; deleted copies free their room', async () => {
  const ticket = await newTicket(STAFF, { phone: '9000000090' });
  await as(STAFF, 'select public.record_consent($1)', [ticket]);
  const add = (name) => as(STAFF, 'select public.add_ticket_file($1, null, $2)', [ticket, `${ticket}/${name}`]);
  await add('big_8900000000.pdf');
  await assert.rejects(add('next_200000000.jpg'), /store is full/);
  await db.query('update public.ticket_files set deleted_at = now() where ticket_id = $1', [ticket]);
  await add('next_200000000.jpg');
  await db.query('update public.ticket_files set deleted_at = now() where ticket_id = $1', [ticket]);
});

// ---- Helper: the server (service_role) calls the functions only it may call ----
async function server(sql, params = []) {
  await db.exec('set role service_role');
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role'); }
}

// ---- Step 4a: attendance ----
test('attendance: fresh code, near the shop, own phone, one in and one out', async () => {
  await db.query('update public.branches set latitude = 13.0100, longitude = 80.1500 where id = $1', [A]);
  const codeNow = async () => (await as(MANAGER, 'select public.branch_code($1) c', [A]))[0].c;
  await denied(as(STAFF, 'select public.branch_code($1)', [A]));
  await denied(as(OTHER, 'select public.branch_code($1)', [A]));
  for (const user of [STAFF, OWNER]) {
    await denied(as(user, 'select * from public.branch_secrets'));
    await denied(as(user, 'select * from public.registered_phones'));
    await denied(as(user, 'insert into public.attendance (profile_id, branch_id, check_in_distance_m) values ($1, $2, 0)', [user, A]));
    await denied(as(user, `select public.code_for('x', 1)`));
  }

  const phone = (n) => `phone-${n}-${'x'.repeat(30)}`;
  const mark = async (user, way, { code, from = phone(user.slice(-1)), lat = 13.0101, lng = 80.1500 } = {}) =>
    as(user, 'select public.mark_attendance($1, $2, $3, $4, $5, $6)', [A, code ?? await codeNow(), way, from, lat, lng]);

  await codeNow(); // creates the secret
  const stale = (await db.query(`select public.code_for(secret, floor(extract(epoch from now()) / 60)::bigint - 3) c
                                from public.branch_secrets where branch_id = $1`, [A])).rows[0].c;
  await assert.rejects(mark(STAFF, 'in', { code: stale }), /code is old/);
  await assert.rejects(mark(STAFF, 'in', { lat: 13.0120 }), /metres from the shop/); // about 220 m away
  await assert.rejects(mark(STAFF, 'out'), /no open check-in/);
  await denied(mark(OTHER, 'in'));
  await denied(mark(MANAGER, 'in')); // the manager runs the shop screen and does not check in
  // a closed screen: even a fresh code stops working
  const fresh = await codeNow();
  await as(STAFF, 'select public.close_screen($1)', [A]); // staff cannot close it: nothing changes
  assert.equal((await db.query('select screen_until > now() open from public.branch_secrets where branch_id = $1', [A])).rows[0].open, true);
  await as(MANAGER, 'select public.close_screen($1)', [A]);
  await assert.rejects(mark(STAFF, 'in', { code: fresh }), /screen is closed/);
  await db.query(`update public.branch_secrets set screen_until = now() - interval '1 second' where branch_id = $1`, [A]);
  await assert.rejects(mark(STAFF, 'in', { code: fresh }), /screen is closed/); // left open on a hidden tab: it runs out
  await mark(STAFF, 'in');
  await assert.rejects(mark(STAFF, 'in'), /already checked in/);
  await assert.rejects(mark(STAFF, 'out', { from: phone('new') }), /registered phone/);
  await assert.rejects(mark(COLLEAGUE, 'in', { from: phone(STAFF.slice(-1)) }), /someone else/);
  await mark(STAFF, 'out');
  await assert.rejects(mark(STAFF, 'out'), /no open check-in/);
  await mark(COLLEAGUE, 'in');

  assert.equal(await count(STAFF, 'public.attendance'), 1);
  assert.equal(await count(MANAGER, 'public.attendance'), 2);
  assert.equal(await count(OWNER, 'public.attendance'), 2);
  assert.equal(await count(OTHER, 'public.attendance'), 0);

  const reset = (user, target) => as(user, 'select public.reset_phone($1)', [target]);
  await denied(reset(STAFF, STAFF));
  await denied(reset(MANAGER, MANAGER));
  await denied(reset(MANAGER, OTHER));
  await reset(MANAGER, STAFF);
  await assert.rejects(mark(STAFF, 'in', { from: phone('new') }), /already checked in/);
});

// ---- Step 4b: daily view and corrections ----
test('attendance day: late, present, absent, weekly off, holiday; corrections are logged', async () => {
  await db.query('delete from public.attendance');
  const day = (await db.query(`select (public.today() - 10)::text d, extract(dow from public.today() - 10)::int w`)).rows[0];
  await db.query(`update public.staff_details set shift_start = '09:30' where profile_id in ($1, $2, $3)`,
    [MANAGER, STAFF, COLLEAGUE]);
  const came = (user, time) => db.query(
    `insert into public.attendance (profile_id, work_date, branch_id, check_in)
     values ($1, $2, $3, ($2::date + $4::time) at time zone 'Asia/Kolkata')`, [user, day.d, A, time]);
  const states = async (user = MANAGER) => Object.fromEntries(
    (await as(user, 'select * from public.attendance_day($1, $2)', [A, day.d])).filter((r) => r.profile_id !== NEW).map((r) => [r.profile_id, r.state]));

  await came(STAFF, '09:40:59');   // within the 10 minutes
  await came(COLLEAGUE, '09:41');  // one minute past
  // the manager runs the shop and is not on the attendance list
  assert.deepEqual(await states(), { [STAFF]: 'present', [COLLEAGUE]: 'late' });
  assert.deepEqual(await states(STAFF), {}); // staff do not get the branch view

  await db.query('delete from public.attendance where profile_id = $1', [COLLEAGUE]);
  assert.equal((await states())[COLLEAGUE], 'absent');
  await as(OWNER, 'select public.set_weekly_off($1, $2::smallint)', [COLLEAGUE, day.w]);
  await denied(as(MANAGER, 'select public.set_weekly_off($1, $2::smallint)', [STAFF, 1]));
  assert.equal((await states())[COLLEAGUE], 'weekly_off');
  await as(OWNER, 'select public.set_weekly_off($1, null)', [COLLEAGUE]);
  await came(COLLEAGUE, '09:41');
  await denied(as(MANAGER, `insert into public.holidays values ($1, 'x')`, [day.d]));
  await as(OWNER, `insert into public.holidays values ($1, 'Festival')`, [day.d]);
  assert.deepEqual(await states(), { [STAFF]: 'present', [COLLEAGUE]: 'late' });
  await db.query('delete from public.attendance where profile_id = $1', [STAFF]);
  assert.equal((await states())[STAFF], 'holiday');
  await came(STAFF, '09:40:59');

  const correct = (user, target, { from = '09:30', to = '18:00', why = 'phone was dead', branch = A } = {}) =>
    as(user, 'select public.correct_attendance($1, $2, $3, $4, $5, $6)', [target, branch, day.d, from, to, why]);
  await denied(correct(STAFF, STAFF));
  await denied(correct(MANAGER, MANAGER));
  await denied(correct(MANAGER, OTHER, { branch: B }));
  await denied(correct(MANAGER, OTHER));
  await assert.rejects(correct(MANAGER, COLLEAGUE, { why: ' ' }), /reason/);
  await assert.rejects(correct(MANAGER, COLLEAGUE, { to: '08:00' }), /before check-in/);
  await correct(MANAGER, COLLEAGUE);
  assert.equal((await states())[COLLEAGUE], 'present');
  await correct(OWNER, MANAGER, { to: null });
  const log = await as(MANAGER, 'select * from public.correction_list($1, $2)', [A, day.d]);
  assert.equal(log.length, 2);
  assert.ok(log[1].old_check_in && !log[0].old_check_in);
  for (const user of [MANAGER, OWNER]) {
    await denied(as(user, 'update public.attendance set check_in = now()'));
    await denied(as(user, 'delete from public.attendance_corrections'));
  }
});

// ---- Step 4c: leave ----
test('leave: apply, recommend, approve, balance, and it shows on the daily view', async () => {
  await db.query('delete from public.attendance_corrections');
  await db.query('delete from public.attendance');
  await db.query('delete from public.holidays');
  await db.query('update public.staff_details set weekly_off = null');
  // a Monday well ahead, kept inside one year
  const start = (await db.query(`
    select (date_trunc('week', make_date(extract(year from public.today())::int + 1, 3, 1)))::text::date::text d`)).rows[0].d;
  const at = async (n) => (await db.query('select ($1::date + $2::int)::text d', [start, n])).rows[0].d;
  const apply = async (user, from, to, why = 'family function') =>
    as(user, 'select public.apply_leave($1, $2, $3)', [await at(from), await at(to), why]);
  const list = (user) => as(user, 'select * from public.leave_list()');

  await db.query(`insert into public.holidays values ($1, 'H')`, [await at(1)]);
  await as(OWNER, 'select public.set_weekly_off($1, 3::smallint)', [STAFF]); // Wednesday
  await denied(apply(OWNER, 0, 0));
  await assert.rejects(apply(STAFF, 2, 2), /holidays or weekly offs/);
  await assert.rejects(apply(STAFF, 0, 3, ' '), /reason/);
  await assert.rejects(as(STAFF, `select public.apply_leave(public.today() - 8, public.today() - 8, 'x')`), /7 days back|each year/);
  await apply(STAFF, 0, 3); // Monday to Thursday: holiday and weekly off not counted
  const [request] = await list(STAFF);
  assert.equal(request.days, 2);
  await assert.rejects(apply(STAFF, 3, 4), /already have leave/);
  await assert.rejects(apply(STAFF, 7, 20), /not enough leave/);
  assert.equal((await list(COLLEAGUE)).length, 0);
  assert.equal((await list(MANAGER)).length, 1);
  assert.equal((await list(OTHER)).length, 0);

  const recommend = (user) => as(user, `select public.recommend_leave($1, true, 'ok')`, [request.id]);
  const decide = (user, yes, note = null) => as(user, 'select public.decide_leave($1, $2, $3)', [request.id, yes, note]);
  for (const user of [STAFF, COLLEAGUE, OWNER]) await denied(recommend(user));
  await recommend(MANAGER);
  await denied(decide(MANAGER, true));
  await assert.rejects(decide(OWNER, false), /reason/);
  await decide(OWNER, true);
  await assert.rejects(decide(OWNER, true), /already decided/);

  const year = start.slice(0, 4);
  const view = await as(MANAGER, 'select * from public.attendance_day($1, $2)', [A, await at(0)]);
  assert.equal(view.find((r) => r.profile_id === STAFF).state, 'on_leave', year);
  await denied(apply(MANAGER, 7, 7)); // managers do not apply for leave

  await denied(as(COLLEAGUE, 'select public.cancel_leave($1)', [request.id]));
  await as(STAFF, 'select public.cancel_leave($1)', [request.id]); // approved but not started
  assert.equal((await list(STAFF))[0].status, 'cancelled');
  assert.deepEqual((await as(STAFF, 'select * from public.my_leave_balance()'))[0],
    { allowed: 12, approved: 0, pending: 0 });
  await unchanged(MANAGER, 'update public.leave_settings set days_per_year = 30');
  await as(OWNER, 'update public.leave_settings set days_per_year = 15');
  for (const user of [STAFF, OWNER]) await denied(as(user, 'select * from public.leave_requests'));
});

// ---- Step 5a: owner dashboard ----
test('dashboard: owner only; the day totals match a hand calculation', async () => {
  const board = async () => (await as(OWNER, 'select * from public.dashboard()')).find((r) => r.branch_id === A);
  const keys = ['collected_paise', 'service_paise', 'revenue_paise', 'unreceived_paise', 'expense_paise',
                'overdue', 'dues', 'due_paise'];
  const before = await board();
  const added = async () => {
    const now = await board();
    return keys.map((k) => (Number(now[k]) - Number(before[k])) / (k === 'overdue' || k === 'dues' ? 1 : 100));
  };
  const { id: xerox } = (await db.query(`select id from public.services where name = 'Xerox'`)).rows[0];

  await addEntry(STAFF, A, 'sale', 10, { service: xerox, mode: 'qr' });
  await addEntry(STAFF, A, 'money_transfer', 5500, { charge: 60 });
  await addEntry(STAFF, A, 'aeps_cash', 100, { charge: 10 });
  await addEntry(STAFF, A, 'recharge', 200);
  await addEntry(STAFF, A, 'expense', 50, { note: 'tea' });
  await addEntry(STAFF, A, 'top_up', 500);
  await newTicket(STAFF, { paid: 500 });                        // charged 500, cost 350
  const part = await newTicket(STAFF, { paid: 100 });           // still owes 400
  const rejected = await newTicket(STAFF, { paid: 200 });
  await status(STAFF, rejected, 'rejected', 'wrong documents'); // taken out
  await refund(MANAGER, rejected, 150);
  // collected 10 + 60 + 10 + 500 + 100 + 200 - 150; income 10 + 20 + 10; ticket revenue 150 + 150
  assert.deepEqual(await added(), [730, 700, 340, 150, 50, 0, 1, 400]);

  await db.query('update public.tickets set due_date = public.today() - 1 where id = $1', [part]);
  assert.equal((await added())[5], 1);
  for (const user of [STAFF, MANAGER]) {
    assert.equal((await as(user, 'select * from public.dashboard()')).length, 0);
  }
  await denied(as(null, 'select * from public.dashboard()'));
});

// ---- Step 5b: owner expenses ----
test('owner expenses: owner only, never edited, drawer untouched, cancelled with a reason', async () => {
  const add = (user, branch = A, daysAgo = 0, purpose = 'rent') => as(user,
    `insert into public.owner_expenses (branch_id, business_date, amount_paise, purpose)
     values ($1, public.today() - $2::int, 500000, $3)`, [branch, daysAgo, purpose]);
  const before = await drawer();
  await add(OWNER);
  await add(OWNER, null, 40); // general, an older day
  assert.equal(await drawer(), before);
  await denied(add(OWNER, A, -1));
  await assert.rejects(add(OWNER, A, 0, ' '), /check constraint/);
  for (const user of [STAFF, MANAGER]) {
    await denied(add(user));
    assert.equal(await count(user, 'public.owner_expenses'), 0);
  }
  await denied(as(null, 'select * from public.owner_expenses'));
  await denied(as(OWNER, 'update public.owner_expenses set amount_paise = 1'));
  await denied(as(OWNER, 'delete from public.owner_expenses'));

  const [{ id: expense }] = await as(OWNER, 'select id from public.owner_expenses order by id');
  const cancel = (user, why) => as(user, 'select public.cancel_owner_expense($1, $2)', [expense, why]);
  await denied(cancel(MANAGER, 'x'));
  await assert.rejects(cancel(OWNER, ' '), /reason/);
  await cancel(OWNER, 'typed twice');
  const [row] = await as(OWNER, 'select * from public.owner_expenses where id = $1', [expense]);
  assert.deepEqual([row.cancelled_by, row.cancel_reason], [OWNER, 'typed twice']);
});

// ---- Step 5c: renewal reminders ----
test('renewals: owner only, from 30 days before, gone once the customer comes back', async () => {
  const phone = '9000000009';
  const due = async () => (await as(OWNER, 'select * from public.renewals()')).filter((r) => r.mobile === phone);
  await db.query('update public.services set renewal_period_months = 12 where id = $1', [SERVICE]);
  const ticket = await newTicket(STAFF, { phone, paid: 500 });
  await status(STAFF, ticket, 'delivered');
  const deliveredAgo = (days) => db.query(
    `update public.tickets set status_since = now() - interval '12 months' + make_interval(days => $2) where id = $1`,
    [ticket, days]);

  await deliveredAgo(40); // due in about 40 days
  assert.equal((await due()).length, 0);
  await deliveredAgo(20);
  const [row] = await due();
  assert.deepEqual([row.ticket_id, row.branch_id, row.customer_name], [ticket, A, 'Customer']);
  await deliveredAgo(-100); // long past due still shows
  assert.equal((await due()).length, 1);
  for (const user of [STAFF, MANAGER]) {
    assert.equal((await as(user, 'select * from public.renewals()')).length, 0);
  }
  await denied(as(null, 'select * from public.renewals()'));

  const again = await newTicket(STAFF, { phone });
  assert.equal((await due()).length, 0);
  await status(STAFF, again, 'cancelled', 'changed their mind');
  assert.equal((await due()).length, 1);
});

// ---- Step 5d: chart figures ----
test('report: owner only, and its totals match the dashboard', async () => {
  const report = async (user, from = 0) => (await as(user,
    'select public.report(public.today() - $1::int, public.today()) r', [from]))[0].r;
  const rows = await report(OWNER);
  const board = await as(OWNER, 'select * from public.dashboard()');
  const own = (await db.query(`select branch_id, coalesce(sum(amount_paise), 0)::int total from public.owner_expenses
    where cancelled_at is null and business_date = public.today() group by branch_id`)).rows;
  for (const b of board) {
    const mine = rows.filter((r) => r.branch_id === b.branch_id);
    const total = (key) => mine.reduce((sum, r) => sum + r[key], 0);
    const extra = own.find((o) => o.branch_id === b.branch_id)?.total ?? 0;
    assert.equal(total('revenue'), Number(b.revenue_paise), `${b.branch_name} revenue`);
    // staff expenses reduce only the drawer; the owner's profit counts the owner's own expenses
    assert.equal(total('expense'), extra, `${b.branch_name} expense`);
  }
  const sources = new Set(rows.map((r) => r.source));
  for (const source of ['Passport – Government', 'Xerox', 'money_transfer']) assert.ok(sources.has(source), source);
  // an older general owner expense shows only when the period reaches it
  await db.query(`insert into public.owner_expenses (business_date, amount_paise, purpose, created_by)
                  values (public.today() - 20, 700, 'x', $1)`, [OWNER]);
  const general = (list) => list.filter((r) => r.branch_id === null && r.expense === 700).length;
  assert.deepEqual([general(await report(OWNER, 6)), general(await report(OWNER, 29))], [0, 1]);
  for (const user of [STAFF, MANAGER]) assert.deepEqual(await report(user, 29), []);
  await denied(as(null, 'select public.report(public.today(), public.today())'));
});

// ---- Owner profit method ----
test('owner profit: a sale counts price minus cost; a staff expense counts once the owner picks it', async () => {
  const [{ id: pvc }] = await as(OWNER, `insert into public.services (name, category, actual_cost_paise, price_paise)
                                       values ('PVC test', 'Counter', 2000, 5000) returning id`);
  // staff charged 60 instead of the usual 50; the cost stays 20
  await addEntry(STAFF, A, 'sale', 60, { service: pvc });
  const sale = await lastEntry();
  assert.deepEqual([Number(sale.cost_paise), ...money(sale)], [2000, 60, 0, 40]);
  await denied(as(STAFF, `insert into public.entries (branch_id, kind, service_id, amount_paise, usual_cost_paise)
                          values ($1, 'sale', $2, 6000, 0)`, [A, pvc]));
  // a later cost change leaves the earlier sale alone
  await as(OWNER, `update public.services set actual_cost_paise = 3000 where id = $1`, [pvc]);
  assert.equal(Number((await db.query('select income_paise from public.entries where id = $1', [sale.id])).rows[0].income_paise), 4000);

  await addEntry(STAFF, A, 'expense', 40, { note: 'tea' });
  const tea = await lastEntry();
  const pick = (user) => as(user, `insert into public.owner_expenses (branch_id, amount_paise, purpose, entry_id)
                                  values ($1, 4000, 'tea', $2)`, [A, tea.id]);
  await denied(pick(STAFF));
  await pick(OWNER);
  await assert.rejects(pick(OWNER), /duplicate key|unique/);
});

// ---- Staff performance ----
test('staff performance: owner and own-branch manager only; counts and cash mismatches', async () => {
  const get = async (user, target) => (await as(user, 'select public.staff_performance($1) p', [target]))[0].p;
  const before = await get(OWNER, COLLEAGUE);
  const open = await newTicket(COLLEAGUE);
  const done = await newTicket(COLLEAGUE, { paid: 500 });
  await status(COLLEAGUE, done, 'delivered');
  const gone = await newTicket(COLLEAGUE);
  await status(COLLEAGUE, gone, 'cancelled', 'x');
  await db.query('update public.tickets set due_date = public.today() - 1 where id = $1', [open]);
  const now = await get(MANAGER, COLLEAGUE);
  assert.deepEqual(['handled', 'pending', 'overdue'].map((k) => now[k] - before[k]), [2, 1, 1]);

  const expected = Number((await summary(STAFF, A)).expected_paise);
  const close = (user, counted, note) =>
    as(user, 'select public.close_day($1, public.today(), $2, $3)', [A, counted, note]);
  await close(COLLEAGUE, expected - 200, 'short');
  const mine = (await get(OWNER, COLLEAGUE)).mismatches;
  assert.deepEqual([mine.length, mine[0].difference, mine[0].branch], [1, -200, 'A']);
  await close(MANAGER, expected, null); // counted again by someone else, and it matches
  assert.equal((await get(OWNER, COLLEAGUE)).mismatches.length, 0);

  for (const [user, target] of [[STAFF, COLLEAGUE], [COLLEAGUE, COLLEAGUE], [MANAGER, OTHER], [MANAGER, MANAGER]]) {
    assert.equal(await get(user, target), null);
  }
  await denied(as(null, 'select public.staff_performance($1)', [STAFF]));
});

test('customer tracking links are gone from the database', async () => {
  const left = await db.query(`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (proname like 'track\_%' or proname in ('share_ticket', 'current_link', 'linked_ticket'))`);
  assert.deepEqual(left.rows, []);
  assert.equal((await db.query(`select to_regclass('public.ticket_links') t`)).rows[0].t, null);
});

// ---- Daily WhatsApp report ----
test('daily report: only the server reads it; each owner keeps their own WhatsApp key', async () => {
  for (const user of [OWNER, MANAGER, STAFF]) {
    await denied(as(user, 'select public.daily_report(public.today())'));
    await denied(as(user, 'select * from public.report_recipients()'));
    await denied(as(user, 'select * from public.daily_reports'));
  }
  // only an owner saves a key, and only their own
  await as(OWNER, `insert into public.owner_alerts (profile_id, phone, api_key) values ($1, '+919000000001', 'k1')`, [OWNER]);
  await denied(as(MANAGER, `insert into public.owner_alerts (profile_id, phone, api_key) values ($1, '+919000000002', 'k2')`, [MANAGER]));
  await denied(as(OWNER, `insert into public.owner_alerts (profile_id, phone, api_key) values ($1, '+919000000003', 'k3')`, [STAFF]));
  assert.equal(await count(MANAGER, 'public.owner_alerts'), 0);
  assert.equal(await count(OWNER, 'public.owner_alerts'), 1);
  await assert.rejects(as(OWNER, `update public.owner_alerts set phone = '12345' where profile_id = $1`, [OWNER]), /check constraint/);

  assert.deepEqual(await server('select phone, api_key from public.report_recipients()'), [{ phone: '+919000000001', api_key: 'k1' }]);
  const report = (await server('select public.daily_report(public.today()) r'))[0].r;
  const a = report.branches.find((b) => b.name === 'A');
  assert.ok(a, 'active branches are listed');
  assert.equal(typeof a.revenue, 'number');
  assert.ok(['closed', 'counted', 'expected', 'new_tickets', 'delivered', 'collected', 'expense'].every((k) => k in a));
  assert.ok(['owner_expenses', 'dues', 'due', 'overdue'].every((k) => k in report));
  await server('delete from public.owner_alerts');
});

// ---- Nightly backup ----
test('backup: every table of the app is in the nightly copy', async () => {
  const { TABLES } = await import('../worker/backup.mjs');
  const all = (await db.query(`select tablename from pg_tables where schemaname = 'public' order by 1`)).rows.map((r) => r.tablename);
  assert.deepEqual([...TABLES].sort(), all);
});

// ---- Same name with different work; deduction changed on one entry ----
test('a service name repeats with different work; a changed deduction stays on that entry only', async () => {
  const add = (name, work, cost, ticket) => as(OWNER,
    `insert into public.services (name, category, actual_cost_paise, expected_days, needs_ticket)
     values ($1, $2, $3, $4, $5) returning id`, [name, work, cost, ticket ? 7 : null, ticket]);
  await add('AADHAR', 'Address change', 7500, true);
  await add('AADHAR', 'Number change', null, true); // no deduction
  await assert.rejects(add('aadhar ', 'address CHANGE', 0, true), /services_name_work_key/);

  const copy = (await add('Xerox A4', 'Counter', 50, false))[0].id;
  const sell = async (quantity, cost) => (await as(STAFF,
    `insert into public.entries (branch_id, kind, service_id, amount_paise, quantity, cost_paise)
     values ($1, 'sale', $2, 4000, $3, $4) returning cost_paise, usual_cost_paise, income_paise`,
    [A, copy, quantity, cost]))[0];
  const numbers = (row) => [row.cost_paise, row.usual_cost_paise, row.income_paise].map(Number);
  assert.deepEqual(numbers(await sell(20, null)), [1000, 1000, 3000]); // usual, times quantity
  assert.deepEqual(numbers(await sell(20, 1500)), [1500, 1000, 2500]); // changed by staff
  assert.deepEqual(numbers(await sell(1, 0)), [0, 50, 4000]); // a typed 0 is kept

  const aadhar = (await db.query(`select id from public.services where name = 'AADHAR' and category = 'Address change'`)).rows[0].id;
  const ticket = (await as(STAFF, `select public.create_ticket($1, '9000011111', 'C', $2, 25000, 0, 'cash', 9000) id`, [A, aadhar]))[0].id;
  const [row] = await as(STAFF, `select * from public.ticket_list('all', null, $1)`, [ticket]);
  assert.deepEqual([row.service_name, Number(row.cost_paise), Number(row.usual_cost_paise)], ['AADHAR – Address change', 9000, 7500]);

  const list = await db.query('select actual_cost_paise c from public.services where id = any($1) order by 1', [[copy, aadhar]]);
  assert.deepEqual(list.rows.map((r) => Number(r.c)), [50, 7500]); // the service list did not change
});
