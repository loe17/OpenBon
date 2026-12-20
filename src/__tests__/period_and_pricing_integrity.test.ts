import { describe, it, expect, beforeEach } from 'vitest';
import prisma from '@/lib/db';
import { computeCheckout } from '@/lib/pricing';
import { computePeriodTotals, getOrCreateOpenPeriod } from '@/lib/register-period';
import { computeHourlySales, computeForecast } from '@/lib/forecast';

describe('Period Totals, Pro-Rata VAT & 24h Forecast Integrity (v0.5.0)', () => {
  beforeEach(async () => {
    await prisma.cashMovement.deleteMany();
    await prisma.paymentItem.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.registerPeriod.deleteMany();
  });

  it('hält net + tax == amountDue bei Rabatt + gemischten Steuersätzen + Pfand exakt ein', () => {
    const res = computeCheckout({
      lines: [
        { quantity: 2, unitPriceCents: 450, depositCents: 100, taxRate: 19 }, // 9,00 € + 2,00 € Pfand
        { quantity: 1, unitPriceCents: 600, depositCents: 0, taxRate: 7 },    // 6,00 € Speise
      ],
      discountCents: 300, // 3,00 € Rabatt pro-rata auf 19% & 7%
      returnDepositCents: 100,
      tipCents: 150,
    });

    expect(res.depositCents).toBe(200);
    expect(res.returnDepositCents).toBe(100);
    // 17,00 € Brutto (15€ Waren + 2€ Pfand) - 3,00 € Rabatt - 1,00 € Rückpfand = 13,00 € (1300 Cent)
    expect(res.amountDueCents).toBe(1300);
    expect(res.amountDueWithTipCents).toBe(1450);
    // Nach Pro-Rata-Rabattierung auf die Steuersätze muss Summe Splits net+tax == warenNachRabatt + pfand gelten
    const splitSum = res.splits.reduce((s, sp) => s + sp.baseCents + sp.taxCents, 0);
    expect(res.netCents + res.taxCents).toBe(splitSum);
  });

  it('rechnet Bar-Soll ohne doppelten Pfandabzug, zählt CASH_REFUND und alle 4 Kartenmethoden korrekt', async () => {
    const period = await getOrCreateOpenPeriod();

    const rows = [
      // Barzahlung mit 2,00 € Pfandrückgabe (totalGrossCents enthält bereits die Verrechnung!)
      {
        invoiceNumber: 'P-1',
        totalGrossCents: 800,
        totalNetCents: 700,
        totalTaxCents: 100,
        taxAmount19Cents: 100,
        returnDepositCents: 200,
        tipAmountCents: 100,
        paymentMethod: 'CASH',
      },
      // Bar-Erstattung -3,00 €
      {
        invoiceNumber: 'P-2',
        totalGrossCents: -300,
        totalNetCents: -252,
        totalTaxCents: -48,
        taxAmount19Cents: -48,
        paymentMethod: 'CASH_REFUND',
      },
      // Alle 4 unterstützten Kartenzahlarten
      { invoiceNumber: 'P-3', totalGrossCents: 1000, totalNetCents: 840, totalTaxCents: 160, taxAmount19Cents: 160, paymentMethod: 'CARD_TERMINAL' },
      { invoiceNumber: 'P-4', totalGrossCents: 1200, totalNetCents: 1008, totalTaxCents: 192, taxAmount19Cents: 192, paymentMethod: 'CARD_SUMUP' },
      { invoiceNumber: 'P-5', totalGrossCents: 900, totalNetCents: 756, totalTaxCents: 144, taxAmount19Cents: 144, paymentMethod: 'CARD_VRPAY' },
      { invoiceNumber: 'P-6', totalGrossCents: 1100, totalNetCents: 924, totalTaxCents: 176, taxAmount19Cents: 176, paymentMethod: 'CARD_SPARKASSE' },
    ];

    for (const r of rows) {
      await prisma.payment.create({
        data: {
          ...r,
          periodId: period.id,
          waiterName: 'Kellner A',
          isTraining: false,
        },
      });
    }

    await prisma.cashMovement.create({
      data: {
        periodId: period.id,
        type: 'CASH_IN',
        amountCents: 20000,
        reason: 'Wechselgeld',
        waiterName: 'Admin',
        isTraining: false,
      },
    });

    const totals = await computePeriodTotals({ periodId: period.id });

    // Barumsatz: 800 - 300 = 500 Cent (KEIN nochmaliger -200 returnDeposit Abzug!)
    expect(totals.totalCashCents).toBe(500);
    // Kartenumsatz: 1000 + 1200 + 900 + 1100 = 4200 Cent
    expect(totals.totalCardCents).toBe(4200);
    expect(totals.cardTerminalCents).toBe(1000);
    expect(totals.cardSumUpCents).toBe(1200);
    expect(totals.cardVrPayCents).toBe(900);
    expect(totals.cardSparkasseCents).toBe(1100);
    // Bar-Soll: 500 (Bar) + 20000 (Einlage) = 20500 Cent (keine Doppelabzüge)
    expect(totals.cashExpectedCents).toBe(20500);
    expect(totals.totalGrossCents).toBe(4700);
  });

  it('erfasst im 24h-Hourly-Sales & Forecast auch Umsätze nach Mitternacht (00:00–03:00)', () => {
    const hourly = computeHourlySales([
      {
        status: 'PAID',
        createdAt: new Date('2026-07-18T00:45:00'),
        items: [{ quantity: 10, unitPriceCents: 500 }],
      },
      {
        status: 'PAID',
        createdAt: new Date('2026-07-18T01:15:00'),
        items: [{ quantity: 15, unitPriceCents: 500 }],
      },
    ]);

    expect(hourly).toHaveLength(24);
    expect(hourly[0].grossAmountCents).toBe(5000);
    expect(hourly[1].grossAmountCents).toBe(7500);

    const forecast = computeForecast(hourly, 12500);
    expect(forecast.peakHourLabel).toContain('01:00');
    expect(forecast.projectedEodGrossCents).toBeGreaterThanOrEqual(12500);
  });
});
