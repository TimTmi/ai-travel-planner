import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { NextConfig } from 'next';

// Next reads .env only from apps/web, but the repo keeps one .env at its root.
// Only NEXT_PUBLIC_ variables are inlined into the browser bundle.
const rootEnv = resolve(__dirname, '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

// The footer shows the deployed commit (PA#5 criterion 1). Vercel sets VERCEL_GIT_COMMIT_SHA at build
// time; apps/web/src reads only the public copy, never the server name.
const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_APP_COMMIT: process.env.VERCEL_GIT_COMMIT_SHA ?? '' },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'commons.wikimedia.org',
      },
    ],
  },
};

export default nextConfig;
