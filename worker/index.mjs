// What Cloudflare runs: the Next.js app, plus the nightly job (time set in wrangler.jsonc).
import { createClient } from '@supabase/supabase-js';
import app from '../.open-next/worker.js'; // made by the Cloudflare build
import { production } from '../.open-next/cloudflare/next-env.mjs'; // settings known at build time
import { backup } from './backup.mjs';
import { purgeCopies } from './purge.mjs';
import { sendDailyReport } from './report.mjs';

export default {
  fetch: app.fetch,
  async scheduled(event, env) {
    // The address comes from the build; the secret key is set in Cloudflare.
    const url = env.NEXT_PUBLIC_SUPABASE_URL ?? production.NEXT_PUBLIC_SUPABASE_URL;
    const db = createClient(url, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
    // 2:00 am India: back up all data, then delete old document copies. Evening: the owners' WhatsApp report.
    if (event.cron !== '30 20 * * *') return console.log(`Daily report: ${await sendDailyReport(db)}`);
    // one failing must not stop the other
    const [saved, purged] = await Promise.allSettled([backup(db, env.DOCUMENTS), purgeCopies(db, env.DOCUMENTS)]);
    console.log(`Backup: ${saved.value ?? saved.reason}`);
    console.log(`Document copies deleted: ${purged.value ?? purged.reason}`);
    if (saved.status === 'rejected' || purged.status === 'rejected') throw new Error('nightly job failed');
  },
};
