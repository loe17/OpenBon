import { NextResponse } from 'next/server';
import { logSystemActionSafe } from '@/lib/action-logger';
import prisma from '@/lib/db';
import TicketSplitter from '@/lib/printer/ticket-splitter';
import { computeTaxBreakdown } from '@/lib/pricing';
import { VOID_REASONS } from '@/types/domain';
import { requireApiAuth } from '@/lib/api-guard';
import { verifyPinHash } from '@/lib/auth-pin';
import { cancelDelayedPrint, isDelayedPrintPending } from '@/lib/order-delay-manager';

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireApiAuth(req, ['ADMIN', 'POS_CASHIER', 'WAITER']);
  if (!auth.ok) return auth.response;
  const { checkSimpleRateLimit, registerSimpleAttempt, getClientKey } = await import('@/lib/rate-limiter');
  const rlKey = getClientKey(req, `void:${auth.session.waiterName || auth.session.role}`);
  const rl = checkSimpleRateLimit(rlKey, 10, 10 * 60 * 1000, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Zu viele Storno-Versuche. Bitte in ${rl.remainingSeconds}s erneut versuchen.` },
      { status: 429 }
    );
  }

  try {
    const body = (await req.json()) as {
      pin?: string;
      reason?: string;
      cancelledBy?: string;
      itemIds?: string[];
      markAsUnpaid?: boolean;
    };

    const config = await prisma.eventConfig.findUnique({ where: { id: 'default' } });
    if (!config) {
      return NextResponse.json({ error: 'Keine Konfiguration gefunden' }, { status: 500 });
    }

    const order = await prisma.order.findUnique({
      where: { id: params.id },
      include: { items: true, table: true },
    });
    if (!order) {
      return NextResponse.json({ error: 'Bestellung nicht gefunden' }, { status: 404 });
    }

    const delaySeconds = config.enableOrderPrintDelay ? (config.orderPrintDelaySeconds || 60) : 0;
    const ageMs = Date.now() - new Date(order.createdAt).getTime();
    const isWithinDelayWindow =
      delaySeconds > 0 &&
      (isDelayedPrintPending(order.id) || ageMs <= delaySeconds * 1000 + 4000);

    // Berechtigungsprüfung:
    // 1. Innerhalb des Storno-Zeitfensters darf die angemeldete Bedienung stornieren.
    // 2. Außerhalb muss Admin-Rolle aktiv sein oder eine gültige Admin-PIN eingegeben werden.
    if (!isWithinDelayWindow && auth.session.role !== 'ADMIN') {
      const pin = (body.pin || '').trim();
      let pinValid = false;
      if (pin) {
        if (config.adminPin && (await verifyPinHash(pin, config.adminPin))) {
          pinValid = true;
        } else {
          const adminStaff = await prisma.staff.findFirst({ where: { role: 'ADMIN', isActive: true } });
          if (adminStaff && (await verifyPinHash(pin, adminStaff.pinHash))) {
            pinValid = true;
          }
        }
      }
      if (!pinValid) {
        // Fehlversuch konsequent im Rate-Limiter zaehlen (schliesst PIN-Brute-Force-Orakel!)
        registerSimpleAttempt(rlKey, 10 * 60 * 1000);
        return NextResponse.json(
          { error: 'Diese Aktion erfordert die Rolle ADMIN oder eine gültige Admin-PIN (Storno-Zeitfenster abgelaufen).' },
          { status: 403 }
        );
      }
    }

    const reason = (body.reason || (isWithinDelayWindow ? 'Fehleingabe (vor Bondruck)' : '')).trim();
    if (!reason) {
      return NextResponse.json(
        { error: 'Ein Stornogrund ist zwingend erforderlich.', allowedReasons: VOID_REASONS },
        { status: 400 }
      );
    }

    const cancelledBy = body.cancelledBy || auth.session.waiterName || auth.session.role || 'Leitung';
    const now = new Date();

    // 3. Positionen atomar innerhalb der Transaktion pruefen, stornieren, erstatten & Bestand zurueckbuchen
    const txOut = await prisma.$transaction(async (tx) => {
      const freshOrder = await tx.order.findUnique({
        where: { id: params.id },
        include: { items: true, table: true },
      });
      if (!freshOrder) {
        return { error: 'Bestellung nicht gefunden', status: 404 as const };
      }
      const freshTargetItems = freshOrder.items.filter((i) => {
        if (i.isCancelled) return false;
        if (body.itemIds && body.itemIds.length > 0) return body.itemIds.includes(i.id);
        return true;
      });
      if (freshTargetItems.length === 0) {
        return { error: 'Keine stornierbaren Positionen gefunden (bereits storniert).', status: 409 as const };
      }

      const freshAlreadyPaid = freshTargetItems.filter((i) => i.paidQuantity > 0);
      if (freshAlreadyPaid.length > 0 && !isWithinDelayWindow && auth.session.role !== 'ADMIN') {
        return {
          error:
            'Bereits kassierte Positionen können nach Ablauf des Storno-Zeitfensters nicht mehr storniert werden.',
          status: 409 as const,
          paidItems: freshAlreadyPaid.map((i) => i.productName),
        };
      }

      let txRefundGrossCents = 0;
      for (const item of freshAlreadyPaid) {
        const qty = Math.min(item.paidQuantity, item.quantity);
        txRefundGrossCents += (item.unitPriceCents + (item.depositCents || 0)) * qty;
      }

      for (const item of freshTargetItems) {
        await tx.orderItem.update({
          where: { id: item.id },
          data: {
            isCancelled: true,
            cancellationReason: reason,
            cancelledBy,
            cancelledAt: now,
            paidQuantity: 0,
            kdsStatus: 'COMPLETED',
            kdsCompletedAt: now,
          },
        });

        // Bestand sauber auf StockItem UND Product.stockQuantity zurueckbuchen
        const product = await tx.product.findUnique({
          where: { id: item.productId },
          include: { stockItem: true },
        });
        if (product?.stockItem && !freshOrder.isTraining) {
          const updatedStock = await tx.stockItem.update({
            where: { id: product.stockItem.id },
            data: { currentQuantity: { increment: item.quantity } },
          });
          if (updatedStock.currentQuantity > 0) {
            await tx.product.update({
              where: { id: product.id },
              data: {
                isSoldOut: false,
                status: product.status === 'INACTIVE' ? 'ACTIVE' : product.status,
              },
            });
          }
        }
        if (product?.trackStock && !freshOrder.isTraining) {
          await tx.product.update({
            where: { id: product.id },
            data: {
              stockQuantity: { increment: item.quantity },
              isSoldOut: false,
            },
          });
        }
      }

      let txRefundPaymentId: string | null = null;
      if (txRefundGrossCents > 0) {
        const originalPayment = await tx.payment.findFirst({
          where: { orderId: freshOrder.id, isCancelled: false, isRefund: false },
          orderBy: { createdAt: 'desc' },
        });
        const currentConfig = await tx.eventConfig.update({
          where: { id: 'default' },
          data: { invoiceSequence: { increment: 1 } },
        });
        const seq = currentConfig.invoiceSequence - 1;
        const invNum = `ERSTATTUNG-${now.getFullYear()}-${String(seq).padStart(5, '0')}`;

        // Exakte Steueraufteilung nach tatsaechlichen Artikel-Steuersaetzen (7% / 19% / 0%)
        const refundBreakdown = computeTaxBreakdown(
          freshAlreadyPaid.map((i) => ({
            unitPriceCents: i.unitPriceCents,
            depositCents: i.depositCents || 0,
            quantity: Math.min(i.paidQuantity, i.quantity),
            taxRate: i.taxRate,
          }))
        );
        const s19 = refundBreakdown.splits.find((s) => s.rate === 19);
        const s7 = refundBreakdown.splits.find((s) => s.rate === 7);
        const s0 = refundBreakdown.splits.find((s) => s.rate === 0);

        const refund = await tx.payment.create({
          data: {
            invoiceNumber: invNum,
            tableId: freshOrder.tableId,
            orderId: freshOrder.id,
            periodId: originalPayment?.periodId ?? null,
            waiterName: freshOrder.waiterName,
            totalGrossCents: -txRefundGrossCents,
            totalNetCents: -refundBreakdown.netCents,
            totalTaxCents: -refundBreakdown.taxCents,
            taxBase19Cents: -(s19?.baseCents ?? 0),
            taxAmount19Cents: -(s19?.taxCents ?? 0),
            taxBase7Cents: -(s7?.baseCents ?? 0),
            taxAmount7Cents: -(s7?.taxCents ?? 0),
            taxBase0Cents: -(s0?.baseCents ?? 0),
            paymentMethod: 'CASH_REFUND',
            isTraining: freshOrder.isTraining,
            isRefund: true,
            refundOfPaymentId: originalPayment?.id || null,
            refundReason: reason,
            refundedBy: cancelledBy,
            nonPaidReason: `Storno nach Zahlung: ${reason}`,
            items: {
              create: freshAlreadyPaid.map((i) => ({
                orderItemId: i.id,
                productName: `STORNO: ${i.productName}`,
                quantity: Math.min(i.paidQuantity, i.quantity),
                unitPriceCents: -i.unitPriceCents,
                depositCents: -(i.depositCents || 0),
                taxRate: i.taxRate,
              })),
            },
          },
        });
        txRefundPaymentId = refund.id;
      }

      const remaining = await tx.orderItem.count({
        where: { orderId: freshOrder.id, isCancelled: false },
      });
      if (remaining === 0) {
        await tx.order.update({
          where: { id: freshOrder.id },
          data: { status: 'CANCELLED' },
        });
        if (freshOrder.tableId) {
          const openOnTable = await tx.orderItem.count({
            where: {
              isCancelled: false,
              order: {
                tableId: freshOrder.tableId,
                status: { in: ['OPEN', 'IN_PREPARATION', 'READY'] },
              },
            },
          });
          if (openOnTable === 0) {
            await tx.diningTable.update({
              where: { id: freshOrder.tableId },
              data: { status: 'FREE', activeWaiterName: null },
            });
          }
        }
      }

      return {
        targetItems: freshTargetItems,
        refundGrossCents: txRefundGrossCents,
        refundPaymentId: txRefundPaymentId,
      };
    });

    if ('error' in txOut) {
      return NextResponse.json(
        { error: txOut.error, ...('paidItems' in txOut ? { paidItems: txOut.paidItems } : {}) },
        { status: txOut.status }
      );
    }

    const { targetItems, refundGrossCents, refundPaymentId } = txOut;

    // 4. Storno-Bon in der Kueche / am Ausschank drucken
    // WICHTIG: Wenn die Bestellung innerhalb des Storno-Zeitfensters storniert wurde,
    // ist die Bestellung physisch noch gar nicht gedruckt worden! Daher kein Storno-Bon nötig.
    let ticketsGenerated = 0;
    if (!isWithinDelayWindow) {
      try {
        const result = await TicketSplitter.printVoidTickets({
          orderNumber: order.orderNumber,
          orderId: order.id,
          tableLabel: order.table?.label ?? (order.tokenNumber ? `Abholmarke #${order.tokenNumber}` : 'Theke'),
          waiterName: order.waiterName,
          cancelledBy,
          reason,
          isTraining: order.isTraining,
          items: targetItems.map((i) => ({
            productId: i.productId,
            productName: i.productName,
            quantity: i.quantity,
            variantName: i.variantName,
          })),
        });
        ticketsGenerated = result.ticketsGenerated;
      } catch (printErr) {
        console.error('Storno-Bon konnte nicht gedruckt werden:', printErr);
      }
    } else {
      // Wurden alle verbleibenden Positionen storniert, den ausstehenden Druck komplett abbrechen
      const remainingCount = order.items.filter((i) => !i.isCancelled && !targetItems.some((t) => t.id === i.id)).length;
      if (remainingCount === 0) {
        cancelDelayedPrint(order.id);
      }
    }

    // 5. Optional als "Nicht bezahlt" fuer Buchhaltung / Schwundstatistik buchen
    let unpaidPaymentId: string | null = null;
    if (body.markAsUnpaid) {
      const grossValueCents = targetItems.reduce((sum, i) => sum + (Number(i.unitPriceCents) + Number(i.depositCents || 0)) * Number(i.quantity), 0);
      const openPeriod = await prisma.registerPeriod.findFirst({ where: { status: 'OPEN' } });

      const unpaid = await prisma.$transaction(async (tx) => {
        const currentConfig = await tx.eventConfig.update({
          where: { id: 'default' },
          data: { invoiceSequence: { increment: 1 } },
        });
        const seq = currentConfig.invoiceSequence - 1;
        const invNum = `STORNO-${new Date().getFullYear()}-${String(seq).padStart(5, '0')}`;

        return tx.payment.create({
          data: {
            invoiceNumber: invNum,
            tableId: order.tableId,
            orderId: order.id,
            periodId: openPeriod?.id || null,
            waiterName: order.waiterName,
            totalGrossCents: grossValueCents,
            totalNetCents: Math.round(grossValueCents / 1.19),
            totalTaxCents: grossValueCents - Math.round(grossValueCents / 1.19),
            paymentMethod: 'NON_PAID_COMPLAINT',
            nonPaidReason: `Storno: ${reason}`,
            isCancelled: true,
            cancellationReason: reason,
            items: {
              create: targetItems.map((i) => ({
                orderItemId: i.id,
                productName: i.productName,
                quantity: i.quantity,
                unitPriceCents: i.unitPriceCents,
                depositCents: i.depositCents,
              })),
            },
          },
        });
      });
      unpaidPaymentId = unpaid.id;
    }

    if (global.io) {
      global.io.emit('order:voided', {
        orderId: order.id,
        itemIds: targetItems.map((i) => i.id),
        reason,
        cancelledBy,
        refundGrossCents,
      });
      if (refundGrossCents > 0) {
        global.io.emit('payment:refunded', { orderId: order.id, refundGrossCents });
        global.io.emit('payment:completed');
      }
      if (order.tableId) {
        global.io.emit('table:updated', { tableId: order.tableId });
      }
    }

    // Stornos sind der kritischste Vorgang einer Kasse - luecklose Protokollierung.
    await logSystemActionSafe(() => ({
      action: 'ORDER_VOIDED',
      category: 'ORDERS',
      actor: cancelledBy || 'Unbekannt',
      details: `Storno an Bestellung #${order.orderNumber}: ${targetItems.length} Position(en), Grund: ${reason}${refundGrossCents > 0 ? `, Bar-Erstattung: ${(refundGrossCents / 100).toFixed(2)} €` : ''}`,
      metadata: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        itemIds: targetItems.map((i) => i.id),
        reason,
        cancelledBy,
        refundGrossCents,
        refundPaymentId,
        unpaidPaymentId,
      },
    }));

    return NextResponse.json({
      success: true,
      voidedItems: targetItems.length,
      refundGrossCents,
      refundAmount: refundGrossCents / 100,
      refundPaymentId,
      ticketsGenerated,
      unpaidPaymentId,
      reason,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler';
    console.error('Storno fehlgeschlagen:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
