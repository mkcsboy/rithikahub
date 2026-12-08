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

test('a deactivated person loses all access and keeps their history', async () => {
  await as(OWNER, `select public.set_staff_active($1, false)`, [STAFF]);
  for (const t of ['profiles', 'branches', 'staff_details', 'staff_branches', 'services']) {
    assert.equal(await count(STAFF, `public.${t}`), 0, t);
  }
  assert.equal((await as(STAFF, 'select * from public.branch_directory()')).length, 0);
  await denied(as(STAFF, `select public.update_basic_details($1,'x',null,null,null)`, [STAFF]));
  assert.equal(await count(OWNER, `public.profiles where id = '${STAFF}'`), 1);
});
