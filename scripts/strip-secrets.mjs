// The Cloudflare build copies every setting from the .env files into the app, secrets included.
// This keeps only the public ones (NEXT_PUBLIC_). Secrets are set in Cloudflare instead.
// wrangler.jsonc runs it before every deploy.
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const file = resolve('.open-next/cloudflare/next-env.mjs');
if (!existsSync(file)) throw new Error('Build the app first: npm run preview or npm run deploy.');
const modes = await import(pathToFileURL(file).href);
const publicOnly = (values) =>
  Object.fromEntries(Object.entries(values).filter(([name]) => name.startsWith('NEXT_PUBLIC_')));
writeFileSync(file, Object.entries(modes)
  .map(([mode, values]) => `export const ${mode} = ${JSON.stringify(publicOnly(values))};\n`)
  .join(''));
