'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

// Keeps the shop screen's code current.
export function Refresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
