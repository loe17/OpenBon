import { NextResponse } from 'next/server';
import { logSystemActionSafe } from '@/lib/action-logger';
import prisma from '@/lib/db';
import { requireApiAuth } from '@/lib/api-guard';
import { sanitizeConfigInput, hashPlaintextConfigPins } from '@/lib/config-whitelist';
import { sanitizeConfigForAdmin, sanitizeConfigForBroadcast } from '@/lib/config-sanitize';

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    let config = await prisma.eventConfig.findUnique({ where: { id: 'default' } });
    if (!config) {
      config = await prisma.eventConfig.create({
        data: { id: 'default', name: 'Vereinsfest 2026' },
      });
    }
    return NextResponse.json(sanitizeConfigForAdmin(config as unknown as Record<string, unknown>));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const sanitized = sanitizeConfigInput(body);

    // Leere optionale Geheimfelder nicht ueberschreiben, wenn Admin sie nicht geaendert hat
    for (const secretField of ['vrPayApiKey', 'zvtPassword', 'webhostingSyncToken']) {
      if (secretField in sanitized && typeof sanitized[secretField] === 'string' && !String(sanitized[secretField]).trim()) {
        delete sanitized[secretField];
      }
    }

    let data: Record<string, unknown>;
    try {
      data = hashPlaintextConfigPins(sanitized);
    } catch (pinErr) {
      return NextResponse.json(
        { error: pinErr instanceof Error ? pinErr.message : 'Ungültige PIN-Eingabe' },
        { status: 400 }
      );
    }

    // Beleg-/Bestell-Sequenzen duerfen ueber /api/config nicht rueckwaerts gedreht werden
    const existing = await prisma.eventConfig.findUnique({
      where: { id: 'default' },
      select: { invoiceSequence: true, orderSequence: true, tokenSequence: true },
    });
    if (existing) {
      if (typeof data.invoiceSequence === 'number' && data.invoiceSequence < existing.invoiceSequence) {
        delete data.invoiceSequence;
      }
      if (typeof data.orderSequence === 'number' && data.orderSequence < existing.orderSequence) {
        delete data.orderSequence;
      }
      if (typeof data.tokenSequence === 'number' && data.tokenSequence < existing.tokenSequence) {
        delete data.tokenSequence;
      }
    }

    if (typeof data.adminPin === 'string' && data.adminPin.trim()) {
      await prisma.staff.upsert({
        where: { name: 'Administrator' },
        create: { name: 'Administrator', role: 'ADMIN', pinHash: data.adminPin, isActive: true },
        update: { pinHash: data.adminPin, isActive: true },
      });
    }

    const updated = await prisma.eventConfig.upsert({
      where: { id: 'default' },
      update: data,
      create: { id: 'default', ...data },
    });

    if (global.io) {
      const broadcastPayload = sanitizeConfigForBroadcast(updated as unknown as Record<string, unknown>);
      global.io.emit('config:updated', broadcastPayload);
      global.io.emit('config:public_updated', {
        name: updated.name,
        trainingMode: updated.trainingMode,
        activeTheme: updated.activeTheme,
        enableKioskMode: updated.enableKioskMode,
        enableGuestSelfOrder: updated.enableGuestSelfOrder,
      });
    }

    await logSystemActionSafe(() => ({
      action: 'CONFIG_UPDATED',
      category: 'ADMIN',
      actor: auth.session.waiterName || auth.session.role,
      details: `Konfiguration geändert: ${Object.keys(data).join(', ') || '(keine Felder)'}`,
      metadata: { changedFields: Object.keys(data) },
    }));

    return NextResponse.json(sanitizeConfigForAdmin(updated as unknown as Record<string, unknown>));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export const PUT = POST;
export const PATCH = POST;
