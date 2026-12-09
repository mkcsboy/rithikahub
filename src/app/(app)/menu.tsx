'use client';
import { usePathname } from 'next/navigation';
import Link from '@/lib/link';
import { Icon, type IconName } from '@/lib/icons';

export type Item = { href: string; label: string; icon: IconName };

// Marks the link of the page that is open, so the menu shows where you are.
export function MenuLinks({ items, iconsOnly }: { items: Item[]; iconsOnly?: boolean }) {
  const path = usePathname();
  return items.map(({ href, label, icon }) => {
    const here = href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
    return (
      <Link key={href} href={href} aria-current={here ? 'page' : undefined} aria-label={iconsOnly ? label : undefined}>
        <Icon name={icon} />
        {!iconsOnly && label}
      </Link>
    );
  });
}
