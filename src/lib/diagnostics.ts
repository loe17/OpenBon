import net from 'net';
import fs from 'fs';
import path from 'path';
import prisma from './db';
import { getOrCreateOpenPeriod } from './register-period';

/**
 * Spec 7.2: Integrierte Self-Healing Selbstdiagnose.
 *
 * Läuft beim Serverstart und danach zyklisch alle 60 Sekunden:
 *  - Datenbank-Integrität: prüft Tabellenstrukturen und behebt verwaiste Bestellzeilen
 *  - Drucker-Socket-Wächter: erkennt hängende Druckaufträge und startet den Spooler neu
 *  - Litestream-Replikat-Frische (Cold-Standby / Off-Device Backup)
 */

export type CheckStatus = 'OK' | 'WARNING' | 'ERROR';

export interface DiagnosticCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  /** Anzahl automatisch behobener Probleme */
  repaired: number;
  durationMs: number;
}

export interface DiagnosticsResult {
  status: CheckStatus;
  checks: DiagnosticCheck[];
  repairsCount: number;
  durationMs: number;
  ranAt: string;
}

const REQUIRED_TABLES = [
  'EventConfig',
  'Product',
  'ProductCategory',
  'DiningTable',
  'Order',
  'OrderItem',
  'Payment',
  'PaymentItem',
  'Printer',
  'PrintGroup',
  'RegisterPeriod',
  'CashMovement',
  'TapLine',
  'WaiterSettlement',
];

/** Prüfung 1: Datenbank-Integrität inkl. Reparatur verwaister Datensätze */
async function checkDatabase(): Promise<DiagnosticCheck> {
  const started = Date.now();
  let repaired = 0;
  const notes: string[] = [];

  try {
    const rows = await prisma.$queryRawUnsafe<{ name: string }[]>(
      "SELECT name FROM sqlite_master WHERE type='table'"
    );
    const present = new Set(rows.map((r) => r.name));
    const missing = REQUIRED_TABLES.filter((t) => !present.has(t));

    if (missing.length > 0) {
      return {
        id: 'database',
        label: 'Datenbank-Integrität',
        status: 'ERROR',
        detail: `Fehlende Tabellen: ${missing.join(', ')}. Bitte "npx prisma db push" ausführen.`,
        repaired: 0,
        durationMs: Date.now() - started,
      };
    }

    // Verwaiste Bestellzeilen ohne gültige Bestellung entfernen
    const orphanItems = await prisma.$executeRawUnsafe(
      'DELETE FROM OrderItem WHERE orderId NOT IN (SELECT id FROM "Order")'
    );
    if (orphanItems > 0) {
      repaired += orphanItems;
      notes.push(`${orphanItems} verwaiste Bestellzeile(n) entfernt`);
    }

    // Verwaiste Belegpositionen entfernen
    const orphanPayItems = await prisma.$executeRawUnsafe(
      'DELETE FROM PaymentItem WHERE paymentId NOT IN (SELECT id FROM Payment)'
    );
    if (orphanPayItems > 0) {
      repaired += orphanPayItems;
      notes.push(`${orphanPayItems} verwaiste Belegposition(en) entfernt`);
    }

    // Bestellungen ohne Positionen aufräumen
    const emptyOrders = await prisma.order.findMany({
      where: { items: { none: {} }, status: { in: ['OPEN', 'IN_PREPARATION'] } },
      select: { id: true },
    });
    if (emptyOrders.length > 0) {
      await prisma.order.updateMany({
        where: { id: { in: emptyOrders.map((o) => o.id) } },
        data: { status: 'CANCELLED' },
      });
      repaired += emptyOrders.length;
      notes.push(`${emptyOrders.length} leere Bestellung(en) geschlossen`);
    }

    // WICHTIG: Belegte Tische mit 0 offenen Positionen NICHT automatisch freigeben –
    // Kellner oeffnen Tische teils vor der ersten Bestellung oder haben sie bewusst reserviert.

    // Sicherstellen, dass immer eine Kassenperiode offen ist (race-safe)
    const openPeriods = await prisma.registerPeriod.count({ where: { status: 'OPEN' } });
    if (openPeriods === 0) {
      await getOrCreateOpenPeriod();
      repaired++;
      notes.push('Neue Kassenperiode eröffnet');
    }

    return {
      id: 'database',
      label: 'Datenbank-Integrität',
      status: repaired > 0 ? 'WARNING' : 'OK',
      detail: notes.length > 0 ? notes.join(' · ') : 'Alle Tabellen und Relationen konsistent.',
      repaired,
      durationMs: Date.now() - started,
    };
  } catch (error) {
    return {
      id: 'database',
      label: 'Datenbank-Integrität',
      status: 'ERROR',
      detail: error instanceof Error ? error.message : 'Unbekannter Datenbankfehler',
      repaired,
      durationMs: Date.now() - started,
    };
  }
}

