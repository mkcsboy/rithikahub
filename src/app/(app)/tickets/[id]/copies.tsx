import { t } from '@/lib/messages';
import type { server } from '@/lib/supabase';
import { FILE_ACCEPT } from '@/lib/tickets';
import { Field } from '@/lib/ui';
import { recordConsent, removeFile, uploadFile } from '../actions';

type Copy = { id: number; document_name: string | null; uploaded_at: string; uploaded_by_name: string | null };
type View = { id: number; file_id: number; viewed_at: string; viewed_by_name: string };

// Photos or PDFs of the customer's documents.
export async function Copies({ db, ticket, consented, documents, canSeeViews }: {
  db: Awaited<ReturnType<typeof server>>; ticket: string; consented: boolean;
  documents: { id: number; name: string }[]; canSeeViews: boolean;
}) {
  const [{ data: files }, { data: views }] = await Promise.all([
    db.rpc('file_list', { ticket }),
    canSeeViews ? db.rpc('file_view_log', { ticket }) : Promise.resolve({ data: [] }),
  ]);
  const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
  const hidden = <input type="hidden" name="ticket" value={ticket} />;

  return (
    <>
      <h2>{t.copies}</h2>
      {!consented && (
        <form action={recordConsent} className="card">
          {hidden}
          <label className="check">
            <input type="checkbox" name="agreed" required /> {t.consentText}
          </label>
          <button>{t.recordConsent}</button>
        </form>
      )}
      {consented && (
        <form action={uploadFile} className="card" key={`upload-${files?.length ?? 0}`}>
          {hidden}
          <label>
            {t.whichDocument}
            <select name="document">
              {documents.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="">{t.otherDocument}</option>
            </select>
          </label>
          <Field label={t.copyFile} name="file" type="file" accept={FILE_ACCEPT} required />
          <button>{t.upload}</button>
        </form>
      )}
      {(files as Copy[] | null)?.map((f) => (
        <div className="card" key={f.id}>
          <a href={`/tickets/file/${f.id}`} target="_blank" rel="noreferrer">
            {f.document_name ?? t.otherDocument}
          </a>
          <div className="muted">{when.format(new Date(f.uploaded_at))} · {f.uploaded_by_name ?? t.theCustomer}</div>
          {canSeeViews && (
            <ul className="muted">
              {(views as View[] | null)?.filter((v) => v.file_id === f.id).map((v) => (
                <li key={v.id}>{t.openedBy} {v.viewed_by_name}, {when.format(new Date(v.viewed_at))}</li>
              ))}
            </ul>
          )}
          <details>
            <summary>{t.removeCopy}</summary>
            <form action={removeFile}>
              {hidden}
              <input type="hidden" name="id" value={f.id} />
              <Field label={t.reason} name="reason" required />
              <button className="plain">{t.removeCopy}</button>
            </form>
          </details>
        </div>
      ))}
    </>
  );
}
