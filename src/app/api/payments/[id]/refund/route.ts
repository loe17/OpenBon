import { NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireApiAuth } from '@/lib/api-guard';
import { logSystemActionSafe } from '@/lib/action-logger';
import { resolveMoneyCents } from '@/lib/pricing';
import { checkSimpleRateLimit, registerSimpleAttempt, getClientKey } from '@/lib/rate-limiter';

/**
 * Bar-Erstattung (CASH_REFUND) – erstellt eine revisionssichere Gegenbuchung
 * mit anteiliger Steuerberechnung und Schutz gegen Doppel-/Uebererstattung.
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  const rlKey = getClientKey(req, 'refund');
  const rl = checkSimpleRateLimit(rlKey, 15, 10 * 60 * 1000, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Zu viele Erstattungen. Bitte warten.' }, { status: 429 });
  }
  registerSimpleAttempt(rlKey, 10 * 60 * 1000);

  try {
    const body = (await req.json().catch(() => ({}))) as {
      reason?: string;
      amount?: number;
      amountCents?: number;
    };
    const reason = String(body.reason || '').trim().slice(0, 200);
    if (!reason) {
      return NextResponse.json({ error: 'Erstattungsgrund ist Pflicht.' }, { status: 400 });
    }

    const refundedBy = auth.session.waiterName || 'Admin';

    const txResult = await prisma.$transaction(async (tx) => {
      const original = await tx.payment.findUnique({
        where: { id: params.id },
        include: { items: true },
      });
      if (!original) {
        return { error: 'Originalzahlung nicht gefunden.', status: 404 as const };
      }
      if (original.isRefund) {
        return { error: 'Erstattungen können nicht erneut erstattet werden.', status: 409 as const };
      }
      if (String(original.paymentMethod).startsWith('CARD')) {
        return {
          error:
            'Kartenzahlungen werden am Kartenterminal storniert bzw. bar quittiert. Bitte ggf. als Kassenentnahme buchen.',
          status: 422 as const,
        };
      }

      // Bestehende Erstattungen zu dieser Originalzahlung pruefen (kein Doppel-Refund!)
      const existingRefunds = await tx.payment.findMany({
        where: { refundOfPaymentId: original.id, isRefund: true, isCancelled: false },
        select: { totalGrossCents: true },
      });
      const alreadyRefundedCents = existingRefunds.reduce(
        (sum, r) => sum + Math.abs(r.totalGrossCents),
        0
      );
      const maxRefundableCents = Math.max(0, original.totalGrossCents - alreadyRefundedCents);
      if (maxRefundableCents <= 0) {
        return {
          error: 'Diese Zahlung wurde bereits vollständig erstattet.',
          status: 409 as const,
        };
      }

      // Cent-genaue Ermittlung (behebt 100x-Bug!)
      const requestedCents =
        body.amountCents !== undefined || body.amount !== undefined
          ? resolveMoneyCents(body.amountCents, body.amount)
          : maxRefundableCents;

      if (!Number.isFinite(requestedCents) || requestedCents <= 0) {
        return { error: 'Erstattungsbetrag muss größer als 0 sein.', status: 400 as const };
      }
      if (requestedCents > maxRefundableCents) {
        return {
          error: `Maximal erstattbarer Restbetrag: ${(maxRefundableCents / 100).toFixed(2).replace('.', ',')} €.`,
          status: 400 as const,
        };
      }

      // Anteilige Steueraufteilung exakt anhand der Originalzahlung
      const ratio = original.totalGrossCents > 0 ? requestedCents / original.totalGrossCents : 1;
      const refundTaxBase19 = -Math.round(original.taxBase19Cents * ratio);
      const refundTaxAmount19 = -Math.round(original.taxAmount19Cents * ratio);
      const refundTaxBase7 = -Math.round(original.taxBase7Cents * ratio);
      const refundTaxAmount7 = -Math.round(original.taxAmount7Cents * ratio);
      const refundTaxBase0 = -Math.round(original.taxBase0Cents * ratio);
      const refundTaxTotal = refundTaxAmount19 + refundTaxAmount7;
      const refundNetTotal = -requestedCents - refundTaxTotal;

      const updatedConfig = await tx.eventConfig.update({
        where: { id: 'default' },
        data: { invoiceSequence: { increment: 1 } },
      });
      const seq = updatedConfig.invoiceSequence - 1;
      const invNum = `ERSTATTUNG-${new Date().getFullYear()}-${String(seq).padStart(5, '0')}`;

      const refund = await tx.payment.create({
        data: {
          invoiceNumber: invNum,
          tableId: original.tableId,
          orderId: original.orderId,
          periodId: original.periodId,
          waiterId: original.waiterId,
          waiterName: original.waiterName,
          totalGrossCents: -requestedCents,
          totalNetCents: refundNetTotal,
          totalTaxCents: refundTaxTotal,
          taxBase19Cents: refundTaxBase19,
          taxAmount19Cents: refundTaxAmount19,
          taxBase7Cents: refundTaxBase7,
          taxAmount7Cents: refundTaxAmount7,
          taxBase0Cents: refundTaxBase0,
          paymentMethod: 'CASH_REFUND',
          isTraining: original.isTraining,
          isRefund: true,
          refundOfPaymentId: original.id,
          refundReason: reason,
          refundedBy,
          nonPaidReason: `Bar-Erstattung zu ${original.invoiceNumber}: ${reason}`,
          items: {
            create: original.items.map((i) => ({
              orderItemId: i.orderItemId,
              productName: `ERSTATTUNG: ${i.productName}`,
              quantity: i.quantity,
              unitPriceCents: -Math.round(Math.abs(i.unitPriceCents) * ratio),
              depositCents: -Math.round(Math.abs(i.depositCents) * ratio),
              taxRate: i.taxRate,
            })),
          },
        },
        include: { items: true },
      });

      return { refund, original, refundCents: requestedCents, invNum };
    });

    if ('error' in txResult) {
      return NextResponse.json({ error: txResult.error }, { status: txResult.status });
    }

    const { refund, original, refundCents, invNum } = txResult;

    await logSystemActionSafe(() => ({
      action: 'PAYMENT_REFUNDED',
      category: 'SALES',
      actor: refundedBy,
      details: `Bar-Erstattung ${invNum} zu ${original.invoiceNumber} über ${(refundCents / 100).toFixed(2)} € (bar). Grund: ${reason}`,
      metadata: {
        refundId: refund.id,
        originalId: original.id,
        amountCents: refundCents,
        amount: refundCents / 100,
        method: 'CASH_REFUND',
      },
    }));

    if (global.io) {
      global.io.emit('payment:refunded', {
        refundId: refund.id,
        originalId: original.id,
        amountCents: refundCents,
        amount: refundCents / 100,
      });
    }

    return NextResponse.json({
      success: true,
      refund,
      refundCents,
      method: 'CASH_REFUND',
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
