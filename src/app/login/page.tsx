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
    <div className="login">
      <div className="login-box">
        <div className="login-art"><img src="/brand/logo-full.webp" alt={t.appName} width={731} height={800} /></div>
        <main className="login-form">
          <h1>{t.signIn}</h1>
          <p className="muted">{t.signInHint}</p>
          <Flash {...await searchParams} />
          <form action={signIn}>
            <Field label={t.email} name="email" type="email" autoComplete="username" required />
            <Field label={t.password} name="password" type="password" autoComplete="current-password" required />
            <button>{t.signIn}</button>
          </form>
        </main>
      </div>
    </div>
  );
}
