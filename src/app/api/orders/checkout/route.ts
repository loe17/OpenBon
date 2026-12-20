import { NextResponse } from 'next/server';
import { logSystemActionSafe } from '@/lib/action-logger';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/db';
import TicketSplitter from '@/lib/printer/ticket-splitter';
import networkSpooler from '@/lib/printer/network-spooler';
import { getEffectiveProductPrice, toCents, resolveMoneyCents } from '@/lib/pricing';
import { computeCheckout, findSplit } from '@/lib/pricing';
import { checkAndTriggerLowStockAlert } from '@/lib/low-stock-notifier';
import { validateBody, AtomicCheckoutSchema } from '@/lib/validations/schemas';
import { getOrCreateOpenPeriod } from '@/lib/register-period';
import { getPaymentLabel } from '@/lib/payment/methods';
import { generateDigitalReceiptCode, buildReceiptUrl } from '@/lib/digital-receipt';
import { pushReceiptToWebhostingAsync } from '@/lib/webhosting-push';
import { calculateTipDistribution } from '@/lib/tips';
import { deductTapVolumeForItems } from '@/lib/tap-manager';
import type { TicketData } from '@/lib/printer/types';
import { requireApiAuth } from '@/lib/api-guard';

import { assertStockUnitsAvailable, applyStockConsumption } from '@/lib/stock';
import { resolveOrderItem } from '@/lib/product-resolve';
/**
 * Atomic Checkout: legt die Bestellung UND die sofortige Vollzahlung in EINER
 * Datenbank-Transaktion an. Bricht das Netz ab, gibt es weder einen offenen Bon
 * mit Bestandsabzug ohne Zahlung noch eine Zahlung ohne Bon.
 */
