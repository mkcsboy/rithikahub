// Test data only: three branches, three logins, five services. Safe to run once on an empty project.
// Run with: npm run seed
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
});
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

const existing = must(await db.from('profiles').select('id').limit(1));
if (existing.length) throw new Error('This project already has people in it. Seeding stopped.');

const branches = must(await db.from('branches').insert([
  { name: 'Kovur', code: 'KVR' },
  { name: 'Mugalivakkam', code: 'MGV' },
  { name: 'Paraniputhur', code: 'PPR' },
]).select('id, code'));
const kovur = branches.find((b) => b.code === 'KVR').id;

const people = [
  { email: 'owner@rithikahub.test', full_name: 'Test Owner', role: 'owner', branch: null, designation: 'Owner' },
  { email: 'manager@rithikahub.test', full_name: 'Test Manager', role: 'branch_manager', branch: kovur, designation: 'Manager' },
  { email: 'staff@rithikahub.test', full_name: 'Test Staff', role: 'staff', branch: kovur, designation: 'Counter staff' },
];
const logins = [];
for (const { email, full_name, role, branch, designation } of people) {
  const password = randomBytes(12).toString('base64url');
  const { user } = must(await db.auth.admin.createUser({ email, password, email_confirm: true }));
  must(await db.from('profiles').insert({ id: user.id, full_name, email, role }));
  must(await db.from('staff_details').insert({ profile_id: user.id, designation }));
  if (branch) must(await db.from('staff_branches').insert({ profile_id: user.id, branch_id: branch }));
  logins.push(`${role}: ${email}  ${password}`);
}

must(await db.from('services').insert(
  [['PAN card', 100], ['Passport application', 1500], ['Voter ID', 50], ['Driving licence', 500], ['Vehicle PUC', 60]]
    .map(([name, cost]) => ({ name, category: 'Government', actual_cost_paise: cost * 100, expected_days: 7 })),
));

must(await db.from('services').insert(
  ['Xerox', 'Print', 'Colour print', 'Lamination', 'Spiral binding', 'Scan', 'PVC card', 'Photo', 'DTP']
    .map((name) => ({ name, category: 'Counter' })),
));

writeFileSync('test-logins.local.txt', `${logins.join('\n')}\n`);
console.log('Done. Test logins are in test-logins.local.txt');
