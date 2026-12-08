import type { NextConfig } from 'next';

const config: NextConfig = {
  // files are uploaded through server actions (largest bucket limit is 8 MB)
  experimental: { serverActions: { bodySizeLimit: '9mb' } },
};

export default config;
