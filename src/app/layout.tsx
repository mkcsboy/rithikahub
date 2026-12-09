import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { t } from '@/lib/messages';
import './globals.css';

// the icon is a plain file in public/, which costs no Worker request
export const metadata: Metadata = { title: t.appName, icons: { icon: '/brand/icon.png' } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // light or dark, as chosen with the moon button on this device
  const dark = (await cookies()).get('theme')?.value === 'dark';
  return (
    <html lang="en" className={dark ? 'dark' : undefined}>
      <body>{children}</body>
    </html>
  );
}
