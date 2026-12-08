'use client';

import { useState } from 'react';
import { t } from './messages';

// A submit button that first asks the phone where it is and sends that with the form.
export function LocationButton({ label }: { label: string }) {
  const [state, setState] = useState<'idle' | 'asking' | 'failed'>('idle');
  return (
    <>
      <input type="hidden" name="lat" />
      <input type="hidden" name="lng" />
      <button
        type="button"
        disabled={state === 'asking'}
        onClick={(event) => {
          const form = event.currentTarget.form!;
          if (!form.reportValidity()) return;
          setState('asking');
          navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
              (form.elements.namedItem('lat') as HTMLInputElement).value = String(coords.latitude);
              (form.elements.namedItem('lng') as HTMLInputElement).value = String(coords.longitude);
              setState('idle');
              form.requestSubmit();
            },
            () => setState('failed'),
            { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
          );
        }}
      >
        {state === 'asking' ? t.findingLocation : label}
      </button>
      {state === 'failed' && <p className="warn" role="alert">{t.locationFailed}</p>}
    </>
  );
}
