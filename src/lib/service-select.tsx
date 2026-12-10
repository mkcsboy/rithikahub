'use client';

import type { ReactNode } from 'react';

export type Choice = { id: string; label: string; price: number | null };

// Choosing a service puts its usual customer price in the amount box; staff may still change it.
export function ServiceSelect({ label, target, choices, placeholder }: {
  label: string; target: string; choices: Choice[]; placeholder?: ReactNode;
}) {
  return (
    <label>
      {label}
      <select name="service" required defaultValue={placeholder ? '' : undefined} onChange={(e) => {
        const price = choices.find((c) => c.id === e.target.value)?.price;
        const box = e.target.form?.elements.namedItem(target);
        if (price != null && box instanceof HTMLInputElement) box.value = (price / 100).toFixed(2);
      }}>
        {placeholder}
        {choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
    </label>
  );
}
