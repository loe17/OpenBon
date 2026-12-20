import { defineConfig } from 'vitest/config';
import path from 'path';

const testDbPath = path.resolve(__dirname, 'prisma', 'test.db').replace(/\\/g, '/');

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    // Isolierte SQLite-Testdatenbank (berührt niemals prisma/dev.db)
    env: {
      DATABASE_URL: `file:${testDbPath}`,
      NODE_ENV: 'test',
      SESSION_SECRET: 'openbon-test-session-secret-0123456789abcdef0123456789abcdef',
    },
    globalSetup: './src/__tests__/setup/global-setup.ts',
    fileParallelism: false,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    include: ['src/**/*.test.ts', 'src/**/*.spec.ts', 'tests/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
