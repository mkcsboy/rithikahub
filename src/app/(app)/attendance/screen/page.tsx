import { headers } from 'next/headers';
import QRCode from 'qrcode';
import { t } from '@/lib/messages';
import { requireUser } from '@/lib/session';
import { closeScreenAndLeave } from '../actions';
import { Refresh } from './refresh';

export default async function ShopScreen({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const { branch = '' } = await searchParams;
  const { db } = await requireUser();
  const { data: shop } = await db.from('branches').select('id, name, latitude').eq('id', branch).maybeSingle();
  // the database gives the code to the branch's manager and the owner only
  const { data: code } = shop ? await db.rpc('branch_code', { branch: shop.id }) : { data: null };
  if (!shop || !code) return <p>{t.notAllowed}</p>;

  const request = await headers();
  const url = `${request.get('x-forwarded-proto') ?? 'http'}://${request.get('host')}/attendance/check?b=${shop.id}&c=${code}`;
  const image = await QRCode.toString(url, { type: 'svg', margin: 2 });

  return (
    <>
      <h1>{shop.name}</h1>
      <p>{t.scanToMark}</p>
      {shop.latitude === null && <p className="warn">{t.noLocation}</p>}
      <div className="card qrcode" dangerouslySetInnerHTML={{ __html: image }} />
      <p className="muted">{t.screenOpenNote}</p>
      <form action={closeScreenAndLeave}>
        <input type="hidden" name="branch" value={shop.id} />
        <button className="plain">{t.closeScreen}</button>
      </form>
      <Refresh serverNow={Date.now()} branch={shop.id} />
    </>
  );
}
