import { redirect } from 'next/navigation';
import { done, text, type Notice } from '@/lib/form';
import { t } from '@/lib/messages';
import { server } from '@/lib/supabase';
import { Icon } from '@/lib/icons';
import { Flash } from '@/lib/ui';

async function signIn(form: FormData) {
  'use server';
  const db = await server();
  const { error } = await db.auth.signInWithPassword({ email: text(form, 'email'), password: String(form.get('password')) });
  if (error) done('/login', { message: error.code === 'user_banned' ? t.inactive : t.badLogin });
  redirect('/');
}

export default async function Login({ searchParams }: { searchParams: Promise<Notice> }) {
  const { error } = await searchParams;
  // only the app's own messages: a link cannot put other text on the sign-in page
  const shown = error === t.badLogin || error === t.inactive || error === 'inactive' ? error : undefined;
  return (
    <div className="login">
      <div className="login-box">
        <main className="login-form">
          <img className="login-mark" src="/brand/mark.webp" alt={t.appName} width={55} height={34} />
          <h1>{t.welcomeBack}</h1>
          <p className="muted">{t.signInHint}</p>
          <Flash error={shown} />
          <form action={signIn}>
            <label className="line-field">
              {t.email}
              <span><Icon name="mail" /><input name="email" type="email" autoComplete="username" required /></span>
            </label>
            <label className="line-field">
              {t.password}
              <span><Icon name="key" /><input name="password" type="password" autoComplete="current-password" required /></span>
            </label>
            <button>{t.signIn}</button>
          </form>
        </main>
        <div className="login-art"><img src="/brand/logo-full.webp" alt="" width={731} height={800} /></div>
      </div>
    </div>
  );
}
