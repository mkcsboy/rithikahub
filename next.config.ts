import type { NextConfig } from 'next';

const config: NextConfig = {
  // staff photos are uploaded through a server action (bucket limit is 2 MB)
  experimental: { serverActions: { bodySizeLimit: '3mb' } },
};

export default config;
