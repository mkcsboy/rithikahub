import type { InputHTMLAttributes } from 'react';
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
