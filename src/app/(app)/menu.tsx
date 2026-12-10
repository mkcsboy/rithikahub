'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';
import Link from '@/lib/link';
import { Icon, type IconName } from '@/lib/icons';

export type Item = { href: string; label: string; icon: IconName };

// Marks the link of the page that is open, so the menu shows where you are.
// short: the phone bar, a small name under each icon
export function MenuLinks({ items, short }: { items: Item[]; short?: boolean }) {
  const path = usePathname();
  return items.map(({ href, label, icon }) => {
    const here = href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
    return (
      <Link key={href} href={href} aria-current={here ? 'page' : undefined}>
        <Icon name={icon} />
        {short ? <span>{label}</span> : label}
      </Link>
    );
  });
}

// The phone "More" sheet. It slides down as soon as a page is picked, and again once that page is open.
export function MoreSheet({ label, children }: { label: string; children: ReactNode }) {
  const sheet = useRef<HTMLDetailsElement>(null);
  const path = usePathname();
  useEffect(() => { if (sheet.current) sheet.current.open = false; }, [path]);
  return (
    <details ref={sheet} className="more-sheet"
      onClick={(e) => { if ((e.target as HTMLElement).closest('a, button') && sheet.current) sheet.current.open = false; }}>
      <summary><Icon name="more" /><span>{label}</span></summary>
      <div className="more">
        <i className="grab" aria-hidden="true" />
        {children}
      </div>
    </details>
  );
}
