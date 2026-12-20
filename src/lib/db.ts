import { PrismaClient } from '@prisma/client';
import path from 'path';

if (typeof process !== 'undefined' && !process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'file:./dev.db';
}

/**
 * Einheitlicher Datenbank-Dateipfad fuer alle Komponenten (Backup, Litestream,
 * Doku): aus DATABASE_URL abgeleitet. Prisma loest relative SQLite-Pfade immer
 * relativ zum Ordner `prisma/` (Schema-Verzeichnis) auf -> `file:./dev.db`
 * zeigt exakt auf `<cwd>/prisma/dev.db`.
 */
export function resolveDbFile(): string {
  const raw = process.env.DATABASE_URL || 'file:./dev.db';
  const m = raw.match(/^file:(.+?)(\?.*)?$/);
  const target = (m?.[1] || './dev.db').trim();
  return path.isAbsolute(target) ? target : path.resolve(process.cwd(), 'prisma', target);
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  __openbonPragmaPromise?: Promise<void>;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

globalForPrisma.prisma = prisma;

/**
 * Setzt die SQLite-Pragmas einmalig und abwartbar (verhindert Race Conditions
 * bei fruehen Queries direkt nach dem Prozessstart).
 */
export function ensureSqlitePragmas(): Promise<void> {
  if (!globalForPrisma.__openbonPragmaPromise) {
    globalForPrisma.__openbonPragmaPromise = (async () => {
      try {
        await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
        await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 8000;');
        await prisma.$queryRawUnsafe('PRAGMA synchronous = FULL;');
        await prisma.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
      } catch (err) {
        console.error(
          '[DB] SQLite-Pragmas konnten nicht gesetzt werden:',
          err instanceof Error ? err.message : err
        );
      }
    })();
  }
  return globalForPrisma.__openbonPragmaPromise;
}

if (typeof process !== 'undefined') {
  void ensureSqlitePragmas();
}

export default prisma;
