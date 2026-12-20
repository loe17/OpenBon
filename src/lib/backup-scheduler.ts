import fs from 'fs';
import path from 'path';
import prisma from './db';

const BACKUP_DIR = process.env.BACKUP_DIR
  ? path.resolve(process.env.BACKUP_DIR)
  : path.join(process.cwd(), 'prisma', 'backups');
const CHECK_TICK_MS = 60 * 1000; // Prüft jede Minute gegen EventConfig.autoBackupIntervalMinutes
const DEFAULT_INTERVAL_MINUTES = 5;
const BACKUP_KEEP = Math.max(3, parseInt(process.env.BACKUP_KEEP || '10', 10) || 10);

let timer: NodeJS.Timeout | null = null;
let lastBackupAtMs = 0;

export async function createDatabaseBackup(): Promise<string | null> {
  try {
    if (!fs.existsSync(BACKUP_DIR)) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const timestampBackupPath = path.join(BACKUP_DIR, `dev-backup-${timestamp}.db`);
    const latestBackupPath = path.join(BACKUP_DIR, 'dev-auto-latest.db');

    // Ausschließlich transaktionssicheres SQLite Online-Backup via VACUUM INTO
    // (kein unsicheres copyFileSync ohne WAL-Synchronisierung)
    const escapedPath = timestampBackupPath.replace(/\\/g, '/').replace(/'/g, "''");
    await prisma.$queryRawUnsafe(`VACUUM INTO '${escapedPath}'`);

    if (fs.existsSync(timestampBackupPath)) {
      try {
        fs.copyFileSync(timestampBackupPath, latestBackupPath);
      } catch {}
    } else {
      return null;
    }

    lastBackupAtMs = Date.now();

    // Alte Backups rotieren (Standard 10, per BACKUP_KEEP konfigurierbar)
    // Hinweis: BACKUP_DIR per ENV auf USB/NAS legen (off-device). Siehe docs/AUSFALLSICHERHEIT_LITESTREAM.md
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith('dev-backup-') && f.endsWith('.db'))
      .sort();

    if (files.length > BACKUP_KEEP) {
      const toDelete = files.slice(0, files.length - BACKUP_KEEP);
      for (const file of toDelete) {
        try {
          fs.unlinkSync(path.join(BACKUP_DIR, file));
        } catch {}
      }
    }

    return timestampBackupPath;
  } catch (err) {
    console.error('[BACKUP] Automatisches VACUUM-INTO-Backup fehlgeschlagen:', err);
    return null;
  }
}

async function runScheduledBackupIfDue(): Promise<void> {
  try {
    const config = await prisma.eventConfig
      .findUnique({
        where: { id: 'default' },
        select: { autoBackupEnabled: true, autoBackupIntervalMinutes: true },
      })
      .catch(() => null);

    if (config && config.autoBackupEnabled === false) {
      return;
    }

    const intervalMinutes = Math.max(
      1,
      Math.min(1440, Number(config?.autoBackupIntervalMinutes || DEFAULT_INTERVAL_MINUTES))
    );
    const intervalMs = intervalMinutes * 60 * 1000;

    if (Date.now() - lastBackupAtMs >= intervalMs) {
      await createDatabaseBackup();
    }
  } catch (err) {
    console.error('[BACKUP] Fehler im Backup-Scheduler:', err);
  }
}

export function startAutoBackupScheduler(): void {
  if (timer) return;
  console.log('[BACKUP] Automatischer SQLite Backup-Scheduler aktiv (liest EventConfig.autoBackupEnabled & Intervall).');

  // Erstes Backup nach 15 Sekunden, sofern aktiviert
  const initialTimer = setTimeout(() => {
    void runScheduledBackupIfDue();
  }, 15000);
  initialTimer.unref?.();

  timer = setInterval(() => {
    void runScheduledBackupIfDue();
  }, CHECK_TICK_MS);
  timer.unref?.();
}
