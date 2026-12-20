import { NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { computeHourlySales, computeForecast } from '@/lib/forecast';
import { requireApiAuth } from '@/lib/api-guard';

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const format = searchParams.get('format'); // 'json' or 'csv'
  const waiterFilter = searchParams.get('waiterName');
  // Performance: optional ?days=N begrenzt die Auswertung (Default 30 Tage)
  const daysParam = parseInt(searchParams.get('days') || '30', 10);
  const days = Number.isFinite(daysParam) ? Math.min(365, Math.max(1, daysParam)) : 30;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  // Der Gesamtbericht ist Chefsache (ADMIN-only). Eigene Schichtzahlen gibt es
  // schlank über /api/reports/mine (nur eigene waiterName == Session).
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;
  if (waiterFilter) {
    return NextResponse.json(
      { error: 'Bitte /api/reports/mine für die eigene Schichtabrechnung nutzen.' },
      { status: 403 }
    );
  }

  try {

    // 1. Fetch real (non-training) completed payments, orders, products & categories schlank (zeitbegrenzt)
    const [payments, orders, products, categories, config] = await Promise.all([
      prisma.payment.findMany({
        where: { isCancelled: false, isTraining: false, createdAt: { gte: since } },
        include: { table: true, items: { include: { orderItem: { select: { productId: true } } } } },
      }),
      prisma.order.findMany({
        where: { status: { not: 'CANCELLED' }, isTraining: false, createdAt: { gte: since } },
        include: { items: true },
      }),
      prisma.product.findMany({
        include: { stockItem: true },
      }),
      prisma.productCategory.findMany(),
      prisma.eventConfig.findUnique({ where: { id: 'default' } }),
    ]);

    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

    // Aggregate totals
    let totalGross = 0;
    let totalNet = 0;
    let totalTax19 = 0;
    let totalTax7 = 0;
    let totalCash = 0;
    let totalCardSumUp = 0;
    let totalCardVrPay = 0;
    let totalCardSparkasse = 0;
    let totalCardTerminal = 0;
    let totalCardAll = 0;
    let totalToken = 0;
    let totalStaff = 0;
    let totalDepositCharged = 0;
    let totalDepositReturned = 0;
    let totalTips = 0;
    let totalDiscounts = 0;
    let totalSurcharges = 0;

    const waiterMap = new Map<
      string,
      {
        waiterName: string;
        totalGross: number;
        cashGross: number;
        cardGross: number;
        tips: number;
        depositReturned: number;
        transactionCount: number;
        ordersLastHour: number;
        salesLastHour: number;
      }
    >();

    const isSystemVirtualWaiter = (name: string) =>
      /^(Gast\s*\(|Terminal\s+Kiosk|SB-Terminal|Kiosk)/i.test(name.trim());

    for (const p of payments) {
      const method = p.paymentMethod || 'CASH';
      const isNonPaid = method.startsWith('NON_PAID') || method === 'VOID_UNPAID' || method === 'DISCOUNT';
      if (!isNonPaid) {
        totalGross += p.totalGrossCents;
        totalNet += p.totalNetCents;
        totalTax19 += p.taxAmount19Cents || 0;
        totalTax7 += p.taxAmount7Cents || 0;
        totalDepositCharged += p.totalDepositCents;
        totalDepositReturned += p.returnDepositCents;
        totalTips += p.tipAmountCents;
        totalDiscounts += p.discountAmountCents;
        totalSurcharges += p.surchargeAmountCents || 0;
      }

      if (method === 'CASH' || method === 'CASH_REFUND') {
        totalCash += p.totalGrossCents;
      } else if (method === 'CARD_SUMUP') {
        totalCardSumUp += p.totalGrossCents;
        totalCardAll += p.totalGrossCents;
      } else if (method === 'CARD_VRPAY') {
        totalCardVrPay += p.totalGrossCents;
        totalCardAll += p.totalGrossCents;
      } else if (method === 'CARD_SPARKASSE') {
        totalCardSparkasse += p.totalGrossCents;
        totalCardAll += p.totalGrossCents;
      } else if (method === 'CARD_TERMINAL' || method.startsWith('CARD')) {
        totalCardTerminal += p.totalGrossCents;
        totalCardAll += p.totalGrossCents;
      } else if (method === 'TOKEN') {
        totalToken += p.totalGrossCents;
      } else if (isNonPaid) {
        totalStaff += p.totalGrossCents;
      }

      // Waiter breakdown (Gast-/Kiosk-Pseudonamen nicht als Personal werten)
      const wName = p.waiterName || 'Unbekannt';
      if (isSystemVirtualWaiter(wName)) continue;
      if (!waiterMap.has(wName)) {
        waiterMap.set(wName, {
          waiterName: wName,
          totalGross: 0,
          cashGross: 0,
          cardGross: 0,
          tips: 0,
          depositReturned: 0,
          transactionCount: 0,
          ordersLastHour: 0,
          salesLastHour: 0,
        });
      }

      const w = waiterMap.get(wName)!;
      if (!isNonPaid) {
        w.transactionCount++;
        w.totalGross += p.totalGrossCents;
        w.tips += p.tipAmountCents;
        w.depositReturned += p.returnDepositCents;

        if (new Date(p.createdAt) >= oneHourAgo) {
          w.ordersLastHour++;
          w.salesLastHour += p.totalGrossCents;
        }

        if (method === 'CASH' || method === 'CASH_REFUND') {
          w.cashGross += p.totalGrossCents;
        } else if (method.startsWith('CARD')) {
          w.cardGross += p.totalGrossCents;
        }
      }
    }

    // Aktive Kellner-Profile ergaenzen (ohne Gast-/Kiosk-Pseudonamen)
    try {
      const waiterProfiles = await prisma.waiterProfile.findMany({ where: { isActive: true } });
      for (const wp of waiterProfiles) {
        if (!isSystemVirtualWaiter(wp.name) && !waiterMap.has(wp.name)) {
          waiterMap.set(wp.name, {
            waiterName: wp.name,
            totalGross: 0,
            cashGross: 0,
            cardGross: 0,
            tips: 0,
            depositReturned: 0,
            transactionCount: 0,
            ordersLastHour: 0,
            salesLastHour: 0,
          });
        }
      }
    } catch {}

    // Rank waiters by total gross (Cents intern, Display /100)
    const rankedWaitersCents = Array.from(waiterMap.values())
      .sort((a, b) => b.totalGross - a.totalGross)
      .map((w, idx) => ({ ...w, rank: idx + 1 }));
    const rankedWaiters = rankedWaitersCents.map((w) => ({
      ...w,
      totalGross: w.totalGross / 100,
      cashGross: w.cashGross / 100,
      cardGross: w.cardGross / 100,
      tips: w.tips / 100,
      depositReturned: w.depositReturned / 100,
      salesLastHour: w.salesLastHour / 100,
    }));

    // Top selling items (Cents intern -> Euro für Display, inkl. Varianten)
    const productStats = new Map<string, { name: string; quantity: number; revenue: number }>();
    for (const ord of orders) {
      for (const item of ord.items) {
        if (item.isCancelled) continue;
        const displayName = item.variantName ? `${item.productName} (${item.variantName})` : item.productName;
        if (!productStats.has(displayName)) {
          productStats.set(displayName, { name: displayName, quantity: 0, revenue: 0 });
        }
        const s = productStats.get(displayName)!;
        s.quantity += item.quantity;
        s.revenue += ((item.unitPriceCents + (item.depositCents || 0)) * item.quantity) / 100;
      }
    }

    const topProducts = Array.from(productStats.values()).sort((a, b) => b.quantity - a.quantity);

    // Hourly Sales & Forecast Analysis (reine Int-Cent-Uebergabe!)
    const forecastOrders = orders.map((o) => ({
      ...o,
      items: (o.items || []).map((i) => ({
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
        depositCents: i.depositCents ?? 0,
        isCancelled: i.isCancelled,
      })),
    }));
    const hourlySales = computeHourlySales(forecastOrders);
    const forecast = computeForecast(hourlySales, totalGross, [], products);

    // Category Breakdown: exakt auf Basis bezahlter PaymentItems (Summe <= 100%)
    const productCategoryMap = new Map<string, string>();
    const productNameCategoryMap = new Map<string, string>();
    for (const p of products) {
      productCategoryMap.set(p.id, p.categoryId);
      productNameCategoryMap.set(p.name.toLowerCase(), p.categoryId);
    }

    const catRevenueMap = new Map<string, { revenueCents: number; count: number }>();
    let totalCategorizedCents = 0;
    for (const pay of payments) {
      const m = pay.paymentMethod || 'CASH';
      if (m.startsWith('NON_PAID') || m === 'VOID_UNPAID' || m === 'DISCOUNT') continue;
      for (const pi of pay.items || []) {
        const pid = (pi as { orderItem?: { productId?: string } | null }).orderItem?.productId;
        const catId =
          (pid ? productCategoryMap.get(pid) : undefined) ||
          productNameCategoryMap.get((pi.productName || '').toLowerCase()) ||
          'uncategorized';
        if (!catRevenueMap.has(catId)) {
          catRevenueMap.set(catId, { revenueCents: 0, count: 0 });
        }
        const st = catRevenueMap.get(catId)!;
        const lineCents = (pi.unitPriceCents + (pi.depositCents || 0)) * pi.quantity;
        st.revenueCents += lineCents;
        st.count += pi.quantity;
        totalCategorizedCents += lineCents;
      }
    }

    const categoryBreakdown = categories.map((c) => {
      const stats = catRevenueMap.get(c.id) || { revenueCents: 0, count: 0 };
      const pct =
        totalCategorizedCents > 0
          ? Math.min(100, Math.max(0, Math.round((stats.revenueCents / totalCategorizedCents) * 1000) / 10))
          : 0;
      return {
        id: c.id,
        name: c.name,
        color: c.color || '#3b82f6',
        revenueCents: stats.revenueCents,
        revenue: stats.revenueCents / 100,
        count: stats.count,
        percent: pct,
      };
    });

    const paymentSplit = {
      cash: { amount: totalCash / 100, percent: totalGross > 0 ? Math.round((totalCash / totalGross) * 100) : 0 },
      cardAll: { amount: totalCardAll / 100, percent: totalGross > 0 ? Math.round((totalCardAll / totalGross) * 100) : 0 },
      cardSumUp: totalCardSumUp / 100,
      cardVrPay: totalCardVrPay / 100,
      cardSparkasse: totalCardSparkasse / 100,
      cardTerminal: totalCardTerminal / 100,
      token: totalToken / 100,
      staff: totalStaff / 100,
      discounts: totalDiscounts / 100,
      surcharges: totalSurcharges / 100,
    };

    // Bonverbrauchsrechner: Papierverbrauch je Drucker (nur wenn Rollen-Überwachung aktiv)
    let paperStats: any = undefined;
    if (config?.enablePaperNearEndWarning) {
      const allPrinters = await prisma.printer.findMany();
      const totalMm = allPrinters.reduce((acc, p) => acc + (p.totalPaperMm || 0), 0);
      paperStats = {
        totalMeters: Number((totalMm / 1000).toFixed(2)),
        printers: allPrinters.map((p) => {
          const meters = Number((p.totalPaperMm / 1000).toFixed(2));
          const rollLengthM = p.rollLengthM || 80;
          const usedPercent = Math.min(100, Math.round((p.totalPaperMm / (rollLengthM * 1000)) * 100));
          return {
            id: p.id,
            name: p.name,
            totalPaperMm: p.totalPaperMm,
            totalPaperMeters: meters,
            rollLengthM,
            remainingMeters: Number(Math.max(0, rollLengthM - meters).toFixed(2)),
            usedPercent,
            sensorNearEndActive: p.sensorNearEndActive,
            paperSensorState: p.paperSensorState,
            connectionType: p.connectionType,
          };
        }),
      };
    }

    const summary = {
      totalGross: totalGross / 100,
      totalNet: totalNet / 100,
      totalTax19: totalTax19 / 100,
      totalTax7: totalTax7 / 100,
      totalCash: totalCash / 100,
      totalCard: totalCardAll / 100,
      paymentSplit,
      totalStaff: totalStaff / 100,
      totalDepositCharged: totalDepositCharged / 100,
      totalDepositReturned: totalDepositReturned / 100,
      netDepositBalance: (totalDepositCharged - totalDepositReturned) / 100,
      totalTips: totalTips / 100,
      totalDiscounts: totalDiscounts / 100,
      totalSurcharges: totalSurcharges / 100,
      transactionCount: payments.length,
      ordersCount: orders.length,
      waiters: rankedWaiters,
      topProducts,
      hourlySales,
      categoryBreakdown,
      forecast,
      paperStats,
      exportedAt: new Date().toISOString(),
    };

    if (format === 'csv') {
      const csvSafe = (val: string | number) => {
        const s = String(val ?? '').replace(/[\r\n;]+/g, ' ').trim();
        return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      };
      const eur = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
      const eurNum = (val: number) => val.toFixed(2).replace('.', ',');

      const csvLines: string[] = [];
      csvLines.push('OpenBon Kassenbericht (Vereins- & Festbetrieb)');
      csvLines.push(`Export-Datum;${new Date().toLocaleString('de-DE')}`);
      csvLines.push(`Zeitraum;Letzte ${days} Tage`);
      csvLines.push('');
      csvLines.push('KENNZAHL;WERT');
      csvLines.push(`Gesamtumsatz Brutto;${eur(totalGross)} EUR`);
      csvLines.push(`Gesamtumsatz Netto;${eur(totalNet)} EUR`);
      csvLines.push(`MwSt 19%;${eur(totalTax19)} EUR`);
      csvLines.push(`MwSt 7%;${eur(totalTax7)} EUR`);
      csvLines.push(`Bargeld (inkl. Erstattungen);${eur(totalCash)} EUR`);
      csvLines.push(`Kartenzahlung (Gesamt);${eur(totalCardAll)} EUR`);
      csvLines.push(`- davon SumUp;${eur(totalCardSumUp)} EUR`);
      csvLines.push(`- davon VR-Pay Me;${eur(totalCardVrPay)} EUR`);
      csvLines.push(`- davon Sparkasse S-POS;${eur(totalCardSparkasse)} EUR`);
      csvLines.push(`- davon EC-Terminal (ZVT);${eur(totalCardTerminal)} EUR`);
      csvLines.push(`Wertmarken;${eur(totalToken)} EUR`);
      csvLines.push(`Aufschlaege;${eur(totalSurcharges)} EUR`);
      csvLines.push(`Personal / Bewirtung / Rabatt;${eur(totalStaff)} EUR`);
      csvLines.push(`Ausgezahlter Rueckpfand;${eur(totalDepositReturned)} EUR`);
      csvLines.push(`Erhaltenes Kellner-Trinkgeld;${eur(totalTips)} EUR`);
      csvLines.push(`Anzahl Belege;${payments.length}`);
      csvLines.push('');
      csvLines.push('RANG;KELLNER;GESAMT-UMSATZ;LETZTE STUNDE;BAR-UMSATZ;KARTEN-UMSATZ;TRINKGELD;BELEGE');
      for (const w of rankedWaiters) {
        csvLines.push(
          `#${w.rank};${csvSafe(w.waiterName)};${eurNum(w.totalGross)};${eurNum(w.salesLastHour)} (${w.ordersLastHour} Bons);${eurNum(w.cashGross)};${eurNum(w.cardGross)};${eurNum(w.tips)};${w.transactionCount}`
        );
      }
      csvLines.push('');
      csvLines.push('ARTIKEL;MENGE;UMSATZ BRUTTO');
      for (const p of topProducts) {
        csvLines.push(`${csvSafe(p.name)};${p.quantity};${eurNum(p.revenue)}`);
      }

      // UTF-8 BOM fuer problemlose Umlaute in Microsoft Excel (DE)
      const bom = '\uFEFF';
      return new Response(bom + csvLines.join('\r\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="OpenBon_Bericht_${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    return NextResponse.json(summary);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
