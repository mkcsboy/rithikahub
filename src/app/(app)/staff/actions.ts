'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { done, optional, paise, text } from '@/lib/form';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { admin } from '@/lib/supabase';

const jobArgs = (form: FormData) => ({
  new_full_name: text(form, 'full_name'),
  new_phone: optional(form, 'phone'),
  new_role: text(form, 'role'),
  new_designation: optional(form, 'designation'),
  new_joining_date: optional(form, 'joining_date'),
  new_shift_start: optional(form, 'shift_start'),
  new_shift_end: optional(form, 'shift_end'),
  new_branch_ids: form.getAll('branch').map(String),
});

// owner only, like the rest of the job details
const weeklyOff = (target: string, form: FormData) => ({
  target, weekday: optional(form, 'weekly_off') === null ? null : Number(text(form, 'weekly_off')),
});

export async function createStaff(form: FormData) {
  const { db, me } = await requireUser();
  if (me.role !== 'owner') done('/staff', { message: t.notAllowed });
  const email = text(form, 'email');
  const password = String(form.get('password'));
  if (password.length < 10 || /^\d+$/.test(password)) done('/staff/new', { message: t.weakPassword });
  const logins = admin().auth.admin;
  const { data, error } = await logins.createUser({ email, password, email_confirm: true });
  if (error) done('/staff/new', error);
  const target = data.user.id;
  const saved = await db.rpc('save_staff', { target, new_email: email, ...jobArgs(form) });
  if (saved.error) {
    await logins.deleteUser(target); // no profile was written, so remove the unused login
    done('/staff/new', saved.error);
  }
  const off = await db.rpc('set_weekly_off', weeklyOff(target, form));
  if (off.error) done(`/staff/${target}`, off.error);
  redirect(`/staff/${target}?ok=1`);
}

export async function saveJob(form: FormData) {
  const { db } = await requireUser();
  const target = text(form, 'id');
  const { error } = await db.rpc('save_staff', { target, new_email: text(form, 'current_email'), ...jobArgs(form) });
  if (error) done(`/staff/${target}`, error);
  const off = await db.rpc('set_weekly_off', weeklyOff(target, form));
  done(`/staff/${target}`, off.error);
}

export async function saveBasic(form: FormData) {
  const { db, me } = await requireUser();
  const target = text(form, 'id');
  const page = `/staff/${target}`;
  const { error } = await db.rpc('update_basic_details', {
    target,
    new_full_name: text(form, 'full_name'),
    new_phone: optional(form, 'phone'),
    new_emergency_name: optional(form, 'emergency_name'),
    new_emergency_phone: optional(form, 'emergency_phone'),
  });
  if (error) done(page, error);

  const email = text(form, 'email').toLowerCase();
  if (email && email !== text(form, 'current_email').toLowerCase()) {
    // Only the owner, or a manager editing their staff, may change a login email.
    const { data: allowed } = await db.rpc('can_manage_staff', { target });
    if (!allowed || (me.role !== 'owner' && (me.role !== 'branch_manager' || target === me.id))) {
      done(page, { message: t.notAllowed });
    }
    const changed = await admin().auth.admin.updateUserById(target, { email, email_confirm: true });
    done(page, changed.error);
  }
  done(page);
}

export async function uploadPhoto(form: FormData) {
  const { db } = await requireUser();
  const target = text(form, 'id');
  const page = `/staff/${target}`;
  const file = form.get('photo') as File;
  const path = `${target}/${Date.now()}.${file.type.split('/')[1]}`;
  const upload = await db.storage.from('staff-photos').upload(path, file, { contentType: file.type });
  if (upload.error) done(page, upload.error);
  const { error } = await db.rpc('set_staff_photo', { target, new_path: path });
  revalidatePath('/', 'layout'); // the top bar shows the new photo too
  done(page, error);
}

export async function setActive(form: FormData) {
  const { db } = await requireUser();
  const target = text(form, 'id');
  const active = text(form, 'active') === 'true';
  // The database refuses anyone but the owner, so the login is only touched after it agrees.
  const { error } = await db.rpc('set_staff_active', { target, active });
  if (error) done(`/staff/${target}`, error);
  const ban = await admin().auth.admin.updateUserById(target, { ban_duration: active ? 'none' : '876000h' });
  done(`/staff/${target}`, ban.error);
}

export async function addSalary(form: FormData) {
  const { db } = await requireUser();
  const target = text(form, 'id');
  const { error } = await db.from('staff_salary').insert({
    profile_id: target,
    salary_amount_paise: paise(text(form, 'amount')),
    effective_from: text(form, 'effective_from'),
    notes: optional(form, 'notes'),
  });
  done(`/staff/${target}`, error);
}

export async function resetPhone(form: FormData) {
  const { db } = await requireUser();
  const target = text(form, 'id');
  const { error } = await db.rpc('reset_phone', { target });
  done(`/staff/${target}`, error);
}

// The owner gives a staff member or manager a new password when they forget theirs.
// Not for owners: each owner changes their own on the Change password page.
export async function setPassword(form: FormData) {
  const { db, me } = await requireUser();
  const target = text(form, 'id');
  const page = `/staff/${target}`;
  if (me.role !== 'owner') done(page, { message: t.notAllowed });
  const { data: person } = await db.from('profiles').select('role').eq('id', target).maybeSingle();
  if (!person || person.role === 'owner') done(page, { message: t.notAllowed });
  const password = String(form.get('password'));
  if (password.length < 10 || /^\d+$/.test(password)) done(page, { message: t.weakPassword });
  const { error } = await admin().auth.admin.updateUserById(target, { password });
  done(page, error);
}
