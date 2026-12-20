import { NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { logSystemActionSafe } from '@/lib/action-logger';
import { requireApiAuth } from '@/lib/api-guard';
import networkSpooler from '@/lib/printer/network-spooler';
import { EscPosBuilder } from '@/lib/printer/escpos-builder';

/**
 * Schliesst die Schicht einer Bedienung ab.
 *
 * Nur fuer Administratoren: Die Abrechnung entscheidet ueber Bargeldabgabe und
 * Trinkgeldverteilung. Frueher konnte jede Station diesen Aufruf ausloesen -
 * eine Bedienung haette ihre eigene Schicht abrechnen koennen.
 */
export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const {
      waiterName,
      waiterId,
      totalGross,
      cashGross,
      tips,
      handoverAmount,
      notes,
      // Neu: Kassensturz-Werte und Beleg-Ausgabe
      cashExpected,
      cashCounted,
      tipWaiterShare,
      tipPoolShare,
      tipProfileName,
      byMethod,
      transactionCount,
      printReceipt,
      printerId,
      // Neu: Abrechnungskorrektur & Beleg-Details
      isCorrection,
      printDetails,
      printItemsSold,
      printOrders,
      itemsSold,
      itemsCancelled,
      orders,
    } = body;

    if (!waiterName && !waiterId) {
      return NextResponse.json({ error: 'Bedienungsname oder ID erforderlich' }, { status: 400 });
    }

    const name = waiterName || 'Bedienung';

    // 1. Serverseitige autoritative Summen aus den realen Zahlungen dieser Bedienung bestimmen
    const openPeriod = await prisma.registerPeriod.findFirst({
      where: { status: 'OPEN' },
      orderBy: { openedAt: 'desc' },
    });
    const waiterPayments = await prisma.payment.findMany({
      where: {
        waiterName: name,
        isCancelled: false,
        isTraining: false,
        ...(openPeriod ? { OR: [{ periodId: openPeriod.id }, { periodId: null }] } : {}),
      },
      include: { items: true },
    });

    let serverTotalGrossCents = 0;
    let serverCashGrossCents = 0;
    let serverCardGrossCents = 0;
    let serverTipsTotalCents = 0;
    let serverPureDepositPayoutCents = 0;
    let serverTxCount = 0;

    for (const p of waiterPayments) {
      const m = p.paymentMethod || 'CASH';
      if (m.startsWith('NON_PAID') || m === 'VOID_UNPAID' || m === 'DISCOUNT') continue;
      serverTxCount++;
      serverTotalGrossCents += p.totalGrossCents;
      serverTipsTotalCents += p.tipAmountCents;
      if (m === 'CASH' || m === 'CASH_REFUND') {
        serverCashGrossCents += p.totalGrossCents;
        if (p.returnDepositCents > 0 && m === 'CASH') {
          const itemsGross = p.items.reduce((s, it) => s + (it.unitPriceCents + it.depositCents) * it.quantity, 0);
          const netAfterDisc = Math.max(0, itemsGross - p.discountAmountCents + p.surchargeAmountCents);
          if (p.returnDepositCents > netAfterDisc) {
            serverPureDepositPayoutCents += p.returnDepositCents - netAfterDisc;
          }
        }
      } else if (m.startsWith('CARD')) {
        serverCardGrossCents += p.totalGrossCents;
      }
    }

    const useServerNumbers = waiterPayments.length > 0 && !isCorrection;
    const resolvedTotalGrossCents = useServerNumbers
      ? serverTotalGrossCents
      : Number(body.totalGrossCents ?? (typeof totalGross === 'number' ? Math.round(totalGross * 100) : 0));
    const resolvedCashGrossCents = useServerNumbers
      ? serverCashGrossCents
      : Number(body.cashGrossCents ?? (typeof cashGross === 'number' ? Math.round(cashGross * 100) : 0));
    const resolvedCashExpectedCents = useServerNumbers
      ? serverCashGrossCents - serverPureDepositPayoutCents
      : Number(body.cashExpectedCents ?? (typeof cashExpected === 'number' ? Math.round(cashExpected * 100) : resolvedCashGrossCents));
    const resolvedCashCountedCents = Number(
      body.cashCountedCents ??
        (typeof cashCounted === 'number'
          ? Math.round(cashCounted * 100)
          : typeof handoverAmount === 'number'
          ? Math.round(handoverAmount * 100)
          : 0)
    );
    const resolvedTipsTotalCents = useServerNumbers
      ? serverTipsTotalCents
      : Number(body.tipsTotalCents ?? (typeof tips === 'number' ? Math.round(tips * 100) : 0));
    const resolvedTipWaiterShareCents = Number(
      body.tipWaiterShareCents ?? (typeof tipWaiterShare === 'number' ? Math.round(tipWaiterShare * 100) : resolvedTipsTotalCents)
    );
    const resolvedTipPoolShareCents = Number(
      body.tipPoolShareCents ?? (typeof tipPoolShare === 'number' ? Math.round(tipPoolShare * 100) : 0)
    );
    const resolvedTxCount = useServerNumbers ? serverTxCount : Number(transactionCount || 0);

    // Strukturierte Schichtabrechnung in dedizierter Tabelle speichern
    await prisma.waiterSettlement.create({
      data: {
        waiterId: waiterId || null,
        waiterName: name,
        periodId: openPeriod?.id || null,
        isCorrection: Boolean(isCorrection),
        totalGrossCents: resolvedTotalGrossCents,
        cashGrossCents: resolvedCashGrossCents,
        cardGrossCents: useServerNumbers ? serverCardGrossCents : Math.max(0, resolvedTotalGrossCents - resolvedCashGrossCents),
        cashExpectedCents: resolvedCashExpectedCents,
        cashCountedCents: resolvedCashCountedCents,
        cashDifferenceCents: resolvedCashCountedCents - resolvedCashExpectedCents,
        tipsTotalCents: resolvedTipsTotalCents,
        tipWaiterShareCents: resolvedTipWaiterShareCents,
        tipPoolShareCents: resolvedTipPoolShareCents,
        transactionCount: resolvedTxCount,
        byMethodJson: byMethod ? JSON.stringify(byMethod) : null,
        notes: notes || null,
        settledBy: auth.session.waiterName || auth.session.role,
      },
    });

    // 2. Audit Log der Abrechnung
    await logSystemActionSafe(() => ({
      action: isCorrection ? 'WAITER_SETTLEMENT_CORRECTION' : 'WAITER_SETTLED',
      category: 'AUTH',
      actor: name,
      details:
        (isCorrection ? `Abrechnungskorrektur für ${name} durch Admin abgeschlossen. ` : `Schichtabrechnung für ${name} abgeschlossen. `) +
        `Umsatz: ${(resolvedTotalGrossCents / 100).toFixed(2)} €, ` +
        `Soll-Bar: ${(resolvedCashExpectedCents / 100).toFixed(2)} €, ` +
        `gezählt: ${(resolvedCashCountedCents / 100).toFixed(2)} €, ` +
        `Differenz: ${((resolvedCashCountedCents - resolvedCashExpectedCents) / 100).toFixed(2)} €, ` +
        `Trinkgeld: ${(resolvedTipsTotalCents / 100).toFixed(2)} €`,
      metadata: {
        isCorrection: Boolean(isCorrection),
        totalGross: resolvedTotalGrossCents / 100,
        totalGrossCents: resolvedTotalGrossCents,
        cashGross: resolvedCashGrossCents / 100,
        cashGrossCents: resolvedCashGrossCents,
        cashExpected: resolvedCashExpectedCents / 100,
        cashExpectedCents: resolvedCashExpectedCents,
        cashCounted: resolvedCashCountedCents / 100,
        cashCountedCents: resolvedCashCountedCents,
        tips: resolvedTipsTotalCents / 100,
        tipsTotalCents: resolvedTipsTotalCents,
        tipWaiterShare: resolvedTipWaiterShareCents / 100,
        tipWaiterShareCents: resolvedTipWaiterShareCents,
        tipPoolShare: resolvedTipPoolShareCents / 100,
        tipPoolShareCents: resolvedTipPoolShareCents,
        handoverAmount: resolvedCashCountedCents / 100,
        transactionCount,
        byMethod,
        notes,
        settledBy: auth.session.waiterName || auth.session.role,
      },
    }));

    // 2. Schicht beenden – das Profil wird NICHT geloescht.
    //    Frueher wurde hier deleteMany aufgerufen: Damit verschwand die Bedienung
    //    nach der ersten Abrechnung samt PIN und Trinkgeldprofil dauerhaft aus
    //    der Datenbank. Jetzt wird sie nur noch inaktiv gesetzt und kann in der
    //    naechsten Schicht wieder aktiviert werden.
    const profile = await prisma.waiterProfile.findFirst({
      where: { name },
      orderBy: { createdAt: 'desc' },
      select: { id: true, waiterNumber: true, loggedInAt: true, loggedOutAt: true },
    });

    await prisma.waiterProfile.updateMany({
      where: { name, isActive: true },
      data: {
        isActive: false,
        isPaused: false,
        loggedOutAt: profile?.loggedOutAt || new Date(),
      },
    });

    // 3. Tische der Bedienung freigeben (falls noch aktiv zugeordnet)
    await prisma.diningTable.updateMany({
      where: { activeWaiterName: name },
      data: { activeWaiterName: null },
    });

    // 4. Socket Broadcast
    if (typeof global !== 'undefined' && (global as any).io) {
      (global as any).io.emit('waiter:settled', { waiterName: name });
      (global as any).io.emit('waiters:settled', { waiterName: name });
      (global as any).io.emit('table:updated');
    }

    // 5. Abrechnungsbeleg drucken (optional).
    //    Die Zahlen kommen unveraendert aus /api/waiters/settle/report - so
    //    zeigen Bildschirm, Papier und PDF garantiert dasselbe.
    let printed = false;
    let printError: string | null = null;
    if (printReceipt) {
      try {
        const config = await prisma.eventConfig.findUnique({ where: { id: 'default' } });
        const printer = printerId
          ? await prisma.printer.findUnique({ where: { id: printerId } })
          : config?.receiptPrinterId
          ? await prisma.printer.findUnique({ where: { id: config.receiptPrinterId } })
          : await prisma.printer.findFirst({ where: { isActive: true } });

        if (!printer) {
          printError = 'Kein aktiver Drucker konfiguriert.';
        } else {
          const { rawBuffer, textRepresentation } = EscPosBuilder.buildSettlementTicket(
            {
              waiterName: name,
              waiterId: body.waiterId || profile?.id || undefined,
              waiterNumber: body.waiterNumber ?? profile?.waiterNumber ?? undefined,
              loggedInAt: body.loggedInAt || profile?.loggedInAt || undefined,
              loggedOutAt: body.loggedOutAt || profile?.loggedOutAt || new Date(),
              eventName: config?.name || undefined,
              isTraining: config?.trainingMode ?? false,
              isCorrection: Boolean(isCorrection),
              printDetails: Boolean(printDetails),
              printItemsSold: printItemsSold !== undefined ? Boolean(printItemsSold) : Boolean(printDetails),
              printOrders: printOrders !== undefined ? Boolean(printOrders) : Boolean(printDetails),
              itemsSold: Array.isArray(itemsSold) ? itemsSold : undefined,
              itemsCancelled: Array.isArray(itemsCancelled) ? itemsCancelled : undefined,
              orders: Array.isArray(orders) ? orders : undefined,
              settledAt: new Date(),
              settledBy: auth.session.waiterName || auth.session.role,
              totalGrossCents: resolvedTotalGrossCents,
              transactionCount: Number(transactionCount || 0),
              byMethod: Array.isArray(byMethod)
                ? byMethod.map((m: any) => ({
                    label: String(m.label || m.method || 'Zahlart'),
                    amountCents: Math.round(Number(m.amountCents ?? (typeof m.amount === 'number' ? m.amount * 100 : 0))),
                  }))
                : [],
              tipsTotalCents: resolvedTipsTotalCents,
              tipWaiterShareCents: resolvedTipWaiterShareCents,
              tipPoolShareCents: resolvedTipPoolShareCents,
              tipProfileName: tipProfileName || null,
              cashExpectedCents: resolvedCashExpectedCents,
              cashCountedCents: resolvedCashCountedCents,
              cashDifferenceCents: resolvedCashCountedCents - resolvedCashExpectedCents,
              notes: notes || undefined,
            },
            printer.paperWidth
          );
          const result = await networkSpooler.sendRawBuffer(printer, rawBuffer, textRepresentation);
          printed = result.success;
        }
      } catch (printErr) {
        printError = printErr instanceof Error ? printErr.message : String(printErr);
        console.error('[ABRECHNUNG] Beleg konnte nicht gedruckt werden:', printError);
      }
    }

    return NextResponse.json({
      success: true,
      printed,
      printError,
      message: isCorrection
        ? `Abrechnungskorrektur für ${name} erfolgreich abgeschlossen.`
        : `Schicht für ${name} erfolgreich abgerechnet und abgemeldet.`,
    });
  } catch (error: any) {
    console.error('Fehler bei Schichtabrechnung:', error);
    return NextResponse.json({ error: error.message || 'Fehler bei der Schichtabrechnung' }, { status: 500 });
  }
}
