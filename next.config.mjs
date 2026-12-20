import path from 'path';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  swcMinify: true,
  eslint: {
    ignoreDuringBuilds: false,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  webpack: (config) => {
    // Verhindert ENOSPC (Disk Full durch Webpack PackFileCache) auf RPi und kleinen Servern
    config.cache = false;
    config.resolve.alias = {
      ...config.resolve.alias,
      '@': path.resolve(process.cwd(), 'src'),
    };
    return config;
  },
  experimental: {
    // WICHTIG (Next.js 14): Ohne diesen Schalter wird `src/instrumentation.ts`
    // nicht ausgefuehrt (Session-Secret, Diagnose, Aufraeum- und Backup-Zyklus).
    instrumentationHook: true,
    serverComponentsExternalPackages: ['@prisma/client', 'prisma', 'iconv-lite', 'pdf-parse'],
  },
};

export default nextConfig;
