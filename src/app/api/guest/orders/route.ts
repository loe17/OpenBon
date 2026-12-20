import { NextRequest, NextResponse } from 'next/server';
import { logSystemActionSafe } from '@/lib/action-logger';
import prisma from '@/lib/db';
import { checkAndTriggerLowStockAlert } from '@/lib/low-stock-notifier';
import TicketSplitter from '@/lib/printer/ticket-splitter';
import { getEffectiveProductPrice } from '@/lib/pricing';
import { assertStockUnitsAvailable, applyStockConsumption } from '@/lib/stock';
import { resolveOrderItem } from '@/lib/product-resolve';

export async function POST(req: NextRequest) {
  try {
    const { checkSimpleRateLimit, registerSimpleAttempt, getClientKey } = await import(
      '@/lib/rate-limiter'
    );
    const rlKey = getClientKey(req, 'guest-orders');
    const rl = checkSimpleRateLimit(rlKey, 20, 60 * 1000, 5 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Zu viele Gastbestellungen. Bitte kurz warten.' },
        { status: 429 }
      );
    }
    registerSimpleAttempt(rlKey);

    const body = await req.json();
    const { tableNumber, qrToken, items, guestNote } = body;

    if (!tableNumber || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'Ungültige Bestelldaten' }, { status: 400 });
    }

    if (items.length > 20) {
      return NextResponse.json(
        { error: 'Maximal 20 Positionen pro Gastbestellung zulässig.' },
        { status: 400 }
      );
    }
    const cleanGuestNote =
      typeof guestNote === 'string' ? guestNote.slice(0, 280).replace(/[<>"']/g, '') : null;

    const table = await prisma.diningTable.findUnique({
      where: { tableNumber: parseInt(String(tableNumber), 10) },
    });

    if (!table || !table.isActive) {
      return NextResponse.json({ error: 'Tisch nicht gefunden oder inaktiv' }, { status: 404 });
    }

    const config = await prisma.eventConfig.findUnique({
      where: { id: 'default' },
    });

    if (config && !config.enableGuestSelfOrder) {
      return NextResponse.json(
        { error: 'Gäste-Selbstbestellung ist derzeit deaktiviert' },
        { status: 403 }
      );
    }

    if (table.qrToken) {
      if (!qrToken || table.qrToken !== qrToken) {
        return NextResponse.json(
          {
            error:
              'Ungültiger, fehlender oder abgelaufener QR-Code. Bitte scannen Sie den QR-Code am Tisch erneut.',
          },
          { status: 403 }
        );
      }
    }

    const now = new Date();
    const touchedStockUpdates: Array<{ productId: string; newQuantity: number }> = [];

    const { order } = await prisma.$transaction(async (tx) => {
      const updatedConfig = await tx.eventConfig.update({
        where: { id: 'default' },
        data: { orderSequence: { increment: 1 } },
      });

      await assertStockUnitsAvailable(tx, items);

      const itemsToCreate: Array<{
        productId: string;
        productName: string;
        quantity: number;
        unitPriceCents: number;
        depositCents: number;
        taxRate: number;
        variantName: string | null;
        selectedOptions: string | null;
        customizationText: string | null;
        courseNumber: number;
        isHold: boolean;
        printStatus: string;
        kdsStatus: string;
      }> = [];

      for (const item of items) {
        const product = await tx.product.findUnique({
          where: { id: String(item.productId || '') },
          include: { stockItem: true, variants: true, options: true },
        });

        if (!product || product.status === 'HIDDEN' || product.isSoldOut) continue;

        const qty = Math.max(1, Math.min(10, parseInt(String(item.quantity), 10) || 1));
        const { priceCents: effectiveBasePriceCents } = getEffectiveProductPrice(
          {
            priceCents: product.priceCents,
            happyHourPriceCents: product.happyHourPriceCents,
            happyHourStart: product.happyHourStart,
            happyHourEnd: product.happyHourEnd,
            happyHourDays: product.happyHourDays,
            happyHourRules: product.happyHourRules,
          },
          now
        );

        // Serverseitige Aufloesung von Varianten- & Optionen-Aufpreisen
        const resolved = resolveOrderItem(
          {
            id: product.id,
            name: product.name,
            depositCents: product.depositCents,
            taxRate: product.taxRate,
            alternativeTicketName: product.alternativeTicketName,
            color: product.buttonColor,
            printGroupId: product.printGroupId,
            variants: product.variants.map((v) => ({
              id: v.id,
              name: v.name,
              priceDeltaCents: v.priceDeltaCents ?? 0,
              alternativeTicketName: v.alternativeTicketName,
              color: v.color,
              printGroupId: v.printGroupId,
              depositCents: v.depositCents,
              taxRate: v.taxRate,
            })),
            options: product.options.map((o) => ({
              id: o.id,
              name: o.name,
              priceDeltaCents: o.priceDeltaCents ?? 0,
              defaultQuantity: o.defaultQuantity,
              maxQuantity: o.maxQuantity,
            })),
          },
          effectiveBasePriceCents,
          {
            variantId: item.variantId,
            variantName: item.variantName,
            selectedOptions: item.selectedOptions,
          }
        );

        // Atomarer Bestandsabzug innerhalb der Transaktion (StockItem + Product.stockQuantity)
        if (!updatedConfig.trainingMode) {
          if (product.stockItem) {
            if (product.stockItem.currentQuantity < qty) {
              throw new Error(
                `Artikel "${product.name}" ist leider ausverkauft oder nicht in ausreichender Menge verfügbar.`
              );
            }
            const updatedStock = await tx.stockItem.update({
              where: { id: product.stockItem.id },
              data: { currentQuantity: { decrement: qty } },
            });
            if (updatedStock.currentQuantity <= 0 && product.stockItem.isAutoDeactivate) {
              await tx.product.update({
                where: { id: product.id },
                data: { isSoldOut: true },
              });
            }
            touchedStockUpdates.push({ productId: product.id, newQuantity: updatedStock.currentQuantity });
          }

          if (product.trackStock) {
            if (product.stockQuantity < qty && !product.stockItem) {
              throw new Error(
                `Artikel "${product.name}" ist leider ausverkauft oder nicht in ausreichender Menge verfügbar.`
              );
            }
            const newQty = Math.max(0, product.stockQuantity - qty);
            await tx.product.update({
              where: { id: product.id },
              data: {
                stockQuantity: newQty,
                isSoldOut: newQty === 0 ? true : product.isSoldOut,
              },
            });
            touchedStockUpdates.push({ productId: product.id, newQuantity: newQty });
          }
        }

        const customText =
          (typeof item.customizationText === 'string'
            ? item.customizationText.slice(0, 200).replace(/[<>"']/g, '')
            : null) ||
          (typeof item.note === 'string'
            ? item.note.slice(0, 200).replace(/[<>"']/g, '')
            : null) ||
          cleanGuestNote ||
          null;

        itemsToCreate.push({
          productId: product.id,
          productName: product.name,
          quantity: qty,
          unitPriceCents: resolved.unitPriceCents,
          depositCents: resolved.depositCents,
          taxRate: resolved.taxRate,
          variantName: resolved.variantName,
          selectedOptions: resolved.options.length > 0 ? JSON.stringify(resolved.options) : null,
          customizationText: customText,
          courseNumber: Number(item.courseNumber) > 0 ? Number(item.courseNumber) : 1,
          isHold: false,
          printStatus: updatedConfig.kdsControlsPrinting ? 'HELD' : 'PENDING',
          kdsStatus: 'PENDING',
        });
      }

      if (itemsToCreate.length === 0) {
        throw new Error('Keine bestellbaren Artikel im Warenkorb.');
      }

      await applyStockConsumption(tx, items, { isTraining: updatedConfig.trainingMode });

      const createdOrder = await tx.order.create({
        data: {
          orderNumber: updatedConfig.orderSequence - 1,
          tableId: table.id,
          waiterName: `Gast (Tisch ${table.tableNumber})`,
          source: 'GUEST_QR',
          status: 'OPEN',
          orderType: 'TABLE',
          isTraining: updatedConfig.trainingMode,
          items: {
            create: itemsToCreate,
          },
        },
        include: { items: true, table: true },
      });

      await tx.diningTable.update({
        where: { id: table.id },
        data: { status: 'OCCUPIED' },
      });

      return { order: createdOrder };
    });

    for (const upd of touchedStockUpdates) {
      checkAndTriggerLowStockAlert(upd.productId, upd.newQuantity).catch(() => {});
    }

    if (!config?.kdsControlsPrinting) {
      try {
        const { jobIds } = await TicketSplitter.routeAndPrintOrder({
          id: order.id,
          orderNumber: order.orderNumber,
          tableLabel: table.label || `Tisch ${table.tableNumber}`,
          waiterName: order.waiterName,
          isTraining: order.isTraining,
          createdAt: order.createdAt,
          items: order.items.map((i) => ({
            id: i.id,
            productName: i.productName,
            quantity: i.quantity,
            unitPriceCents: i.unitPriceCents,
            depositCents: i.depositCents ?? 0,
            variantName: i.variantName ?? undefined,
            selectedOptions: i.selectedOptions ?? undefined,
            customizationText: i.customizationText ?? undefined,
            productId: i.productId,
            courseNumber: i.courseNumber,
            isHold: i.isHold,
          })),
        });
        if (global.io && jobIds.length > 0) {
          global.io.emit('print:queued', { orderId: order.id, jobIds });
        }
      } catch {}
    }

    if (global.io) {
      global.io.emit('order:new', order);
      global.io.emit('order:created', order);
      global.io.emit('table:updated', { tableId: table.id, status: 'OCCUPIED' });
    }

    await logSystemActionSafe(() => ({
      action: 'GUEST_ORDER_CREATED',
      category: 'ORDERS',
      actor: order.waiterName || 'Gast (QR am Tisch)',
      details: `Gast-Bestellung #${order.orderNumber} über QR an Tisch ${table.tableNumber} erfasst.`,
    }));

    return NextResponse.json({
      success: true,
      orderId: order.id,
      orderNumber: order.orderNumber,
      message: 'Bestellung erfolgreich an die Küche übermittelt!',
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Fehler beim Aufgeben der Gastbestellung' },
      { status: 500 }
    );
  }
}
