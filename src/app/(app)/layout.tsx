import Link from '@/lib/link';
import type { ReactNode } from 'react';
import { Icon } from '@/lib/icons';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { ThemeButton } from '@/lib/theme';
import { initials } from '@/lib/ui';
import { MenuLinks, type Item } from './menu';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { me } = await requireUser();
  const places: Item[] = [
    { href: '/', label: t.home, icon: 'home' },
    ...(me.role === 'owner' ? [{ href: '/dashboard', label: t.dashboard, icon: 'grid' } as Item] : []),
    { href: '/tickets', label: t.tickets, icon: 'ticket' },
    { href: '/book', label: t.dayBook, icon: 'book' },
    { href: '/closing', label: t.closing, icon: 'lock' },
    { href: '/attendance', label: t.attendance, icon: 'clock' },
    { href: '/staff', label: t.staff, icon: 'users' },
    { href: '/services', label: t.services, icon: 'tag' },
    { href: '/branches', label: t.branches, icon: 'shop' },
  ];
  const mine: Item[] = [
    { href: `/staff/${me.id}`, label: t.myProfile, icon: 'user' },
    { href: '/password', label: t.changePassword, icon: 'key' },
  ];
  const signOut = (
    <form action="/signout" method="post">
      <button><Icon name="out" />{t.signOut}</button>
    </form>
  );

  return (
    <div className="shell">
      <aside className="side">
        <div className="side-box">
          <Link className="brand" href="/"><img src="/brand/mark.webp" alt="" width={55} height={34} />{t.appName}</Link>
          <nav className="nav"><MenuLinks items={places} /></nav>
          <nav className="nav nav-sep"><MenuLinks items={mine} />{signOut}</nav>
        </div>
      </aside>

      <div className="content">
        <header className="topbar">
          <img className="phone-brand" src="/brand/mark.webp" alt={t.appName} width={55} height={34} />
          <form className="search" action="/tickets" method="get" role="search">
            <Icon name="search" />
            <input name="search" placeholder={t.searchTickets} aria-label={t.searchTickets} />
          </form>
          <ThemeButton />
          <Link className="cta" href="/tickets/new"><Icon name="plus" />{t.newTicket}</Link>
          <Link className="me" href={`/staff/${me.id}`} aria-label={t.myProfile}>{initials(me.full_name)}</Link>
        </header>
        <main>{children}</main>
      </div>

      <nav className="dock" aria-label={t.more}>
        <MenuLinks iconsOnly items={[places[0], { href: '/tickets', label: t.tickets, icon: 'ticket' }]} />
        <Link className="plus" href="/tickets/new" aria-label={t.newTicket}><Icon name="plus" /></Link>
        <MenuLinks iconsOnly items={[{ href: '/book', label: t.dayBook, icon: 'book' }]} />
        <details>
          <summary aria-label={t.more}><Icon name="more" /></summary>
          <div className="more nav"><MenuLinks items={[...places, ...mine]} />{signOut}</div>
        </details>
      </nav>
    </div>
  );
}
