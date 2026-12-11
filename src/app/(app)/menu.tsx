'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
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
      <Link key={href} href={href} aria-current={here ? 'page' : undefined} title={short ? undefined : label}>
        <Icon name={icon} />
        <span>{label}</span>
      </Link>
    );
  });
}

// Computer screens: the side menu can shrink to its icons. The choice is kept in a cookie,
// so the next page is drawn the same way from the start.
export function SideToggle({ slim, labels }: { slim: boolean; labels: { small: string; full: string } }) {
  const [small, setSmall] = useState(slim);
  const flip = () => {
    const next = !small;
    setSmall(next);
    document.querySelector('.shell')?.classList.toggle('slim', next);
    // just made small: do not open it again on hover until the mouse has left the menu
    const side = document.querySelector('.side');
    if (next && side) {
      side.classList.add('no-peek');
      side.addEventListener('mouseleave', () => side.classList.remove('no-peek'), { once: true });
    }
    document.cookie = `side=${next ? 'slim' : 'full'}; path=/; max-age=31536000; samesite=lax`;
  };
  const label = small ? labels.full : labels.small;
  return (
    <button type="button" className="side-toggle" onClick={flip} aria-label={label} title={label} aria-expanded={!small}>
      <Icon name="panel" />
    </button>
  );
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
