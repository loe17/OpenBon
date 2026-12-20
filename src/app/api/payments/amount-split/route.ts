import { NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireApiAuth } from '@/lib/api-guard';
import { validateBody, AmountSplitSchema } from '@/lib/validations/schemas';
import { generateDigitalReceiptCode, buildReceiptUrl } from '@/lib/digital-receipt';
import { pushReceiptToWebhostingAsync } from '@/lib/webhosting-push';
import { getOrCreateOpenPeriod } from '@/lib/register-period';
import { logSystemActionSafe } from '@/lib/action-logger';

/**
 * Betragssplit („50 € jetzt, Rest später“): Teilzahlung als fester Cent-Betrag
 * mit Idempotenz, Training-Flag und anteiliger Steueraufteilung vom Tisch.
 */
export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN', 'POS_CASHIER', 'WAITER']);
  if (!auth.ok) return auth.response;

  const v = await validateBody(req, AmountSplitSchema);
  if (!v.success) return v.response;

  try {
    const { orderId, tableId, amountCents, paymentMethod, waiterName } = v.data;
    if (paymentMethod === 'CASH_REFUND') {
      return NextResponse.json(
        { error: 'Erstattung bitte über /api/payments/[id]/refund.' },
        { status: 400 }
      );
    }

    const idempotencyKey = req.headers.get('x-idempotency-key') || undefined;
    const period = await getOrCreateOpenPeriod();

    const result = await prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const existing = await tx.idempotencyKey.findUnique({ where: { key: idempotencyKey } });
        if (existing) {
          return {
            isReplay: true as const,
            response: JSON.parse(existing.responseJson),
            statusCode: existing.statusCode,
          };
        }
      }

      const updatedConfig = await tx.eventConfig.update({
        where: { id: 'default' },
        data: { invoiceSequence: { increment: 1 } },
      });
      const seq = updatedConfig.invoiceSequence - 1;
      const invNum = `SPLIT-${new Date().getFullYear()}-${String(seq).padStart(5, '0')}`;

      // Anteilige Steueraufteilung aus den offenen Posten des Tischs ermitteln
      let share19 = 1;
      let share7 = 0;
      let share0 = 0;
      if (tableId) {
        const openOrders = await tx.order.findMany({
          where: { tableId, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
          include: { items: { where: { isCancelled: false } } },
        });
        let g19 = 0;
        let g7 = 0;
        let g0 = 0;
        for (const o of openOrders) {
          for (const it of o.items) {
            const rem = Math.max(0, it.quantity - it.paidQuantity);
            if (rem <= 0) continue;
            const grossItem = it.unitPriceCents * rem;
            const dep = it.depositCents * rem;
            if (it.taxRate === 7) g7 += grossItem;
            else if (it.taxRate === 0) g0 += grossItem;
            else g19 += grossItem;
            g0 += dep;
          }
        }
        const totalOpen = g19 + g7 + g0;
        if (totalOpen > 0) {
          share19 = g19 / totalOpen;
          share7 = g7 / totalOpen;
          share0 = g0 / totalOpen;
        }
      }

      const gross19 = Math.round(amountCents * share19);
      const gross7 = Math.round(amountCents * share7);
      const gross0 = Math.max(0, amountCents - gross19 - gross7);

      const base19 = Math.round(gross19 / 1.19);
      const tax19 = gross19 - base19;
      const base7 = Math.round(gross7 / 1.07);
      const tax7 = gross7 - base7;
      const totalTaxCents = tax19 + tax7;
      const totalNetCents = amountCents - totalTaxCents;

      let digitalReceiptCode: string | null = null;
      if (Boolean(updatedConfig.enableDigitalReceipt || updatedConfig.enableDigitalReceiptQr)) {
        try {
          digitalReceiptCode = generateDigitalReceiptCode(invNum);
        } catch {}
      }

      const payment = await tx.payment.create({
        data: {
          invoiceNumber: invNum,
          tableId: tableId || null,
          orderId: orderId || null,
          periodId: period.id,
          waiterName: waiterName || auth.session.waiterName || 'Bedienung',
          deviceId: auth.session.deviceId || null,
          digitalReceiptCode,
          totalGrossCents: amountCents,
          totalNetCents,
          totalTaxCents,
          taxBase19Cents: base19,
          taxAmount19Cents: tax19,
          taxBase7Cents: base7,
          taxAmount7Cents: tax7,
          taxBase0Cents: gross0,
          paymentMethod,
          isTraining: updatedConfig.trainingMode,
        },
      });

      const receiptUrl = payment.digitalReceiptCode
        ? buildReceiptUrl(updatedConfig.baseUrl || 'http://openbon.local', payment.digitalReceiptCode)
        : null;

      const payload = { success: true, payment, digitalReceiptUrl: receiptUrl };

      if (idempotencyKey) {
        await tx.idempotencyKey.create({
          data: {
            key: idempotencyKey,
            endpoint: '/api/payments/amount-split',
            statusCode: 200,
            responseJson: JSON.stringify(payload),
          },
        });
      }

      return { isReplay: false as const, payment, updatedConfig, payload, invNum };
    });

    if (result.isReplay) {
      return NextResponse.json(result.response, {
        status: result.statusCode || 200,
        headers: { 'X-Idempotent-Replay': 'true' },
      });
    }

    const { payment, updatedConfig, payload, invNum } = result;

    await logSystemActionSafe(() => ({
      action: 'PAYMENT_SPLIT',
      category: 'SALES',
      actor: auth.session.waiterName || auth.session.role,
      details: `Betragssplit ${invNum}: ${(amountCents / 100).toFixed(2)} € (${paymentMethod})`,
      metadata: { paymentId: payment.id, orderId, tableId, amountCents },
    }));

    if (global.io) {
      global.io.emit('payment:completed', {
        paymentId: payment.id,
        orderId,
        tableId,
        amountCents,
        amount: amountCents / 100,
        partial: true,
      });
    }

    if (payment.digitalReceiptCode && updatedConfig.baseUrl) {
      pushReceiptToWebhostingAsync(
        {
          code: payment.digitalReceiptCode,
          payment,
          eventName: updatedConfig.name,
        },
        updatedConfig.baseUrl,
        updatedConfig.webhostingSyncToken
      );
    }

    return NextResponse.json(payload);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
