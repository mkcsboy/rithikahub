'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { closeScreen } from '../actions';

const WINDOW = 60000; // the database changes the code every 60 seconds
// closing waits a moment, so a screen that is only being re-drawn is not closed
let closing: ReturnType<typeof setTimeout> | undefined;

// Keeps the shop screen's code current, asking the server only just after the code has changed,
// and not at all while nobody can see the screen or there is no internet.
export function Refresh({ serverNow, branch }: { serverNow: number; branch: string }) {
  const router = useRouter();
  useEffect(() => {
    clearTimeout(closing);
    const skew = serverNow - Date.now(); // the shop computer's clock may be wrong
    let timer: ReturnType<typeof setTimeout>;
    const minute = () => Math.floor((Date.now() + skew) / WINDOW);
    let shown = Math.floor(serverNow / WINDOW);
    // only when the code on screen is old, however often the screen is hidden and shown again
    const update = () => {
      if (document.hidden || !navigator.onLine || minute() === shown) return;
      shown = minute();
      router.refresh();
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
      closing = setTimeout(() => void closeScreen(branch), 500); // leaving the screen stops its code
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the first server time is enough
  }, [router]);
  return null;
}
