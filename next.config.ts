import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';
import type { NextConfig } from 'next';

// lets `npm run dev` use the bindings in wrangler.jsonc, simulated on this computer
initOpenNextCloudflareForDev();

const config: NextConfig = {
  // files are uploaded through server actions (largest file allowed is 8 MB)
  experimental: { serverActions: { bodySizeLimit: '9mb' } },
};

export default config;
