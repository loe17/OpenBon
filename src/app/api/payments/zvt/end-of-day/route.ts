import { NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireApiAuth } from '@/lib/api-guard';
import { runZvtEndOfDay } from '@/lib/payment/zvt-client';
import { logSystemActionSafe } from '@/lib/action-logger';

/**
 * ZVT-over-IP Kassenschnitt (APDU 06 50) – nur für Administratoren / Kassenleitung.
 */
export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN', 'POS_CASHIER']);
  if (!auth.ok) return auth.response;

  try {
    const config = await prisma.eventConfig.findUnique({ where: { id: 'default' } });
    if (!config?.cardZvtEnabled || !config.zvtHost?.trim()) {
      return NextResponse.json(
        { error: 'ZVT-Terminal ist nicht aktiviert oder keine IP-Adresse hinterlegt.' },
        { status: 400 }
      );
    }

    const result = await runZvtEndOfDay({
      host: config.zvtHost.trim(),
      port: config.zvtPort || 20007,
      password: config.zvtPassword || '000000',
    });

    await logSystemActionSafe(() => ({
      action: 'ZVT_END_OF_DAY',
      category: 'CASHBOOK',
      actor: auth.session.waiterName || auth.session.role,
      details: result.success
        ? `ZVT-Kassenschnitt (06 50) am Terminal ${config.zvtHost}:${config.zvtPort} erfolgreich ausgeführt.`
        : `ZVT-Kassenschnitt fehlgeschlagen: ${result.error}`,
      metadata: { host: config.zvtHost, port: config.zvtPort, success: result.success },
    }));

    return NextResponse.json(result, { status: result.success ? 200 : 502 });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
