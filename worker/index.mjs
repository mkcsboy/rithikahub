// What Cloudflare runs: the Next.js app, plus the nightly job (time set in wrangler.jsonc).
import { createClient } from '@supabase/supabase-js';
import app from '../.open-next/worker.js'; // made by the Cloudflare build
import { production } from '../.open-next/cloudflare/next-env.mjs'; // settings known at build time
import { purgeCopies } from './purge.mjs';

export default {
  fetch: app.fetch,
  async scheduled(_event, env) {
    // The address comes from the build; the secret key is set in Cloudflare.
    const url = env.NEXT_PUBLIC_SUPABASE_URL ?? production.NEXT_PUBLIC_SUPABASE_URL;
    const db = createClient(url, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
    console.log(`Document copies deleted: ${await purgeCopies(db, env.DOCUMENTS)}`);
  },
};
