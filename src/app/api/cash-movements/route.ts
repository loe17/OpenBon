import { NextResponse } from 'next/server';
import { logSystemActionSafe } from '@/lib/action-logger';
import prisma from '@/lib/db';
import networkSpooler from '@/lib/printer/network-spooler';
import { EscPosBuilder } from '@/lib/printer/escpos-builder';
import { getOrCreateOpenPeriod } from '@/lib/register-period';
import { requireApiAuth } from '@/lib/api-guard';
import { resolveMoneyCents } from '@/lib/pricing';
import { verifyPinHash } from '@/lib/auth-pin';
import {
  checkLayeredRateLimit,
  registerLayeredFailure,
  resetLayeredRateLimit,
  getClientKey,
} from '@/lib/rate-limiter';

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN', 'POS_CASHIER']);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const periodId = searchParams.get('periodId');

    const period = periodId
      ? await prisma.registerPeriod.findUnique({ where: { id: periodId } })
      : await prisma.registerPeriod.findFirst({ where: { status: 'OPEN' } });

    const movements = await prisma.cashMovement.findMany({
      where: period ? { periodId: period.id } : {},
      orderBy: { createdAt: 'desc' },
    });

    const cashInCents = movements
      .filter((m) => m.type === 'CASH_IN' && !m.isTraining)
      .reduce((s, m) => s + m.amountCents, 0);
    const cashOutCents = movements
      .filter((m) => m.type === 'CASH_OUT' && !m.isTraining)
      .reduce((s, m) => s + m.amountCents, 0);

    return NextResponse.json({
      periodId: period?.id ?? null,
      periodNumber: period?.periodNumber ?? null,
      movements,
      cashInCents,
      cashOutCents,
      balanceCents: cashInCents - cashOutCents,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN', 'POS_CASHIER']);
  if (!auth.ok) return auth.response;

  const rlKey = getClientKey(req, 'cash-movement-pin');
  const rl = checkLayeredRateLimit(rlKey, 'POS');
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Zu viele PIN-Fehlversuche. Bitte ${rl.remainingSeconds}s warten.` },
      { status: 429 }
    );
  }

  try {
    const body = (await req.json()) as {
      type?: 'CASH_IN' | 'CASH_OUT';
      amount?: number;
      amountCents?: number;
      reason?: string;
      waiterName?: string;
      deviceId?: string;
      pin?: string;
      printReceipt?: boolean;
    };

    const config = await prisma.eventConfig.findUnique({ where: { id: 'default' } });
    if (!config) {
      return NextResponse.json({ error: 'Keine Konfiguration gefunden' }, { status: 500 });
    }

    const pin = (body.pin || '').trim();
    if (!verifyPinHash(pin, config.adminPin) && !verifyPinHash(pin, config.posPin)) {
      const attempt = registerLayeredFailure(rlKey, 'POS');
      return NextResponse.json(
        {
          error: attempt.locked
            ? `Zu viele Fehlversuche. Gesperrt für ${attempt.remainingSeconds}s.`
            : 'Geldbewegungen nur mit Admin- oder Kassen-PIN möglich.',
        },
        { status: 403 }
      );
    }
    resetLayeredRateLimit(rlKey, 'POS');

    const type = body.type === 'CASH_OUT' ? 'CASH_OUT' : 'CASH_IN';
    const amountCents = resolveMoneyCents(body.amountCents, body.amount);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      return NextResponse.json({ error: 'Betrag muss größer als 0 sein.' }, { status: 400 });
    }
    const reason = (body.reason || '').trim();
    if (!reason) {
      return NextResponse.json({ error: 'Ein Grund ist erforderlich.' }, { status: 400 });
    }

    const period = await getOrCreateOpenPeriod();

    const movement = await prisma.cashMovement.create({
      data: {
        periodId: period.id,
        type,
        amountCents,
        reason,
        waiterName: body.waiterName || auth.session.waiterName || 'Kasse',
        deviceId: body.deviceId || null,
        isTraining: config.trainingMode,
      },
    });

    if (body.printReceipt !== false) {
      const printer = await prisma.printer.findFirst({ where: { isActive: true } });
      if (printer) {
        const { rawBuffer, textRepresentation } = EscPosBuilder.buildCashMovementTicket(
          {
            type,
            amountCents: movement.amountCents,
            reason,
            waiterName: movement.waiterName,
            eventName: config.name,
            isTraining: config.trainingMode,
            createdAt: movement.createdAt,
          },
          printer.paperWidth
        );
        await networkSpooler.sendRawBuffer(printer, rawBuffer, textRepresentation);

        if (!printer.isVirtual) {
          await networkSpooler.openDrawer(printer);
        }
      }
    }

    if (global.io) {
      global.io.emit('cashbook:updated', movement);
    }

    await logSystemActionSafe(() => ({
      action: 'CASH_MOVEMENT',
      category: 'CASHBOOK',
      actor: auth.session.waiterName || auth.session.role,
      details: `${movement.type}: ${(movement.amountCents / 100).toFixed(2)} € – ${movement.reason}`,
      metadata: {
        movementId: movement.id,
        type: movement.type,
        amountCents: movement.amountCents,
        reason: movement.reason,
      },
    }));

    return NextResponse.json(movement);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
