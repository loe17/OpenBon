import { NextResponse } from 'next/server';
import { logSystemActionSafe } from '@/lib/action-logger';
import prisma from '@/lib/db';
import { APP_VERSION } from '@/lib/version';
import { requireApiAuth } from '@/lib/api-guard';
import { sanitizeConfigInput, hashPlaintextConfigPins } from '@/lib/config-whitelist';
import { sanitizeConfigForAdmin } from '@/lib/config-sanitize';

function sanitizeFileSlug(name: string): string {
  return (name || 'Veranstaltung').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'Veranstaltung';
}

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const incConfig = searchParams.get('incConfig') !== '0';
    const incProducts = searchParams.get('incProducts') !== '0';
    const incWordGroups = searchParams.get('incWordGroups') !== '0';
    const incTables = searchParams.get('incTables') !== '0';
    const incPrinters = searchParams.get('incPrinters') !== '0';
    const incStock = searchParams.get('incStock') !== '0';
    const incOrders = searchParams.get('incOrders') !== '0';
    const incPayments = searchParams.get('incPayments') !== '0';

    const config = incConfig ? await prisma.eventConfig.findUnique({ where: { id: 'default' } }) : null;
    const categories = incProducts
      ? await prisma.productCategory.findMany({
          include: {
            products: {
              include: {
                variants: true,
                options: true,
                stockItem: incStock,
              },
            },
          },
        })
      : null;

    const wordGroups = incWordGroups ? await prisma.customizationWordGroup.findMany() : null;
    const tables = incTables ? await prisma.diningTable.findMany() : null;
    const printers = incPrinters ? await prisma.printer.findMany() : null;
    const printGroups = incPrinters ? await prisma.printGroup.findMany() : null;
    const stockItems = incStock ? await prisma.stockItem.findMany() : null;
    const stockUnits = incStock ? await prisma.stockUnit.findMany({ include: { consumptions: true } }) : null;
    const orders = incOrders ? await prisma.order.findMany({ include: { items: true } }) : null;
    const payments = incPayments ? await prisma.payment.findMany({ include: { items: true } }) : null;

    const safeConfig = config ? sanitizeConfigForAdmin(config as unknown as Record<string, unknown>) : null;
    const backupData = {
      system: 'OpenBon',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      eventName: config?.name || 'Veranstaltung',
      scopes: {
        config: incConfig,
        products: incProducts,
        wordGroups: incWordGroups,
        tables: incTables,
        printers: incPrinters,
        stock: incStock,
        orders: incOrders,
        payments: incPayments,
      },
      config: safeConfig,
      categories,
      wordGroups,
      tables,
      printers,
      printGroups,
      stockItems,
      stockUnits,
      orders,
      payments,
    };

    const fileName = `OpenBon_Backup_${sanitizeFileSlug(config?.name || 'Veranstaltung')}_${new Date()
      .toISOString()
      .slice(0, 10)}.json`;

    return new Response(JSON.stringify(backupData, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileName}"`,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const backupData = body.data || body;
    const restoreOptions = body.options || {
      config: true,
      products: true,
      wordGroups: true,
      tables: true,
      printers: true,
      stock: true,
      orders: true,
      payments: true,
    };

    if (!backupData.categories && !backupData.tables && !backupData.config) {
      return NextResponse.json({ error: 'Ungültige OpenBon Backup-Datei' }, { status: 400 });
    }

    let restoredOrders = 0;
    let restoredPayments = 0;
    let skippedPayments = 0;

    await prisma.$transaction(async (tx) => {
      if (restoreOptions.config && backupData.config) {
        const restoredConfig = hashPlaintextConfigPins(
          sanitizeConfigInput(backupData.config as Record<string, unknown>),
          { allowWeakInRestore: true }
        );
        await tx.eventConfig.upsert({
          where: { id: 'default' },
          update: restoredConfig,
          create: { id: 'default', ...restoredConfig },
        });
      }

      if (restoreOptions.wordGroups && Array.isArray(backupData.wordGroups)) {
        await tx.customizationWordGroup.deleteMany({});
        for (const wg of backupData.wordGroups) {
          await tx.customizationWordGroup.create({
            data: {
              id: String(wg.id),
              name: String(wg.name || 'Gruppe'),
              words: typeof wg.words === 'string' ? wg.words : JSON.stringify(wg.words || []),
              sortIndex: Number(wg.sortIndex || 0),
            },
          });
        }
      }

      // Drucker mit expliziter Feld-Whitelist (kein Mass-Assignment)
      if (restoreOptions.printers && Array.isArray(backupData.printers)) {
        for (const p of backupData.printers) {
          const printerData = {
            name: String(p.name || 'Drucker'),
            ipAddress: String(p.ipAddress || '127.0.0.1'),
            port: Number(p.port || 9100),
            paperWidth: Number(p.paperWidth || 80),
            characterSet: String(p.characterSet || 'CP858'),
            isVirtual: Boolean(p.isVirtual),
            isActive: p.isActive !== false,
            hasCashDrawer: Boolean(p.hasCashDrawer),
            connectionType: String(p.connectionType || 'NETWORK'),
            relayStation: p.relayStation ? String(p.relayStation) : null,
            rollLengthM: Number(p.rollLengthM || 80),
            calibLineMm: Number(p.calibLineMm || 3.75),
            calibFeedMm: Number(p.calibFeedMm || 15.0),
          };
          await tx.printer.upsert({
            where: { id: String(p.id) },
            update: printerData,
            create: { id: String(p.id), ...printerData },
          });
        }
      }

      if (restoreOptions.printers && Array.isArray(backupData.printGroups)) {
        for (const pg of backupData.printGroups) {
          const pgData = {
            name: String(pg.name || 'Druckgruppe'),
            printerId: pg.printerId ? String(pg.printerId) : null,
            fallbackPrinterId: pg.fallbackPrinterId ? String(pg.fallbackPrinterId) : null,
            maxItemsPerTicket: Number(pg.maxItemsPerTicket || 0),
            autoCut: pg.autoCut !== false,
          };
          await tx.printGroup.upsert({
            where: { id: String(pg.id) },
            update: pgData,
            create: { id: String(pg.id), ...pgData },
          });
        }
      }

      if (restoreOptions.products && Array.isArray(backupData.categories)) {
        for (const cat of backupData.categories) {
          await tx.productCategory.upsert({
            where: { id: String(cat.id) },
            update: {
              name: String(cat.name),
              sortIndex: Number(cat.sortIndex || 0),
              color: cat.color || '#3b82f6',
              icon: cat.icon || 'Utensils',
            },
            create: {
              id: String(cat.id),
              name: String(cat.name),
              sortIndex: Number(cat.sortIndex || 0),
              color: cat.color || '#3b82f6',
              icon: cat.icon || 'Utensils',
            },
          });

          if (Array.isArray(cat.products)) {
            for (const prod of cat.products) {
              const prodData = {
                name: String(prod.name),
                alternativeTicketName: prod.alternativeTicketName || null,
                priceCents: Number(prod.priceCents ?? Math.round((prod.price ?? 0) * 100)),
                depositCents: Number(prod.depositCents ?? Math.round((prod.deposit ?? 0) * 100)),
                taxRate: Number(prod.taxRate ?? 19),
                buttonColor: prod.buttonColor || '#3b82f6',
                status: String(prod.status || 'ACTIVE'),
                sortIndex: Number(prod.sortIndex || 0),
                categoryId: String(cat.id),
                printGroupId: prod.printGroupId ? String(prod.printGroupId) : null,
                hasAgeRestriction: Boolean(prod.hasAgeRestriction),
                minAge: prod.minAge ? Number(prod.minAge) : null,
                allergens: typeof prod.allergens === 'string' ? prod.allergens : JSON.stringify(prod.allergens || []),
                additives: typeof prod.additives === 'string' ? prod.additives : JSON.stringify(prod.additives || []),
                trackStock: Boolean(prod.trackStock),
                stockQuantity: Number(prod.stockQuantity ?? 0),
              };
              await tx.product.upsert({
                where: { id: String(prod.id) },
                update: prodData,
                create: { id: String(prod.id), ...prodData },
              });

              if (Array.isArray(prod.variants)) {
                for (const v of prod.variants) {
                  const vData = {
                    productId: String(prod.id),
                    name: String(v.name),
                    priceDeltaCents: Number(v.priceDeltaCents ?? Math.round((v.priceDelta ?? 0) * 100)),
                    isSoldOut: Boolean(v.isSoldOut),
                    sortIndex: Number(v.sortIndex || 0),
                    alternativeTicketName: v.alternativeTicketName || null,
                    color: v.color || null,
                    depositCents: v.depositCents !== undefined && v.depositCents !== null ? Number(v.depositCents) : null,
                    taxRate: v.taxRate !== undefined && v.taxRate !== null ? Number(v.taxRate) : null,
                  };
                  await tx.productVariant.upsert({
                    where: { id: String(v.id) },
                    update: vData,
                    create: { id: String(v.id), ...vData },
                  });
                }
              }

              if (Array.isArray(prod.options)) {
                for (const o of prod.options) {
                  const oData = {
                    productId: String(prod.id),
                    name: String(o.name),
                    priceDeltaCents: Number(o.priceDeltaCents ?? Math.round((o.priceDelta ?? 0) * 100)),
                    sortIndex: Number(o.sortIndex || 0),
                    defaultQuantity: Number(o.defaultQuantity || 0),
                    maxQuantity: Number(o.maxQuantity || 1),
                  };
                  await tx.productOption.upsert({
                    where: { id: String(o.id) },
                    update: oData,
                    create: { id: String(o.id), ...oData },
                  });
                }
              }
            }
          }
        }
      }

      if (restoreOptions.stock && Array.isArray(backupData.stockItems)) {
        for (const s of backupData.stockItems) {
          await tx.stockItem
            .upsert({
              where: { productId: String(s.productId) },
              update: {
                initialQuantity: Number(s.initialQuantity ?? 0),
                currentQuantity: Number(s.currentQuantity ?? 0),
                alertThreshold: Number(s.alertThreshold ?? 10),
                isAutoDeactivate: s.isAutoDeactivate !== false,
              },
              create: {
                productId: String(s.productId),
                initialQuantity: Number(s.initialQuantity ?? 0),
                currentQuantity: Number(s.currentQuantity ?? 0),
                alertThreshold: Number(s.alertThreshold ?? 10),
                isAutoDeactivate: s.isAutoDeactivate !== false,
              },
            })
            .catch(() => {});
        }
      }

      if (restoreOptions.tables && Array.isArray(backupData.tables)) {
        for (const t of backupData.tables) {
          await tx.diningTable.upsert({
            where: { id: String(t.id) },
            update: {
              tableNumber: Number(t.tableNumber),
              label: String(t.label),
              section: String(t.section || 'Hauptbereich'),
              gridX: Number(t.gridX || 0),
              gridY: Number(t.gridY || 0),
              status: String(t.status || 'FREE'),
            },
            create: {
              id: String(t.id),
              tableNumber: Number(t.tableNumber),
              label: String(t.label),
              section: String(t.section || 'Hauptbereich'),
              gridX: Number(t.gridX || 0),
              gridY: Number(t.gridY || 0),
              status: String(t.status || 'FREE'),
            },
          });
        }
      }

      if (restoreOptions.orders && Array.isArray(backupData.orders)) {
        for (const ord of backupData.orders) {
          await tx.order.upsert({
            where: { id: String(ord.id) },
            update: { status: String(ord.status || 'OPEN') },
            create: {
              id: String(ord.id),
              orderNumber: Number(ord.orderNumber || 1),
              tableId: ord.tableId || null,
              waiterName: String(ord.waiterName || 'Bedienung'),
              deviceId: ord.deviceId || null,
              status: String(ord.status || 'OPEN'),
              orderType: String(ord.orderType || 'TABLE'),
              tokenNumber: ord.tokenNumber ?? null,
              isTraining: Boolean(ord.isTraining),
              createdAt: new Date(ord.createdAt),
              items: Array.isArray(ord.items)
                ? {
                    create: ord.items.map((i: Record<string, unknown>) => ({
                      productId: String(i.productId || ''),
                      productName: String(i.productName || ''),
                      quantity: Number(i.quantity || 1),
                      unitPriceCents: Number(i.unitPriceCents ?? 0),
                      depositCents: Number(i.depositCents ?? 0),
                      taxRate: Number(i.taxRate ?? 19),
                      variantName: i.variantName ? String(i.variantName) : null,
                      selectedOptions: i.selectedOptions ? String(i.selectedOptions) : null,
                      customizationText: i.customizationText ? String(i.customizationText) : null,
                    })),
                  }
                : undefined,
            },
          });
          restoredOrders++;
        }
      }

      if (restoreOptions.payments && Array.isArray(backupData.payments)) {
        for (const pay of backupData.payments) {
          try {
            await tx.payment.upsert({
              where: { id: String(pay.id) },
              update: {},
              create: {
                id: String(pay.id),
                invoiceNumber: String(pay.invoiceNumber),
                tableId: pay.tableId || null,
                orderId: pay.orderId || null,
                waiterName: String(pay.waiterName || 'Kasse'),
                totalGrossCents: Number(pay.totalGrossCents ?? 0),
                totalNetCents: Number(pay.totalNetCents ?? 0),
                totalTaxCents: Number(pay.totalTaxCents ?? 0),
                taxBase19Cents: Number(pay.taxBase19Cents ?? 0),
                taxAmount19Cents: Number(pay.taxAmount19Cents ?? 0),
                taxBase7Cents: Number(pay.taxBase7Cents ?? 0),
                taxAmount7Cents: Number(pay.taxAmount7Cents ?? 0),
                taxBase0Cents: Number(pay.taxBase0Cents ?? 0),
                totalDepositCents: Number(pay.totalDepositCents ?? 0),
                returnDepositCents: Number(pay.returnDepositCents ?? 0),
                discountAmountCents: Number(pay.discountAmountCents ?? 0),
                tipAmountCents: Number(pay.tipAmountCents ?? 0),
                paymentMethod: String(pay.paymentMethod || 'CASH'),
                isTraining: Boolean(pay.isTraining),
                isRefund: Boolean(pay.isRefund),
                createdAt: new Date(pay.createdAt),
                items: Array.isArray(pay.items)
                  ? {
                      create: pay.items.map((i: Record<string, unknown>) => ({
                        productName: String(i.productName || ''),
                        quantity: Number(i.quantity || 1),
                        unitPriceCents: Number(i.unitPriceCents ?? 0),
                        depositCents: Number(i.depositCents ?? 0),
                        taxRate: Number(i.taxRate ?? 19),
                      })),
                    }
                  : undefined,
              },
            });
            restoredPayments++;
          } catch {
            skippedPayments++;
          }
        }
      }
    });

    await logSystemActionSafe(() => ({
      action: 'BACKUP_CREATED',
      category: 'SYSTEM',
      actor: auth.session.waiterName || auth.session.role,
      details: `Datensicherung wiederhergestellt (Orders: ${restoredOrders}, Payments: ${restoredPayments}, übersprungen: ${skippedPayments}).`,
    }));

    return NextResponse.json({
      success: true,
      message: `Ausgewählte Backup-Bereiche wiederhergestellt (Orders: ${restoredOrders}, Payments: ${restoredPayments}, übersprungen: ${skippedPayments}).`,
      restoredOrders,
      restoredPayments,
      skippedPayments,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
