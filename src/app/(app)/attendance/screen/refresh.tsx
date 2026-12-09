'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

const WINDOW = 60000; // the database changes the code every 60 seconds

// Keeps the shop screen's code current, asking the server only just after the code has changed,
// and not at all while nobody can see the screen or there is no internet.
export function Refresh({ serverNow }: { serverNow: number }) {
  const router = useRouter();
  useEffect(() => {
    const skew = serverNow - Date.now(); // the shop computer's clock may be wrong
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      if (!document.hidden && navigator.onLine) router.refresh();
    };
    const wait = () => {
      timer = setTimeout(() => {
        update();
        wait();
      }, WINDOW - ((Date.now() + skew) % WINDOW) + 1000);
    };
    wait();
    // coming back after being hidden or offline, the code shown is old
    document.addEventListener('visibilitychange', update);
    window.addEventListener('online', update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('online', update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the first server time is enough
  }, [router]);
  return null;
}
