import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { t } from '@/lib/messages';
import './globals.css';

// the icon is a plain file in public/, which costs no Worker request
export const metadata: Metadata = { title: t.appName, icons: { icon: '/brand/icon.png' } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
