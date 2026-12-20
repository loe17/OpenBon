import { NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { logSystemActionSafe } from '@/lib/action-logger';
import { requireApiAuth } from '@/lib/api-guard';

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireApiAuth(req, ['ADMIN', 'POS_CASHIER', 'WAITER']);
  if (!auth.ok) return auth.response;

  try {
    const session = await prisma.paymentSession.findUnique({
      where: { id: params.id },
    });

    if (!session) {
      return NextResponse.json({ error: 'Session nicht gefunden' }, { status: 404 });
    }
    const toMinimal = (s: typeof session) => ({
      id: s.id,
      status: s.status,
      amountCents: s.amountCents,
      currency: s.currency,
      provider: s.provider,
      authCode: s.authCode,
      resolvedAt: s.resolvedAt,
      expiresAt: s.expiresAt,
    });

    if (session.status === 'PENDING' && new Date() > session.expiresAt) {
      const updated = await prisma.paymentSession.update({
        where: { id: session.id },
        data: { status: 'TIMEOUT', resolvedAt: new Date() },
      });
      return NextResponse.json(toMinimal(updated));
    }

    return NextResponse.json(toMinimal(session));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireApiAuth(req, ['ADMIN', 'POS_CASHIER', 'WAITER']);
  if (!auth.ok) return auth.response;

  try {
    const session = await prisma.paymentSession.findUnique({
      where: { id: params.id },
    });

    if (!session) {
      return NextResponse.json({ error: 'Session nicht gefunden' }, { status: 404 });
    }

    const body = await req.json();
    const { action, authCode, reason } = body;

    if (action === 'CANCEL') {
      const updated = await prisma.paymentSession.update({
        where: { id: session.id },
        data: {
          status: 'CANCELLED',
          errorMessage: reason || 'Manuell abgebrochen',
          resolvedAt: new Date(),
        },
      });

      const cancelledBy = auth.session.waiterName || auth.session.role;
      await logSystemActionSafe(() => ({
        action: 'CONFIG_CHANGED',
        category: 'SALES',
        actor: cancelledBy,
        details: `Kartenzahlungs-Sitzung ${session.id} manuell abgebrochen.`,
      }));

      if (global.io) {
        global.io.emit('payment:cancelled', {
          sessionId: updated.id,
          orderId: updated.orderId,
          reason: reason || 'Manuell abgebrochen',
        });
      }

      return NextResponse.json(updated);
    }

    // Kassierer-Bestaetigung einer App-to-App-Meldung (nur REPORTED_SUCCESS)
    if (action === 'CONFIRM_REPORTED') {
      if (session.status !== 'REPORTED_SUCCESS') {
        return NextResponse.json(
          {
            error: `Bestätigung nicht möglich: Session ist im Status ${session.status}, nicht REPORTED_SUCCESS.`,
          },
          { status: 409 }
        );
      }

      const updated = await prisma.paymentSession.update({
        where: { id: session.id },
        data: {
          status: 'SUCCESS',
          authCode: authCode || session.authCode || 'CASHIER_CONFIRMED',
          resolvedAt: new Date(),
        },
      });

      const confirmedBy = auth.session.waiterName || auth.session.role;
      await logSystemActionSafe(() => ({
        action: 'PAYMENT_COMPLETED',
        category: 'SALES',
        actor: confirmedBy,
        details: `Kartenzahlung (${session.provider}) über ${(session.amountCents / 100).toFixed(2)} € bestätigt.`,
        metadata: {
          sessionId: session.id,
          provider: session.provider,
          amountCents: session.amountCents,
          orderId: session.orderId,
          tableId: session.tableId,
        },
      }));

      if (global.io) {
        global.io.emit('payment:completed', {
          sessionId: updated.id,
          orderId: updated.orderId,
          tableId: updated.tableId,
          amountCents: updated.amountCents,
          amount: updated.amountCents / 100,
          status: 'SUCCESS',
        });
      }

      return NextResponse.json(updated);
    }

    // Companion-Terminal-Quittierung (nur ADMIN oder POS_CASHIER, nicht WAITER/KITCHEN)
    if (action === 'CONFIRM_SUCCESS') {
      if (auth.session.role !== 'ADMIN' && auth.session.role !== 'POS_CASHIER') {
        return NextResponse.json(
          { error: 'Direkte Terminal-Quittierung erfordert die Rolle Kasse (POS) oder Admin.' },
          { status: 403 }
        );
      }
      if (session.status !== 'PENDING' && session.status !== 'REPORTED_SUCCESS') {
        return NextResponse.json(
          { error: `Session im Status ${session.status} kann nicht bestätigt werden.` },
          { status: 409 }
        );
      }

      const updated = await prisma.paymentSession.update({
        where: { id: session.id },
        data: {
          status: 'SUCCESS',
          authCode: authCode || 'TERMINAL_CONFIRMED',
          resolvedAt: new Date(),
        },
      });

      const confirmedBy = auth.session.waiterName || auth.session.role;
      await logSystemActionSafe(() => ({
        action: 'PAYMENT_COMPLETED',
        category: 'SALES',
        actor: confirmedBy,
        details: `Kartenzahlung (${session.provider}) über ${(session.amountCents / 100).toFixed(2)} € am Companion-Terminal quittiert.`,
        metadata: { sessionId: session.id, provider: session.provider, amountCents: session.amountCents },
      }));

      if (global.io) {
        global.io.emit('payment:completed', {
          sessionId: updated.id,
          orderId: updated.orderId,
          tableId: updated.tableId,
          amountCents: updated.amountCents,
          amount: updated.amountCents / 100,
          status: 'SUCCESS',
        });
      }

      return NextResponse.json(updated);
    }

    // Admin-Notfall-Override
    if (action === 'MANUAL_CONFIRM') {
      if (auth.session.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Manuelle Freigabe ist nur für Administratoren zulässig.' }, { status: 403 });
      }

      const updated = await prisma.paymentSession.update({
        where: { id: session.id },
        data: {
          status: 'SUCCESS',
          authCode: authCode || 'ADMIN_OVERRIDE',
          externalTxId: authCode || 'ADMIN_OVERRIDE',
          resolvedAt: new Date(),
        },
      });

      const confirmedBy = auth.session.waiterName || 'Admin';
      await logSystemActionSafe(() => ({
        action: 'PAYMENT_COMPLETED',
        category: 'SALES',
        actor: confirmedBy,
        details: `Kartenzahlung ${session.id} vom Admin manuell bestätigt.`,
        metadata: { sessionId: session.id, provider: session.provider, amountCents: session.amountCents },
      }));

      if (global.io) {
        global.io.emit('payment:completed', {
          sessionId: updated.id,
          orderId: updated.orderId,
          tableId: updated.tableId,
          amountCents: updated.amountCents,
          amount: updated.amountCents / 100,
        });
      }

      return NextResponse.json(updated);
    }

    return NextResponse.json({ error: 'Ungültige Aktion' }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
