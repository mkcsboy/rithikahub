'use client';

import { useEffect, useRef } from 'react';

// Put inside a form: when saving fails, what was typed comes back instead of an empty form.
export function KeepTyped({ id }: { id: string }) {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = mark.current!.closest('form')!;
    const key = `typed:${id}`;
    const restore = () => {
      if (!new URLSearchParams(location.search).has('error')) return;
      const saved: [string, string][] = JSON.parse(sessionStorage.getItem(key) ?? '[]');
      for (const [name, value] of saved) {
        const field = form.elements.namedItem(name);
        if (field && 'value' in field && (field as unknown as HTMLInputElement).type !== 'hidden') field.value = value;
      }
    };
    const save = () => sessionStorage.setItem(key,
      JSON.stringify([...new FormData(form)].filter(([name, value]) => typeof value === 'string' && !name.startsWith('$'))));
    // the form is emptied after each save; put the values back just after that
    const emptied = () => setTimeout(restore);
    restore();
    form.addEventListener('submit', save);
    form.addEventListener('reset', emptied);
    return () => {
      form.removeEventListener('submit', save);
      form.removeEventListener('reset', emptied);
    };
  }, [id]);
  return <span ref={mark} hidden />;
}

// The mouse wheel over an amount box must scroll the page, not change the amount.
export function NoWheel() {
  useEffect(() => {
    const leave = (event: WheelEvent) => {
      const box = event.target;
      if (box instanceof HTMLInputElement && box.type === 'number' && box === document.activeElement) box.blur();
    };
    document.addEventListener('wheel', leave, { passive: true });
    return () => document.removeEventListener('wheel', leave);
  }, []);
  return null;
}
