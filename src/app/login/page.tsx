import { redirect } from 'next/navigation';
import { done, text, type Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { server } from '@/lib/supabase';
import { Field, Flash } from '@/lib/ui';

async function signIn(form: FormData) {
  'use server';
  const db = await server();
  const { error } = await db.auth.signInWithPassword({ email: text(form, 'email'), password: String(form.get('password')) });
  if (error) done('/login', { message: error.code === 'user_banned' ? t.inactive : t.badLogin });
  redirect('/');
}

export default async function Login({ searchParams }: { searchParams: Promise<Notice> }) {
  return (
    <main>
      <h1>{t.appName}</h1>
      <Flash {...await searchParams} />
      <form action={signIn} className="card">
        <Field label={t.email} name="email" type="email" autoComplete="username" required />
        <Field label={t.password} name="password" type="password" autoComplete="current-password" required />
        <button>{t.signIn}</button>
      </form>
    </main>
  );
}
