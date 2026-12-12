import Link from '@/lib/link';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { Icon } from '@/lib/icons';
import { NoWheel } from '@/lib/keep-typed';
import { t } from '@/lib/messages';
import { photoLinks } from '@/lib/photos';
import { requireUser } from '@/lib/session';
import { Avatar } from '@/lib/ui';
import { MenuLinks, MoreSheet, SideToggle, type Item } from './menu';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { db, me } = await requireUser();
  const slim = (await cookies()).get('side')?.value === 'slim'; // side menu shows icons only
  // photo and job title for the corner of the top bar
  const { data: job } = await db.from('staff_details').select('designation, photo_path').eq('profile_id', me.id).maybeSingle();
  const photo = job?.photo_path ? (await photoLinks(db, [job.photo_path])).get(job.photo_path) : null;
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
  const inBar = ['/', '/tickets', '/book']; // on the phone bar already, so not repeated in More
  const signOut = (
    <form action="/signout" method="post">
      <button title={t.signOut}><Icon name="out" /><span>{t.signOut}</span></button>
    </form>
  );

  return (
    <div className={slim ? 'shell slim' : 'shell'}>
      <aside className="side">
        <div className="side-box">
          <div className="side-head">
            <Link className="brand" href="/" aria-label={t.appName}><img src="/brand/mark.webp" alt="" width={55} height={34} /><span>{t.appName}</span></Link>
            <SideToggle slim={slim} labels={{ small: t.smallMenu, full: t.fullMenu }} />
          </div>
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
          <Link className="cta" href="/tickets/new"><Icon name="plus" />{t.newTicket}</Link>
          <Link className="me" href={`/staff/${me.id}`} aria-label={t.myProfile}>
            <Avatar name={me.full_name} src={photo} />
            <span><b>{me.full_name}</b><small>{job?.designation || t.roles[me.role]}</small></span>
          </Link>
        </header>
        <main><NoWheel />{children}</main>
      </div>

      <nav className="dock" aria-label={t.more}>
        <MenuLinks short items={[places[0], { href: '/tickets', label: t.tickets, icon: 'ticket' }]} />
        <Link className="plus" href="/tickets/new" aria-label={t.newTicket}><Icon name="plus" /></Link>
        <MenuLinks short items={[{ href: '/book', label: t.dayBook, icon: 'book' }]} />
        <MoreSheet label={t.more}>
          <Link className="sheet-me" href={`/staff/${me.id}`}>
            <Avatar name={me.full_name} src={photo} />
            <span><b>{me.full_name}</b><small>{job?.designation || t.roles[me.role]}</small></span>
          </Link>
          <div className="sheet-grid"><MenuLinks items={[...places.filter((p) => !inBar.includes(p.href)), ...mine.slice(1)]} /></div>
          {signOut}
        </MoreSheet>
      </nav>
    </div>
  );
}
