import prisma from './db';
import { signFiscalBlock, verifyFiscalBlock } from './fiscal';
import { computeTaxBreakdown, toEuro, type TaxableLine } from './pricing';
import type { TaxSplit, WaiterShiftSummary } from '@/types/domain';

export { signFiscalBlock, verifyFiscalBlock };

/**
 * Kassenperiode: Der Z-Bon schliesst die laufende Periode ab,
 * schreibt einen signierten Abschlussblock fort und eroeffnet die naechste Periode.
 */
export async function getOrCreateOpenPeriod() {
  const open = await prisma.registerPeriod.findFirst({
    where: { status: 'OPEN' },
    orderBy: { openedAt: 'desc' },
  });
  if (open) return open;

  const last = await prisma.registerPeriod.findFirst({
    orderBy: { periodNumber: 'desc' },
  });

  try {
    return await prisma.registerPeriod.create({
      data: { periodNumber: (last?.periodNumber ?? 0) + 1 },
    });
  } catch {
    const existing = await prisma.registerPeriod.findFirst({
      where: { status: 'OPEN' },
      orderBy: { openedAt: 'desc' },
    });
    if (existing) return existing;
    throw new Error('Kassenperiode konnte nicht angelegt werden.');
  }
}

export interface PeriodTotals {
  totalGrossCents: number;
  totalNetCents: number;
  taxSplits: TaxSplit[];
  taxAmount19Cents: number;
  taxAmount7Cents: number;
  taxBase0Cents: number;
  totalCashCents: number;
  totalCardCents: number;
  totalTokenCents: number;
  cardSumUpCents: number;
  cardVrPayCents: number;
  cardSparkasseCents: number;
  cardTerminalCents: number;
  totalStaffCents: number;
  totalVoidUnpaidCents: number;
  totalSurchargesCents: number;
  totalDiscountsCents: number;
  totalTipsCents: number;
  totalDepositChargedCents: number;
  totalDepositReturnedCents: number;
  transactionCount: number;
  cashInCents: number;
  cashOutCents: number;
  /** Bar-Soll in Cent = Bareinnahmen (inkl. Erstattungen/saldiertem Pfand) + Einlagen - Entnahmen - reine Pfand-Barauszahlungen */
  cashExpectedCents: number;
  waiters: WaiterShiftSummary[];
  /** @deprecated Anzeige-Euro, abgeleitet aus *Cents */
  totalGross?: number;
  totalNet?: number;
  taxAmount19?: number;
  taxAmount7?: number;
  taxBase0?: number;
  totalCash?: number;
  totalCard?: number;
  totalToken?: number;
  cardSumUp?: number;
  cardVrPay?: number;
  cardSparkasse?: number;
  cardTerminal?: number;
  totalStaff?: number;
  totalVoidUnpaid?: number;
  totalSurcharges?: number;
  totalDiscounts?: number;
  totalTips?: number;
  totalDepositCharged?: number;
  totalDepositReturned?: number;
  cashIn?: number;
  cashOut?: number;
  cashExpected?: number;
}

interface PeriodFilter {
  periodId?: string | null;
  waiterName?: string | null;
  includeUnassigned?: boolean;
}

/**
 * Aggregiert alle Kennzahlen einer Kassenperiode – Grundlage fuer X-Bon und Z-Bon.
 * Reine Int-Cent-Arithmetik ohne doppelten Rueckpfand-Abzug.
 */
