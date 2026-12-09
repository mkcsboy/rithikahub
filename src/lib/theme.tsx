'use client';
import { Icon } from './icons';
import { t } from './messages';

// Light or dark is kept in a cookie on this device, so the server draws the right one at once.
export function ThemeButton() {
  function toggle() {
    const dark = document.documentElement.classList.toggle('dark');
    document.cookie = `theme=${dark ? 'dark' : 'light'}; path=/; max-age=31536000; samesite=lax`;
  }
  return (
    <button type="button" className="round plain" onClick={toggle} aria-label={t.lightOrDark} title={t.lightOrDark}>
      <Icon name="moon" />
    </button>
  );
}
