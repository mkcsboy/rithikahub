// Customer document copies live in a private Cloudflare R2 bucket (wrangler.jsonc). It has no
// public address, so the only way in is through this server, after the database has agreed.
// In `npm run dev` the bucket is a folder on this computer (.wrangler/).
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { t } from './messages';
import { FILE_TYPES } from './tickets';

declare global {
  interface CloudflareEnv {
    DOCUMENTS: {
      put(key: string, value: ArrayBuffer): Promise<unknown>;
      get(key: string): Promise<{ body: ReadableStream } | null>;
      delete(key: string): Promise<void>;
    };
  }
}

const MAX_BYTES = 8 * 1024 * 1024;
const bucket = () => getCloudflareContext().env.DOCUMENTS;

// The first bytes of each allowed type. The type the phone reports is not trusted on its own.
const SIGNATURES: Record<string, (b: Uint8Array) => boolean> = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/webp': (b) => String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP',
  'application/pdf': (b) => String.fromCharCode(...b.slice(0, 5)) === '%PDF-',
};

export async function copyProblem(file: File) {
  if (!FILE_TYPES[file.type]) return { message: t.wrongFileType };
  if (file.size > MAX_BYTES) return { message: t.fileTooBig };
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  return SIGNATURES[file.type](head) ? null : { message: t.wrongFileType };
}

export const copyPath = (ticket: string, file: File) => `${ticket}/${crypto.randomUUID()}_${file.size}.${FILE_TYPES[file.type]}`;

export async function saveCopy(path: string, file: File) {
  await bucket().put(path, await file.arrayBuffer());
}

// for a file that was stored but could not be recorded: nothing would ever delete it
export async function dropCopy(path: string) {
  await bucket().delete(path);
}

export async function readCopy(path: string) {
  const found = await bucket().get(path);
  if (!found) return null;
  const type = Object.keys(FILE_TYPES).find((mime) => path.endsWith(`.${FILE_TYPES[mime]}`))!;
  return new Response(found.body, {
    headers: {
      'Content-Type': type,
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
