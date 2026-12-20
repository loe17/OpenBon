import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

export default async function setup() {
  const prismaDir = path.resolve(process.cwd(), 'prisma');
  const testDbFile = path.join(prismaDir, 'test.db');

  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const f = `${testDbFile}${suffix}`;
    if (fs.existsSync(f)) {
      try {
        fs.unlinkSync(f);
      } catch {
        // ignore if locked briefly
      }
    }
  }

  const dbUrl = `file:${testDbFile.replace(/\\/g, '/')}`;
  execSync('npx prisma db push --force-reset --skip-generate --accept-data-loss', {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: 'pipe',
  });
}
