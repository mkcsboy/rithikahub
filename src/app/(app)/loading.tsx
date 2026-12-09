import { t } from '@/lib/messages';

// Shown while a page loads: grey bars in the shape of a card.
export default function Loading() {
  return (
    <div className="card" role="status" aria-label={t.loading}>
      <div className="sk" style={{ width: '40%' }} />
      <div className="sk" />
      <div className="sk" style={{ width: '75%' }} />
    </div>
  );
}
