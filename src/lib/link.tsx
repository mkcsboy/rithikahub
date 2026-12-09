import NextLink from 'next/link';
import type { ComponentProps } from 'react';

// Next.js normally fetches linked pages before anyone clicks. Each fetch counts against
// Cloudflare's free daily requests, so that is switched off here.
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
