import prisma from './db';
import { pruneRateLimitStore } from './rate-limiter';

const RETENTION = {
  chatMessageDays: 7,
  diagnosticRunDays: 30,
  idempotencyKeyHours: 24 * 14,
} as const;

let timer: NodeJS.Timeout | null = null;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

/**
 * Raeumt rein technische/temporaere Tabellen auf (ChatMessages, DiagnosticRuns,
 * abgelaufene IdempotencyKeys, abgelaufene RevokedSessions und abgelaufene AuthAttempts).
 * Revisions- & Buchungsdaten (ActionLog, Payment, Order, RegisterPeriod) werden NIEMALS automatisch geloescht.
 */
export async function runDataRetentionCleanup(): Promise<Record<string, number>> {
  const deleted: Record<string, number> = {};

  try {
    const cm = await prisma.chatMessage.deleteMany({
      where: { createdAt: { lt: daysAgo(RETENTION.chatMessageDays) } },
    });
    deleted.chatMessage = cm.count;
  } catch (e) {
    console.warn('[CLEANUP] ChatMessage:', e instanceof Error ? e.message : e);
  }

  try {
    const dr = await prisma.diagnosticRun.deleteMany({
      where: { createdAt: { lt: daysAgo(RETENTION.diagnosticRunDays) } },
    });
    deleted.diagnosticRun = dr.count;
  } catch (e) {
    console.warn('[CLEANUP] DiagnosticRun:', e instanceof Error ? e.message : e);
  }

  try {
    const ik = await prisma.idempotencyKey.deleteMany({
      where: {
        createdAt: { lt: new Date(Date.now() - RETENTION.idempotencyKeyHours * 60 * 60 * 1000) },
      },
    });
    deleted.idempotencyKey = ik.count;
  } catch (e) {
    console.warn('[CLEANUP] IdempotencyKey:', e instanceof Error ? e.message : e);
  }

  try {
    const rs = await prisma.revokedSession.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    deleted.revokedSession = rs.count;
  } catch (e) {
    console.warn('[CLEANUP] RevokedSession:', e instanceof Error ? e.message : e);
  }

  try {
    const aa = await prisma.authAttempt.deleteMany({
      where: {
        updatedAt: { lt: daysAgo(2) },
        OR: [{ lockUntil: null }, { lockUntil: { lt: new Date() } }],
      },
    });
    deleted.authAttempt = aa.count;
  } catch (e) {
    console.warn('[CLEANUP] AuthAttempt:', e instanceof Error ? e.message : e);
  }

  deleted.memoryRateLimits = pruneRateLimitStore();

  return deleted;
}

export function startCleanupScheduler(): void {
  if (timer) return;
  console.log('[CLEANUP] Daten-Retention-Scheduler aktiv (täglich 03:00 Uhr + Startlauf).');

  setTimeout(() => {
    runDataRetentionCleanup()
      .then((d) => {
        const total = Object.values(d).reduce((s, n) => s + n, 0);
        if (total > 0) console.log(`[CLEANUP] ${total} abgelaufene technische Datensätze entfernt.`);
      })
      .catch(() => {});
  }, 20000);

  let lastRunDay = new Date().getDate();
  timer = setInterval(() => {
    const today = new Date().getDate();
    if (today !== lastRunDay && new Date().getHours() >= 3) {
      lastRunDay = today;
      runDataRetentionCleanup().catch(() => {});
    }
  }, 60 * 60 * 1000);
  timer.unref?.();
}