function probeSocket(host: string, port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(timeoutMs);
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.connect(port, host, () => done(true));
    socket.on('error', () => done(false));
    socket.on('timeout', () => done(false));
  });
}

function isNonTcpPrinter(printer: { connectionType?: string | null; ipAddress: string }): boolean {
  const conn = (printer.connectionType || '').toUpperCase();
  if (conn === 'USB_SERVER' || conn === 'WEB_RELAY') return true;
  const ip = (printer.ipAddress || '').trim();
  const upper = ip.toUpperCase();
  return (
    upper === 'WEB_RELAY' ||
    upper === 'USB_SERVER' ||
    upper.startsWith('RELAY') ||
    ip.startsWith('/dev/') ||
    /^COM\d+$/i.test(ip)
  );
}

/** Prüfung 2: Drucker-Socket-Wächter */
async function checkPrinters(): Promise<DiagnosticCheck> {
  const started = Date.now();
  let repaired = 0;

  try {
    const printers = await prisma.printer.findMany({ where: { isActive: true, isVirtual: false } });

    if (printers.length === 0) {
      return {
        id: 'printers',
        label: 'Drucker-Socket-Wächter',
        status: 'OK',
        detail: 'Keine physischen Drucker konfiguriert (nur virtuelle Ausgabe).',
        repaired: 0,
        durationMs: Date.now() - started,
      };
    }

    const unreachable: string[] = [];
    let tcpCount = 0;
    let nonTcpCount = 0;
    for (const printer of printers) {
      if (isNonTcpPrinter(printer)) {
        nonTcpCount++;
        continue;
      }
      tcpCount++;
      const ok = await probeSocket(printer.ipAddress, printer.port || 9100);
      if (!ok) unreachable.push(`${printer.name} (${printer.ipAddress}:${printer.port})`);
    }

    const stuckItems = await prisma.orderItem.findMany({
      where: {
        printStatus: 'PENDING',
        isHold: false,
        order: { createdAt: { lt: new Date(Date.now() - 3 * 60 * 1000) } },
      },
      select: { id: true, orderId: true },
      take: 200,
    });
    const stuck = stuckItems.length;
    let requeued = 0;
    let markedFailed = 0;

    if (stuck > 0) {
      const affectedOrderIds = Array.from(new Set(stuckItems.map((i) => i.orderId)));
      const openJobs = await prisma.printJob.count({
        where: { status: 'PENDING', orderId: { in: affectedOrderIds } },
      });

      if (openJobs > 0) {
        const { networkSpooler } = await import('./printer/network-spooler');
        await networkSpooler.restartSpooler();
        requeued = openJobs;
        repaired++;
      } else {
        const updated = await prisma.orderItem.updateMany({
          where: { id: { in: stuckItems.map((i) => i.id) } },
          data: { printStatus: 'ERROR' },
        });
        markedFailed = updated.count;
        if (markedFailed > 0) repaired++;
      }
    }

    const details: string[] = [];
    if (unreachable.length > 0) details.push(`Nicht erreichbar: ${unreachable.join(', ')}`);
    if (requeued > 0) {
      details.push(`${stuck} hängende Position(en), ${requeued} Druckauftrag/-aufträge erneut angestoßen`);
    } else if (markedFailed > 0) {
      details.push(
        `${markedFailed} Position(en) ohne zugehörigen Druckauftrag – als fehlgeschlagen markiert, bitte am Ausgabeplatz prüfen`
      );
    }

    const okSummary =
      nonTcpCount > 0
        ? `${tcpCount} Netzwerkdrucker erreichbar, ${nonTcpCount} USB/Relay-Drucker aktiv, keine hängenden Aufträge.`
        : `${tcpCount} Netzwerkdrucker erreichbar, keine hängenden Aufträge.`;

    return {
      id: 'printers',
      label: 'Drucker-Socket-Wächter',
      status: unreachable.length > 0 || stuck > 0 ? 'WARNING' : 'OK',
      detail: details.length > 0 ? details.join(' · ') : okSummary,
      repaired,
      durationMs: Date.now() - started,
    };
  } catch (error) {
    return {
      id: 'printers',
      label: 'Drucker-Socket-Wächter',
      status: 'ERROR',
      detail: error instanceof Error ? error.message : 'Unbekannter Druckerfehler',
      repaired,
      durationMs: Date.now() - started,
    };
  }
}

/**
 * Prüfung 3: Frische des Litestream-Replikats (Cold-Standby / Off-Device Backup).
 */