export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN', 'POS_CASHIER', 'WAITER']);
  if (!auth.ok) return auth.response;

  try {
    const validation = await validateBody(req, AtomicCheckoutSchema);
    if (!validation.success) {
      return validation.response;
    }
    const body = validation.data;

    const normalizedOrderType =
      body.orderType === 'DIRECT_SALE'
        ? 'COUNTER_DIRECT'
        : body.orderType === 'VOUCHER'
        ? 'COUNTER_VOUCHER'
        : body.orderType;

    const isCounterOrKiosk =
      normalizedOrderType === 'COUNTER_VOUCHER' ||
      normalizedOrderType === 'COUNTER_DUAL' ||
      normalizedOrderType === 'COUNTER_DIRECT' ||
      normalizedOrderType === 'KIOSK';

    const idempotencyKey = req.headers.get('x-idempotency-key') || body.idempotencyKey;
    const now = new Date();

    // Kassenperiode VOR der Transaktion oeffnen (nutzt eigene Connection)
    const period = await getOrCreateOpenPeriod();

    const productIds = Array.from(new Set(body.items.map((i) => i.productId)));

    // 2. Alles atomar in EINER Transaktion: Sequenzen, aktueller Bestand, Order, Payment, Tisch
    const result = await prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const existing = await tx.idempotencyKey.findUnique({
          where: { key: String(idempotencyKey) },
        });
        if (existing) {
          return { isReplay: true, response: JSON.parse(existing.responseJson), statusCode: existing.statusCode };
        }
      }

      const products = await tx.product.findMany({
        where: { id: { in: productIds } },
        include: { stockItem: true, variants: true, options: true },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      const config = await tx.eventConfig.update({
        where: { id: 'default' },
        data: {
          orderSequence: { increment: 1 },
          ...(isCounterOrKiosk ? { tokenSequence: { increment: 1 } } : {}),
          invoiceSequence: { increment: 1 },
        },
      });

      // WICHTIG: Ueberall im System gilt "Wert VOR dem Inkrement" (siehe
      // invoiceSequence/tokenSequence sowie /api/orders). Wurde hier der Wert
      // NACH dem Inkrement verwendet, vergaben /api/orders und /api/orders/checkout
      // im Wechselbetrieb dieselbe Bestellnummer doppelt.
      const nextOrderNum = config.orderSequence - 1;
      let tokenNumber: number | null = null;
      const invoiceSeq = config.invoiceSequence - 1; // konsistent zur /api/payments-Nummerierung

      if (isCounterOrKiosk) {
        tokenNumber = config.tokenSequence - 1; // Wert VOR Inkrement = laufende Marke
      }

      // Lagerposten pruefen, bevor gebucht wird (siehe src/lib/stock.ts)
      await assertStockUnitsAvailable(tx, body.items || []);

      // Positionen vorbereiten: Preise serverseitig autoritativ berechnen
      const orderItemsData: Prisma.OrderItemUncheckedCreateWithoutOrderInput[] = [];
      for (const item of body.items) {
        const prod = productMap.get(item.productId);
        if (!prod) continue;

        if (prod.stockItem && prod.stockItem.currentQuantity < item.quantity) {
          throw new Error(`Artikel "${prod.name}" ist leider ausverkauft oder nicht mehr ausreichend verfügbar!`);
        }

        const { priceCents: effectiveBasePriceCents } = getEffectiveProductPrice(prod as any, now);

        // Untereintrag und Optionen an EINER Stelle auflösen (src/lib/product-resolve.ts):
        // Vererbung der Untereintrags-Felder, Optionen mit Anzahl, Preis serverseitig in Cent.
        const resolved = resolveOrderItem(
          {
            id: prod.id,
            name: prod.name,
            depositCents: prod.depositCents,
            taxRate: prod.taxRate,
            alternativeTicketName: (prod as any).alternativeTicketName,
            color: (prod as any).buttonColor,
            printGroupId: (prod as any).printGroupId,
            variants: (prod.variants || []).map((v: any) => ({
              id: v.id,
              name: v.name,
              priceDeltaCents: v.priceDeltaCents ?? 0,
              priceDelta: (v.priceDeltaCents ?? 0) / 100,
              alternativeTicketName: v.alternativeTicketName,
              color: v.color,
              printGroupId: v.printGroupId,
              depositCents: v.depositCents,
              taxRate: v.taxRate,
            })),
            options: (prod.options || []).map((o: any) => ({
              id: o.id,
              name: o.name,
              priceDeltaCents: o.priceDeltaCents ?? 0,
              priceDelta: (o.priceDeltaCents ?? 0) / 100,
              defaultQuantity: o.defaultQuantity,
              maxQuantity: o.maxQuantity,
            })),
          } as any,
          effectiveBasePriceCents,
          {
            variantName: item.variantName,
            selectedOptions: item.selectedOptions,
          }
        );
        const unitPriceCents = resolved.unitPriceCents;

        orderItemsData.push({
          productId: prod.id,
          productName: prod.name,
          quantity: item.quantity,
          unitPriceCents,
          depositCents: resolved.depositCents,
          taxRate: resolved.taxRate,
          variantName: resolved.variantName,
          // Normalisiert als [{name, quantity}] speichern, damit Auswertung,
          // Bondruck und Lagerabbau dieselbe Anzahl sehen.
          selectedOptions: resolved.options.length > 0 ? JSON.stringify(resolved.options) : null,
          customizationText: item.customizationText || null,
          courseNumber: Number(item.courseNumber) > 0 ? Number(item.courseNumber) : 1,
          isHold: Boolean(item.isHold),
          printStatus: item.isHold ? 'HELD' : 'PENDING',
          kdsStatus: 'PENDING',
        });

        if (prod.stockItem && !config.trainingMode) {
          const freshStock = await tx.stockItem.findUnique({ where: { id: prod.stockItem.id } });
          if (freshStock && freshStock.currentQuantity < item.quantity) {
            throw new Error(`Artikel "${prod.name}" ist leider ausverkauft oder nicht mehr ausreichend verfügbar!`);
          }
          const updatedStock = await tx.stockItem.update({
            where: { id: prod.stockItem.id },
            data: { currentQuantity: { decrement: item.quantity } },
          });

          if (updatedStock.currentQuantity <= 0 && prod.stockItem.isAutoDeactivate) {
            await tx.product.update({
              where: { id: prod.id },
              data: { status: 'INACTIVE', isSoldOut: true },
            });
          }
        }

        if (prod.trackStock && !config.trainingMode) {
          const freshProd = await tx.product.findUnique({ where: { id: prod.id }, select: { stockQuantity: true } });
          const nextStockQty = Math.max(0, (freshProd?.stockQuantity ?? 0) - item.quantity);
          await tx.product.update({
            where: { id: prod.id },
            data: {
              stockQuantity: nextStockQty,
              isSoldOut: nextStockQty === 0 ? true : prod.isSoldOut,
            },
          });
        }
      }

      if (orderItemsData.length === 0) {
        throw new Error('Keine gültigen Artikel in der Bestellung gefunden.');
      }

      let currentInvoiceSeq = config.invoiceSequence - 1;
      let invoiceNumber = `BELEG-${new Date().getFullYear()}-${String(currentInvoiceSeq).padStart(5, '0')}`;
      let existingPayment = await tx.payment.findUnique({ where: { invoiceNumber } });
      while (existingPayment) {
        currentInvoiceSeq++;
        invoiceNumber = `BELEG-${new Date().getFullYear()}-${String(currentInvoiceSeq).padStart(5, '0')}`;
        existingPayment = await tx.payment.findUnique({ where: { invoiceNumber } });
      }
      if (currentInvoiceSeq >= config.invoiceSequence) {
        await tx.eventConfig.update({
          where: { id: 'default' },
          data: { invoiceSequence: currentInvoiceSeq + 1 },
        });
      }

      let digitalReceiptCode: string | null = null;
      if (Boolean(config.enableDigitalReceipt || config.enableDigitalReceiptQr || config.enableNfc)) {
        try {
          digitalReceiptCode = generateDigitalReceiptCode(invoiceNumber);
        } catch (eBonErr) {
          console.warn('[CHECKOUT] E-Bon Generierung übersprungen:', eBonErr instanceof Error ? eBonErr.message : eBonErr);
        }
      }

      // Bestellung anlegen (Positionen inklusive)
      // Verbrauch der Lagerposten abbuchen
      await applyStockConsumption(tx, body.items || [], { isTraining: config.trainingMode });

      const createdOrder = await tx.order.create({
        data: {
          orderNumber: nextOrderNum,
          tableId: body.tableId || null,
          waiterId: null,
          waiterName: body.waiterName || 'Bonkasse',
          deviceId: body.deviceId || null,
          source: body.source,
          status: 'COMPLETED', // wird sofort voll bezahlt
          orderType: normalizedOrderType,
          tokenNumber,
          isTraining: config.trainingMode,
          items: { create: orderItemsData },
        },
        include: {
          table: true,
          items: { include: { product: true } },
        },
      });

      // Cent-genau auf Basis der autoritativen Positionen abrechnen (Cents-Felder vorrangig!)
      const checkout = computeCheckout({
        lines: createdOrder.items.map((i) => ({
          unitPriceCents: i.unitPriceCents,
          depositCents: i.depositCents,
          quantity: i.quantity,
          taxRate: i.taxRate,
        })),
        returnDepositCents: 0,
        discountCents: resolveMoneyCents(body.discountAmountCents, body.discountAmount),
        surchargeFixedCents: 0,
        surchargePercent: 0,
        tipCents: resolveMoneyCents(body.tipAmountCents, body.tipAmount),
        givenCents: resolveMoneyCents(body.givenAmountCents, body.givenAmount),
      });

      // Trinkgeld-Aufteilung nach Profil des Kassierers (falls vorhanden)
      const waiterProfile = body.waiterName
        ? await tx.waiterProfile.findFirst({
            where: { name: body.waiterName },
            include: { tipProfile: true },
          })
        : null;
      const tipDist = calculateTipDistribution(checkout.tipAmount, waiterProfile?.tipProfile);

      // Vollzahlung aller Posten verbuchen
      for (const item of createdOrder.items) {
        await tx.orderItem.update({
          where: { id: item.id },
          data: { paidQuantity: { increment: item.quantity } },
        });
      }

      const createdPayment = await tx.payment.create({
        data: {
          invoiceNumber,
          tableId: body.tableId || null,
          orderId: createdOrder.id,
          periodId: period.id,
          waiterId: waiterProfile?.id || null,
          waiterName: body.waiterName || 'Bonkasse',
          deviceId: body.deviceId || null,
          digitalReceiptCode,
          totalGrossCents: checkout.amountDueCents ?? toCents(checkout.amountDue ?? 0),
          totalNetCents: checkout.netCents ?? toCents(checkout.netTotal ?? 0),
          totalTaxCents: checkout.taxCents ?? toCents(checkout.taxTotal ?? 0),
          taxBase19Cents: findSplit(checkout.splits, 19).baseCents ?? toCents(findSplit(checkout.splits, 19).base ?? 0),
          taxAmount19Cents: findSplit(checkout.splits, 19).taxCents ?? toCents(findSplit(checkout.splits, 19).tax ?? 0),
          taxBase7Cents: findSplit(checkout.splits, 7).baseCents ?? toCents(findSplit(checkout.splits, 7).base ?? 0),
          taxAmount7Cents: findSplit(checkout.splits, 7).taxCents ?? toCents(findSplit(checkout.splits, 7).tax ?? 0),
          taxBase0Cents: findSplit(checkout.splits, 0).baseCents ?? toCents(findSplit(checkout.splits, 0).base ?? 0),
          totalDepositCents: checkout.depositCents ?? toCents(checkout.depositTotal ?? 0),
          returnDepositCents: 0,
          discountAmountCents: checkout.discountCents ?? toCents(checkout.discountAmount ?? 0),
          tipAmountCents: checkout.tipCents ?? toCents(checkout.tipAmount ?? 0),
          tipWaiterShareCents: toCents(tipDist.waiterShare ?? 0),
          tipPoolShareCents: toCents(tipDist.poolShare ?? 0),
          givenAmountCents: checkout.givenCents ?? toCents(checkout.givenAmount ?? 0),
          changeAmountCents: checkout.changeCents ?? toCents(checkout.changeAmount ?? 0),
          paymentMethod: body.paymentMethod,
          isTraining: config.trainingMode,
          items: {
            create: createdOrder.items.map((i) => ({
              orderItemId: i.id,
              productName: i.productName,
              quantity: i.quantity,
              unitPriceCents: i.unitPriceCents,
              depositCents: i.depositCents,
              taxRate: i.taxRate,
            })),
          },
        },
        include: { table: true, items: true },
      });

      // Tisch freigeben (Counter-Bons haben i. d. R. keinen Tisch)
      if (body.tableId) {
        await tx.diningTable.update({
          where: { id: body.tableId },
          data: { status: 'FREE', activeWaiterName: null },
        });
      }

      if (idempotencyKey) {
        await tx.idempotencyKey.create({
          data: {
            key: String(idempotencyKey),
            endpoint: '/api/orders/checkout',
            statusCode: 200,
            responseJson: JSON.stringify({ order: createdOrder, payment: createdPayment }),
          },
        }).catch(() => {});
      }

      return { order: createdOrder, payment: createdPayment, checkout, tipDist, tokenNumber };
    });

    if ('isReplay' in result && result.isReplay) {
      return NextResponse.json(result.response, {
        status: result.statusCode || 200,
        headers: { 'X-Idempotent-Replay': 'true' },
      });
    }

    const { order, payment, checkout, tipDist } = result as any;

    // 3. Nachgelagerte, nicht-kritische Effekte (best-effort):
    const config = await prisma.eventConfig.findUnique({ where: { id: 'default' } });

    // Low-Stock-Warnungen
    for (const item of order.items) {
      if (item.product?.trackStock) {
        const stock = await prisma.stockItem.findUnique({ where: { productId: item.productId } });
        if (stock) {
          await checkAndTriggerLowStockAlert(item.productId, stock.currentQuantity);
        }
      }
    }

    // Bon-/Wertmarken- & Kuechen-/Schankdruck je nach Ausgabe-Modus (COUNTER_DIRECT / COUNTER_VOUCHER / COUNTER_DUAL)
    try {
      const shouldPrintVoucher =
        normalizedOrderType === 'COUNTER_VOUCHER' || normalizedOrderType === 'COUNTER_DUAL';
      const shouldRouteToKitchen =
        normalizedOrderType === 'COUNTER_DUAL' ||
        normalizedOrderType === 'KIOSK' ||
        (body.source !== 'POS_CASHIER' && normalizedOrderType !== 'COUNTER_VOUCHER');

      if (shouldPrintVoucher) {
        const cashierPrinter =
          (body.targetPrinterId
            ? await prisma.printer.findUnique({ where: { id: body.targetPrinterId } })
            : null) || (await prisma.printer.findFirst({ where: { isActive: true } }));

        if (cashierPrinter && cashierPrinter.isActive) {
          const { formatWaiterLabel } = await import('@/lib/waiter-number');
          const ticketData: TicketData = {
            title:
              normalizedOrderType === 'COUNTER_DUAL'
                ? `GUTSCHEIN / ABHOLBON #${order.tokenNumber ?? order.orderNumber}`
                : `WERTMARKE #${order.tokenNumber ?? order.orderNumber}`,
            orderNumber: order.orderNumber,
            tokenNumber: order.tokenNumber ?? undefined,
            tableLabel: order.tokenNumber ? `Marke #${order.tokenNumber}` : 'Kasse',
            tableFontSize: 3,
            itemFontSize: 2,
            optionsFontSize: 1,
            template: config?.receiptTemplate || 'CLASSIC',
            waiterName: formatWaiterLabel(order.waiterName),
            createdAt: order.createdAt,
            items: order.items.map((i: any) => ({
              name: i.product?.alternativeTicketName || i.productName,
              quantity: i.quantity,
              unitPriceCents: i.unitPriceCents,
              depositCents: i.depositCents ?? 0,
              variantName: i.variantName,
              note: i.customizationText || undefined,
            })),
            isTraining: order.isTraining,
            enableTax: Boolean(config?.enableTax),
            eventName: config?.name,
            subHeader: config?.receiptSubHeader || undefined,
            customHeader: config?.receiptHeader || undefined,
          };
          const prnRes = await networkSpooler.printTicket(cashierPrinter, ticketData, {
            orderId: order.id,
            itemIds: order.items.map((i: any) => i.id),
          });
          if (global.io && prnRes.jobId) {
            global.io.emit('print:queued', { orderId: order.id, jobIds: [prnRes.jobId] });
          }
        }
      }

      if (shouldRouteToKitchen) {
        if (config?.kdsControlsPrinting) {
          await prisma.orderItem.updateMany({
            where: { orderId: order.id, printStatus: 'PENDING' },
            data: { printStatus: 'HELD' },
          });
        } else {
          const { jobIds } = await TicketSplitter.routeAndPrintOrder({
            id: order.id,
            orderNumber: order.orderNumber,
            tableLabel:
              order.tokenNumber
                ? `Abholmarke #${order.tokenNumber}`
                : order.source === 'POS_CASHIER'
                ? 'Kasse'
                : order.table?.label || 'Theke',
            waiterName: order.waiterName,
            tokenNumber: order.tokenNumber,
            isTraining: order.isTraining,
            createdAt: order.createdAt,
            items: order.items.map((i: any) => ({
              id: i.id,
              productId: i.productId,
              productName: i.productName,
              alternativeName: i.product?.alternativeTicketName,
              quantity: i.quantity,
              unitPriceCents: i.unitPriceCents,
              depositCents: i.depositCents ?? 0,
              variantName: i.variantName,
              selectedOptions: i.selectedOptions,
              customizationText: i.customizationText,
              courseNumber: i.courseNumber,
              isHold: i.isHold,
            })),
          });
          if (global.io && jobIds.length > 0) {
            global.io.emit('print:queued', { orderId: order.id, jobIds });
          }
        }
      }
    } catch (printErr) {
      console.error('[CHECKOUT] Fehler beim Bon-Druck:', printErr);
    }

    // Kassenbeleg drucken
    if (body.printReceipt) {
      const receiptPrinter =
        (body.targetPrinterId
          ? await prisma.printer.findUnique({ where: { id: body.targetPrinterId } })
          : null) || (await prisma.printer.findFirst({ where: { isActive: true } }));
      if (receiptPrinter && config) {
        const { formatWaiterLabel } = await import('@/lib/waiter-number');
        const ebReceiptUrl =
          config.enableDigitalReceiptQr && payment.digitalReceiptCode && config.baseUrl
            ? buildReceiptUrl(config.baseUrl, payment.digitalReceiptCode)
            : undefined;
        const ticketData: TicketData = {
          title: 'KASSENBELEG / QUITTUNG',
          invoiceNumber: payment.invoiceNumber,
          tableLabel: payment.table?.label || 'Direktverkauf',
          tableFontSize: config.receiptTableFontSize ?? 3,
          itemFontSize: config.receiptItemFontSize ?? 2,
          optionsFontSize: config.receiptOptionsFontSize ?? 1,
          metaFontSize: config.receiptMetaFontSize ?? 1,
          template: config.receiptTemplate || 'CLASSIC',
          waiterName: formatWaiterLabel(payment.waiterName),
          createdAt: payment.createdAt,
          items: payment.items.map((i: any) => ({
            name: i.productName,
            quantity: i.quantity,
            unitPriceCents: i.unitPriceCents,
            depositCents: i.depositCents,
            taxRate: i.taxRate,
          })),
          totalGrossCents: payment.totalGrossCents,
          totalNetCents: payment.totalNetCents,
          totalTaxCents: payment.totalTaxCents,
          totalDepositCents: payment.totalDepositCents,
          returnDepositCents: payment.returnDepositCents,
          discountCents: payment.discountAmountCents,
          tipCents: payment.tipAmountCents,
          givenCents: payment.givenAmountCents,
          changeCents: payment.changeAmountCents,
          paymentMethod: getPaymentLabel(payment.paymentMethod),
          cardAuthCode: payment.cardAuthCode,
          taxSplits: checkout.splits.filter((s: any) => (s.grossCents ?? s.gross ?? 0) > 0),
          isTraining: payment.isTraining,
          enableTax: Boolean(config.enableTax),
          eventName: config.name,
          subHeader: config.receiptSubHeader || undefined,
          customHeader: config.receiptHeader || undefined,
          addressStreet: config.addressStreet || undefined,
          addressCity: config.addressCity || undefined,
          taxNumber: config.taxNumber || undefined,
          vatId: config.vatId || undefined,
          footerText: config.receiptFooterText || undefined,
          showQr: Boolean(config.enableDigitalReceiptQr),
          qrUrl: ebReceiptUrl,
        };
        await networkSpooler.printTicket(receiptPrinter, ticketData).catch(() => undefined);
      }
    }

    // Kassenlade bei Bargeld (nur an Druckern mit angeschlossener Lade)
    if (body.paymentMethod === 'CASH' && body.openDrawer) {
      let posPrinter = null;
      if (body.targetPrinterId) {
        posPrinter = await prisma.printer.findUnique({ where: { id: body.targetPrinterId } });
      }
      if (!posPrinter) {
        posPrinter = await prisma.printer.findFirst({ where: { isActive: true, hasCashDrawer: true } });
      }
      if (posPrinter) {
        await networkSpooler.openDrawer(posPrinter).catch((err) => {
          console.warn('[CHECKOUT] Kassenladen-Impuls fehlgeschlagen:', err?.message || err);
        });
      }
    }

    // Zapfhahn-Volumen abbuchen
    await deductTapVolumeForItems(
      order.items.map((i: any) => ({ productId: i.productId, quantity: i.quantity }))
    ).catch(() => undefined);

    if (global.io) {
      global.io.emit('order:new', order);
      global.io.emit('payment:completed', payment);
      global.io.emit('stock:updated');
      global.io.emit('inventory:updated');
      global.io.emit('product:updated');
      if (body.tableId) {
        global.io.emit('table:updated', { tableId: body.tableId, status: 'FREE' });
      }
    }

    const receiptUrl =
      payment.digitalReceiptCode
        ? buildReceiptUrl(config?.baseUrl || 'http://openbon.local', payment.digitalReceiptCode)
        : null;

    if (payment.digitalReceiptCode && config?.baseUrl) {
      pushReceiptToWebhostingAsync(
        {
          code: payment.digitalReceiptCode,
          payment: {
            ...payment,
            items: (payment.items || []).map((item: any) => ({
              productName: item.productName,
              quantity: item.quantity,
              priceGrossCents: item.unitPriceCents,
              totalGrossCents: item.unitPriceCents * item.quantity,
            })),
          },
          eventName: config.name,
        },
        config.baseUrl,
        config.webhostingSyncToken
      );
    }

    await logSystemActionSafe(() => ({
      action: 'CHECKOUT_COMPLETED',
      category: 'SALES',
      actor: order.waiterName || auth.session.waiterName || auth.session.role,
      // Feldnamen laut Datenmodell: totalGrossCents / paymentMethod (siehe /api/payments).
      details: `Direktverkauf #${order.orderNumber} über ${((payment.totalGrossCents ?? 0) / 100).toFixed(2)} € (${getPaymentLabel(payment.paymentMethod)}) abgeschlossen.`,
      metadata: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        paymentId: payment.id,
        invoiceNumber: payment.invoiceNumber,
        paymentMethod: payment.paymentMethod,
        totalGrossCents: payment.totalGrossCents,
      },
    }));

    return NextResponse.json({
      ...payment,
      orderId: order.id,
      orderNumber: order.orderNumber,
      tokenNumber: order.tokenNumber,
      changeAmount: checkout.changeAmount,
      digitalReceiptUrl: receiptUrl,
      tipDistribution: tipDist,
    });
  } catch (error) {
    console.error('[CHECKOUT] Fehler beim Atomic Checkout:', error);
    const msg = error instanceof Error ? error.message : 'Fehler beim Kassiervorgang';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
