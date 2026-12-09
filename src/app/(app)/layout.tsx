import Link from '@/lib/link';
import type { ReactNode } from 'react';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { me } = await requireUser();
  return (
    <>
      <nav>
        <Link href="/">{t.home}</Link>
        {me.role === 'owner' && <Link href="/dashboard">{t.dashboard}</Link>}
        <Link href="/tickets">{t.tickets}</Link>
        <Link href="/book">{t.dayBook}</Link>
        <Link href="/closing">{t.closing}</Link>
        <Link href="/attendance">{t.attendance}</Link>
        <Link href="/branches">{t.branches}</Link>
        <Link href="/staff">{t.staff}</Link>
        <Link href="/services">{t.services}</Link>
        <Link href={`/staff/${me.id}`}>{t.myProfile}</Link>
        <Link href="/password">{t.changePassword}</Link>
        <form action="/signout" method="post">
          <button className="plain">{t.signOut}</button>
        </form>
      </nav>
      <main>{children}</main>
    </>
  );
}
