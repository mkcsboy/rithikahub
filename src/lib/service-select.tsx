'use client';

import type { ReactNode } from 'react';

export type Choice = { id: string; name: string; work: string; price: number | null; cost: number | null };

const amount = (paise: number | null | undefined, quantity: number) =>
  (paise == null ? '' : ((paise * quantity) / 100).toFixed(2));
const label = (c: Choice) => (c.work.trim().toLowerCase() === 'counter' ? c.name : `${c.name} – ${c.work}`);

// The service, the customer price and the deduction together. Choosing a service (or a quantity) fills
// both amounts with the usual ones; staff may change them for this entry only.
export function ServiceFields({ labels, amountName, choices, placeholder, withQuantity }: {
  labels: { service: string; quantity?: string; amount: string; cost: string };
  amountName: string; choices: Choice[]; placeholder?: ReactNode; withQuantity?: boolean;
}) {
  const names = [...new Set(choices.map((c) => c.name))];
  const first = placeholder ? undefined : choices.find((c) => c.name === names[0]);

  function fill(form: HTMLFormElement) {
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | null;
    const chosen = choices.find((c) => c.id === field('service')?.value);
    if (!chosen) return;
    const quantity = Number(field('quantity')?.value || 1);
    field(amountName)!.value = amount(chosen.price, quantity);
    field('cost')!.value = amount(chosen.cost ?? 0, quantity);
  }

  return (
    <>
      <label>
        {labels.service}
        <select name="service" required defaultValue={placeholder ? '' : first?.id} onChange={(e) => fill(e.target.form!)}>
          {placeholder}
          {names.map((name) => (
            <optgroup key={name} label={name}>
              {choices.filter((c) => c.name === name).map((c) => <option key={c.id} value={c.id}>{label(c)}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {withQuantity && (
        <label>
          {labels.quantity}
          <input name="quantity" type="number" inputMode="numeric" min="1" step="1" defaultValue="1" required
            onChange={(e) => fill(e.target.form!)} />
        </label>
      )}
      <label>
        {labels.amount}
        <input name={amountName} type="number" inputMode="decimal" min={withQuantity ? '0.01' : '0'} step="0.01" required
          defaultValue={amount(first?.price, 1)} />
      </label>
      <label>
        {labels.cost}
        <input name="cost" type="number" inputMode="decimal" min="0" step="0.01"
          defaultValue={first ? amount(first.cost ?? 0, 1) : ''} />
      </label>
    </>
  );
}
