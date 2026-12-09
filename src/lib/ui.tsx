import type { InputHTMLAttributes, ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import { t } from './messages';
import type { Notice } from './form';

export function Flash({ ok, error }: Notice) {
  if (error) return <p className="flash error" role="alert">{error === 'inactive' ? t.inactive : error}</p>;
  return ok ? <p className="flash" role="status">{t.saved}</p> : null;
}

export function Field({ label, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label>
      {label}
      <input {...props} />
    </label>
  );
}

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

// A round photo, or the person's initials when there is none.
export function Avatar({ name, src, large }: { name: string; src?: string | null; large?: boolean }) {
  const cls = large ? 'avatar large' : 'avatar';
  return src ? <img className={cls} src={src} alt="" /> : <span className={cls} aria-hidden="true">{initials(name)}</span>;
}

// What an empty list says: what it is, and what to do next.
export function Empty({ icon, title, hint, children }: { icon: IconName; title: string; hint: string; children?: ReactNode }) {
  return (
    <div className="card empty">
      <span className="empty-icon"><Icon name={icon} /></span>
      <strong>{title}</strong>
      <span className="muted">{hint}</span>
      {children}
    </div>
  );
}
