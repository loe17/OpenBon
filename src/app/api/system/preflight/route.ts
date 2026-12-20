import { NextResponse } from 'next/server';
import net from 'net';
import fs from 'fs';
import path from 'path';
import prisma from '@/lib/db';
import { requireApiAuth } from '@/lib/api-guard';

export const dynamic = 'force-dynamic';

interface PreflightCheck {
  id: string;
  label: string;
  status: 'OK' | 'WARNING' | 'ERROR' | 'SKIPPED';
  detail: string;
}

function probePrinter(ip: string, port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const client = new net.Socket();
    let done = false;
    const finish = (ok: boolean) => {
      if (!done) {
        done = true;
        try {
          client.destroy();
        } catch {}
        resolve(ok);
      }
    };
    client.setTimeout(timeoutMs);
    client.connect(port, ip, () => finish(true));
    client.on('error', () => finish(false));
    client.on('timeout', () => finish(false));
  });
}

async function checkLitestreamReplica(): Promise<{ status: PreflightCheck['status']; detail: string }> {
  try {
    const replicaDir = path.join(process.cwd(), 'prisma', 'backups', 'litestream-replica');
    if (!fs.existsSync(replicaDir)) {
      return {
        status: 'WARNING',
        detail: 'Kein Litestream-Replikatverzeichnis gefunden (für Cold-Standby optional aktivierbar).',
      };
    }
    const files = await fs.promises.readdir(replicaDir);
    if (files.length === 0) {
      return { status: 'WARNING', detail: 'Replikatverzeichnis ist leer – noch keine Replikation gelaufen.' };
    }
    let newest = 0;
    for (const f of files) {
      try {
        const st = await fs.promises.stat(path.join(replicaDir, f));
        if (st.mtimeMs > newest) newest = st.mtimeMs;
      } catch {}
    }
    if (newest === 0) {
      return { status: 'WARNING', detail: 'Replikatdateien nicht lesbar.' };
    }
    const ageSeconds = Math.round((Date.now() - newest) / 1000);
    if (ageSeconds < 120) return { status: 'OK', detail: `Replikat ist ${ageSeconds}s alt.` };
    if (ageSeconds < 600) {
      return { status: 'WARNING', detail: `Replikat ist ${ageSeconds}s alt – Replikation verzögert?` };
    }
    return {
      status: 'ERROR',
      detail: `Replikat ist ${Math.round(ageSeconds / 60)} Minuten alt – Litestream-Dienst prüfen!`,
    };
  } catch {
    return { status: 'WARNING', detail: 'Replikat-Prüfung fehlgeschlagen.' };
  }
}

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  const checks: PreflightCheck[] = [];

  // 1. Datenbank
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    checks.push({ id: 'database', label: 'Datenbank', status: 'OK', detail: 'SQLite WAL erreichbar.' });
  } catch (e) {
    checks.push({
      id: 'database',
      label: 'Datenbank',
      status: 'ERROR',
      detail: e instanceof Error ? e.message : 'DB nicht erreichbar.',
    });
  }

  // 2. Netzwerk-Drucker-Erreichbarkeit (USB/Web-Relay nicht per TCP pingen!)
  try {
    const printers = await prisma.printer.findMany({ where: { isActive: true } });
    const networkPrinters = printers.filter(
      (p) => !p.isVirtual && (p.connectionType === 'NETWORK' || !p.connectionType)
    );
    for (const printer of networkPrinters) {
      const ok = await probePrinter(printer.ipAddress, printer.port || 9100);
      checks.push({
        id: `printer_${printer.id}`,
        label: `Drucker: ${printer.name}`,
        status: ok ? 'OK' : 'ERROR',
        detail: ok
          ? `${printer.ipAddress}:${printer.port} erreichbar.`
          : `${printer.ipAddress}:${printer.port} NICHT erreichbar – Bonverlust droht!`,
      });
    }
    if (networkPrinters.length === 0) {
      checks.push({
        id: 'printers',
        label: 'Netzwerk-Drucker',
        status: 'SKIPPED',
        detail: 'Keine aktiven Netzwerkdrucker konfiguriert.',
      });
    }
  } catch {
    checks.push({ id: 'printers', label: 'Drucker', status: 'WARNING', detail: 'Druckerliste nicht ladbar.' });
  }

  // 3. Fehlgeschlagene Druckjobs (24h)
  try {
    const failedCount = await prisma.printJob.count({
      where: { status: 'FAILED', createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
    });
    checks.push({
      id: 'failed_prints',
      label: 'Fehlgeschlagene Druckjobs (24h)',
      status: failedCount === 0 ? 'OK' : failedCount < 5 ? 'WARNING' : 'ERROR',
      detail: failedCount === 0 ? 'Keine Fehler.' : `${failedCount} fehlgeschlagene Jobs.`,
    });
  } catch {
    checks.push({ id: 'failed_prints', label: 'Druckjobs', status: 'SKIPPED', detail: 'Nicht prüfbar.' });
  }

  // 4. Litestream / Cold-Standby Replikat
  const replica = await checkLitestreamReplica();
  checks.push({
    id: 'litestream',
    label: 'Datensicherung (Litestream)',
    status: replica.status,
    detail: replica.detail,
  });

  const worst = checks.reduce<'OK' | 'WARNING' | 'ERROR' | 'SKIPPED'>((acc, c) => {
    const rank = { OK: 0, SKIPPED: 0, WARNING: 1, ERROR: 2 } as const;
    return rank[c.status] > rank[acc] ? c.status : acc;
  }, 'OK');

  return NextResponse.json({
    status: worst,
    checkedAt: new Date().toISOString(),
    checks,
  });
}