export async function computePeriodTotals(filter: PeriodFilter = {}): Promise<PeriodTotals> {
  const paymentWhere: Record<string, unknown> = {
    isCancelled: false,
    isTraining: false,
  };
  if (filter.periodId) {
    if (filter.includeUnassigned) {
      paymentWhere.OR = [{ periodId: filter.periodId }, { periodId: null }];
    } else {
      paymentWhere.periodId = filter.periodId;
    }
  }
  if (filter.waiterName) {
    paymentWhere.waiterName = filter.waiterName;
  }

  const [payments, movements] = await Promise.all([
    prisma.payment.findMany({
      where: paymentWhere,
      include: { items: true },
    }),
    prisma.cashMovement.findMany({
      where: filter.periodId
        ? { periodId: filter.periodId, isTraining: false }
        : { isTraining: false },
    }),
  ]);

  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

  let totalGrossCents = 0;
  let totalNetCents = 0;
  let taxBase19Cents = 0;
  let taxAmount19Cents = 0;
  let taxBase7Cents = 0;
  let taxAmount7Cents = 0;
  let taxBase0Cents = 0;
  let totalCashCents = 0;
  let totalTokenCents = 0;
  let cardSumUpCents = 0;
  let cardVrPayCents = 0;
  let cardSparkasseCents = 0;
  let cardTerminalCents = 0;
  let totalStaffCents = 0;
  let totalVoidUnpaidCents = 0;
  let totalSurchargesCents = 0;
  let totalDiscountsCents = 0;
  let totalTipsCents = 0;
  let totalDepositChargedCents = 0;
  let totalDepositReturnedCents = 0;
  let pureDepositPayoutCents = 0;

  const waiterMap = new Map<string, WaiterShiftSummary>();

  for (const payment of payments) {
    const method = payment.paymentMethod;
    const isRevenue =
      !method.startsWith('NON_PAID') && method !== 'VOID_UNPAID' && method !== 'DISCOUNT';

    if (isRevenue) {
      totalGrossCents += payment.totalGrossCents;
      totalSurchargesCents += payment.surchargeAmountCents;
      totalDiscountsCents += payment.discountAmountCents;
      totalTipsCents += payment.tipAmountCents;
      totalDepositChargedCents += payment.totalDepositCents;
      totalDepositReturnedCents += payment.returnDepositCents;

      // Steuer direkt aus den am Beleg gespeicherten Cent-Spalten summieren
      // (beruecksichtigt Rabatte, Aufschlaege, Erstattungen und Betragssplits).
      const hasStoredSplits =
        payment.taxBase19Cents !== 0 ||
        payment.taxAmount19Cents !== 0 ||
        payment.taxBase7Cents !== 0 ||
        payment.taxAmount7Cents !== 0 ||
        payment.taxBase0Cents !== 0 ||
        payment.totalNetCents !== 0;

      if (hasStoredSplits) {
        totalNetCents += payment.totalNetCents;
        taxBase19Cents += payment.taxBase19Cents;
        taxAmount19Cents += payment.taxAmount19Cents;
        taxBase7Cents += payment.taxBase7Cents;
        taxAmount7Cents += payment.taxAmount7Cents;
        taxBase0Cents += payment.taxBase0Cents;
      } else if (payment.items.length > 0) {
        const lines: TaxableLine[] = payment.items.map((item) => ({
          unitPriceCents: item.unitPriceCents,
          depositCents: item.depositCents,
          quantity: item.quantity,
          taxRate: item.taxRate,
        }));
        const b = computeTaxBreakdown(lines);
        totalNetCents += b.netCents;
        const s19 = b.splits.find((s) => s.rate === 19);
        const s7 = b.splits.find((s) => s.rate === 7);
        const s0 = b.splits.find((s) => s.rate === 0);
        taxBase19Cents += s19?.baseCents ?? 0;
        taxAmount19Cents += s19?.taxCents ?? 0;
        taxBase7Cents += s7?.baseCents ?? 0;
        taxAmount7Cents += s7?.taxCents ?? 0;
        taxBase0Cents += s0?.baseCents ?? 0;
      }

      // Nur wenn Rueckpfand den Warenwert uebersteigt (reine Leergut-Barauszahlung,
      // bei der totalGrossCents auf 0 gekappt wurde), fliesst zusaetzlich Bargeld ab.
      if (payment.returnDepositCents > 0 && method === 'CASH' && payment.totalGrossCents === 0) {
        const itemsGrossBeforeReturn = payment.items.reduce(
          (sum, it) => sum + (it.unitPriceCents + it.depositCents) * it.quantity,
          0
        );
        const netAfterDiscounts = Math.max(
          0,
          itemsGrossBeforeReturn - payment.discountAmountCents + payment.surchargeAmountCents
        );
        if (payment.returnDepositCents > netAfterDiscounts) {
          pureDepositPayoutCents += payment.returnDepositCents - netAfterDiscounts;
        }
      }
    }

    switch (method) {
      case 'CASH':
      case 'CASH_REFUND':
        // CASH_REFUND hat negatives totalGrossCents -> reduziert Bar-Soll exakt
        totalCashCents += payment.totalGrossCents;
        break;
      case 'CARD_SUMUP':
        cardSumUpCents += payment.totalGrossCents;
        break;
      case 'CARD_VRPAY':
        cardVrPayCents += payment.totalGrossCents;
        break;
      case 'CARD_SPARKASSE':
        cardSparkasseCents += payment.totalGrossCents;
        break;
      case 'CARD_TERMINAL':
        cardTerminalCents += payment.totalGrossCents;
        break;
      case 'TOKEN':
        totalTokenCents += payment.totalGrossCents;
        break;
      case 'VOID_UNPAID':
        totalVoidUnpaidCents += payment.totalGrossCents;
        break;
      default:
        if (method.startsWith('CARD')) {
          cardTerminalCents += payment.totalGrossCents;
        } else if (method.startsWith('NON_PAID') || method === 'DISCOUNT') {
          totalStaffCents += payment.totalGrossCents;
        }
        break;
    }

    const name = payment.waiterName || 'Unbekannt';
    if (!waiterMap.has(name)) {
      waiterMap.set(name, {
        waiterName: name,
        totalGrossCents: 0,
        cashGrossCents: 0,
        cardGrossCents: 0,
        tipsCents: 0,
        depositReturnedCents: 0,
        transactionCount: 0,
        ordersLastHour: 0,
        salesLastHourCents: 0,
      });
    }
    const w = waiterMap.get(name)!;
    if (isRevenue) {
      w.transactionCount++;
      w.totalGrossCents += payment.totalGrossCents;
      w.tipsCents += payment.tipAmountCents;
      w.depositReturnedCents += payment.returnDepositCents;
      if (payment.createdAt >= oneHourAgo) {
        w.ordersLastHour++;
        w.salesLastHourCents += payment.totalGrossCents;
      }
      if (method === 'CASH' || method === 'CASH_REFUND') w.cashGrossCents += payment.totalGrossCents;
      else if (method.startsWith('CARD')) w.cardGrossCents += payment.totalGrossCents;
    }
  }

  const taxSplits: TaxSplit[] = [];
  if (taxBase0Cents !== 0) {
    taxSplits.push({
      rate: 0,
      baseCents: taxBase0Cents,
      taxCents: 0,
      grossCents: taxBase0Cents,
      base: toEuro(taxBase0Cents),
      tax: 0,
      gross: toEuro(taxBase0Cents),
    });
  }
  if (taxBase7Cents !== 0 || taxAmount7Cents !== 0) {
    taxSplits.push({
      rate: 7,
      baseCents: taxBase7Cents,
      taxCents: taxAmount7Cents,
      grossCents: taxBase7Cents + taxAmount7Cents,
      base: toEuro(taxBase7Cents),
      tax: toEuro(taxAmount7Cents),
      gross: toEuro(taxBase7Cents + taxAmount7Cents),
    });
  }
  if (taxBase19Cents !== 0 || taxAmount19Cents !== 0) {
    taxSplits.push({
      rate: 19,
      baseCents: taxBase19Cents,
      taxCents: taxAmount19Cents,
      grossCents: taxBase19Cents + taxAmount19Cents,
      base: toEuro(taxBase19Cents),
      tax: toEuro(taxAmount19Cents),
      gross: toEuro(taxBase19Cents + taxAmount19Cents),
    });
  }

  const cashInCents = movements
    .filter((m) => m.type === 'CASH_IN')
    .reduce((s, m) => s + m.amountCents, 0);
  const cashOutCents = movements
    .filter((m) => m.type === 'CASH_OUT')
    .reduce((s, m) => s + m.amountCents, 0);

  const totalCardCents = cardSumUpCents + cardVrPayCents + cardSparkasseCents + cardTerminalCents;

  const waiters = Array.from(waiterMap.values())
    .map((w) => ({
      ...w,
      totalGross: toEuro(w.totalGrossCents),
      cashGross: toEuro(w.cashGrossCents),
      cardGross: toEuro(w.cardGrossCents),
      tips: toEuro(w.tipsCents),
      depositReturned: toEuro(w.depositReturnedCents),
      salesLastHour: toEuro(w.salesLastHourCents),
    }))
    .sort((a, b) => b.totalGrossCents - a.totalGrossCents)
    .map((w, idx) => ({ ...w, rank: idx + 1 }));

  // Kein doppelter Rueckpfand-Abzug mehr!
  const cashExpectedCents = totalCashCents + cashInCents - cashOutCents - pureDepositPayoutCents;

  return {
    totalGrossCents,
    totalNetCents,
    taxSplits,
    taxAmount19Cents,
    taxAmount7Cents,
    taxBase0Cents,
    totalCashCents,
    totalCardCents,
    totalTokenCents,
    cardSumUpCents,
    cardVrPayCents,
    cardSparkasseCents,
    cardTerminalCents,
    totalStaffCents,
    totalVoidUnpaidCents,
    totalSurchargesCents,
    totalDiscountsCents,
    totalTipsCents,
    totalDepositChargedCents,
    totalDepositReturnedCents,
    transactionCount: payments.filter(
      (p) => !p.paymentMethod.startsWith('NON_PAID') && p.paymentMethod !== 'VOID_UNPAID' && p.paymentMethod !== 'DISCOUNT'
    ).length,
    cashInCents,
    cashOutCents,
    cashExpectedCents,
    waiters,
    totalGross: toEuro(totalGrossCents),
    totalNet: toEuro(totalNetCents),
    taxAmount19: toEuro(taxAmount19Cents),
    taxAmount7: toEuro(taxAmount7Cents),
    taxBase0: toEuro(taxBase0Cents),
    totalCash: toEuro(totalCashCents),
    totalCard: toEuro(totalCardCents),
    totalToken: toEuro(totalTokenCents),
    cardSumUp: toEuro(cardSumUpCents),
    cardVrPay: toEuro(cardVrPayCents),
    cardSparkasse: toEuro(cardSparkasseCents),
    cardTerminal: toEuro(cardTerminalCents),
    totalStaff: toEuro(totalStaffCents),
    totalVoidUnpaid: toEuro(totalVoidUnpaidCents),
    totalSurcharges: toEuro(totalSurchargesCents),
    totalDiscounts: toEuro(totalDiscountsCents),
    totalTips: toEuro(totalTipsCents),
    totalDepositCharged: toEuro(totalDepositChargedCents),
    totalDepositReturned: toEuro(totalDepositReturnedCents),
    cashIn: toEuro(cashInCents),
    cashOut: toEuro(cashOutCents),
    cashExpected: toEuro(cashExpectedCents),
  };
}