async function checkLitestreamReplicaFreshness(): Promise<DiagnosticCheck> {
  const startedAt = Date.now();
  const replicaDir = process.env.LITESTREAM_REPLICA_DIR
    ? path.resolve(process.env.LITESTREAM_REPLICA_DIR)
    : path.join(process.cwd(), 'prisma', 'backups', 'litestream-replica');
  try {
    try {
      await fs.promises.access(replicaDir, fs.constants.R_OK);
    } catch {
      return {
        id: 'litestream_age',
        label: 'Litestream-Replikat (Cold-Standby)',
        status: 'OK',
        detail: 'Kein lokales Litestream-Replikatverzeichnis aktiv (Einzelbetrieb / reguläres Backup).',
        repaired: 0,
        durationMs: Date.now() - startedAt,
      };
    }

    const entries = await fs.promises.readdir(replicaDir);
    let newestMtime = 0;
    for (const entry of entries) {
      if (!entry.endsWith('.db') && !entry.endsWith('.wal') && !entry.endsWith('.lz4')) continue;
      try {
        const stat = await fs.promises.stat(path.join(replicaDir, entry));
        if (stat.mtimeMs > newestMtime) newestMtime = stat.mtimeMs;
      } catch {}
    }

    if (newestMtime === 0) {
      return {
        id: 'litestream_age',
        label: 'Litestream-Replikat (Cold-Standby)',
        status: 'WARNING',
        detail: 'Replikatverzeichnis enthält noch keine Replikat-Datei – Backup-Frische unklar.',
        repaired: 0,
        durationMs: Date.now() - startedAt,
      };
    }

    const ageSeconds = Math.round((Date.now() - newestMtime) / 1000);
    if (ageSeconds < 120) {
      return {
        id: 'litestream_age',
        label: 'Litestream-Replikat (Cold-Standby)',
        status: 'OK',
        detail: `Letztes Replikat vor ${ageSeconds}s aktualisiert.`,
        repaired: 0,
        durationMs: Date.now() - startedAt,
      };
    }
    if (ageSeconds < 600) {
      return {
        id: 'litestream_age',
        label: 'Litestream-Replikat (Cold-Standby)',
        status: 'WARNING',
        detail: `Replikat ${Math.round(ageSeconds / 60)} Minuten alt – langsamer als gewöhnlich.`,
        repaired: 0,
        durationMs: Date.now() - startedAt,
      };
    }
    return {
      id: 'litestream_age',
      label: 'Litestream-Replikat (Cold-Standby)',
      status: 'ERROR',
      detail: `Replikat ${Math.round(ageSeconds / 60)} Minuten alt – Litestream läuft möglicherweise nicht.`,
      repaired: 0,
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      id: 'litestream_age',
      label: 'Litestream-Replikat (Cold-Standby)',
      status: 'WARNING',
      detail: `Frische nicht prüfbar: ${err instanceof Error ? err.message : String(err)}`,
      repaired: 0,
      durationMs: Date.now() - startedAt,
    };
  }
}

let isRunning = false;

/** Führt alle Prüfungen aus und protokolliert das Ergebnis. */
export async function runDiagnostics(persist = true): Promise<DiagnosticsResult> {
  if (isRunning) {
    return {
      status: 'OK',
      checks: [],
      repairsCount: 0,
      durationMs: 0,
      ranAt: new Date().toISOString(),
    };
  }
  isRunning = true;
  const started = Date.now();

  try {
    const checks = [
      await checkDatabase(),
      await checkPrinters(),
      await checkLitestreamReplicaFreshness(),
    ];

    const repairsCount = checks.reduce((s, c) => s + c.repaired, 0);
    const status: CheckStatus = checks.some((c) => c.status === 'ERROR')
      ? 'ERROR'
      : checks.some((c) => c.status === 'WARNING')
        ? 'WARNING'
        : 'OK';

    const durationMs = Date.now() - started;
    const result: DiagnosticsResult = {
      status,
      checks,
      repairsCount,
      durationMs,
      ranAt: new Date().toISOString(),
    };

    if (persist) {
      try {
        await prisma.diagnosticRun.create({
          data: {
            status,
            checksJson: JSON.stringify(checks),
            repairsCount,
            durationMs,
          },
        });
        const count = await prisma.diagnosticRun.count();
        if (count > 200) {
          const old = await prisma.diagnosticRun.findMany({
            orderBy: { createdAt: 'desc' },
            skip: 200,
            select: { id: true },
          });
          await prisma.diagnosticRun.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
        }
      } catch {
        /* Protokollierung ist optional */
      }
    }

    if (global.io && (status !== 'OK' || repairsCount > 0)) {
      global.io.emit('system:diagnostics', result);
    }

    return result;
  } finally {
    isRunning = false;
  }
}

let cycleTimer: NodeJS.Timeout | null = null;

/** Startet den zyklischen Selbsttest (Spec 7.2: alle 60 Sekunden) und den Backup-Scheduler. */
export function startDiagnosticsCycle(intervalMs = 60000): void {
  if (cycleTimer) return;

  try {
    const { startAutoBackupScheduler } = require('./backup-scheduler');
    startAutoBackupScheduler();
  } catch {}

  void runDiagnostics().catch(() => undefined);
  cycleTimer = setInterval(() => {
    void runDiagnostics().catch(() => undefined);
  }, intervalMs);
  cycleTimer.unref?.();
}

export function stopDiagnosticsCycle(): void {
  if (cycleTimer) {
    clearInterval(cycleTimer);
    cycleTimer = null;
  }
}
