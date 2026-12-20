import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import prisma from '@/lib/db';
import { signSessionToken, SESSION_COOKIE_NAME } from '@/lib/auth-session';
import { POST as refundPost } from '@/app/api/payments/[id]/refund/route';

async function adminRequest(url: string, body: Record<string, unknown>, role: 'ADMIN' | 'WAITER' = 'ADMIN') {
  const token = await signSessionToken({
    role,
    waiterName: role === 'ADMIN' ? 'Admin' : 'Kellner',
    deviceId: 'test-dev',
  });
  return new NextRequest(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `${SESSION_COOKIE_NAME}=${token}`,
    },
    body: JSON.stringify(body),
  });
}

describe('Cash Refund Accounting Regression (v0.5.0)', () => {
  let paymentId: string;

  beforeEach(async () => {
    await prisma.paymentItem.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.eventConfig.upsert({
      where: { id: 'default' },
      update: { name: 'Testfest', trainingMode: false },
      create: { id: 'default', name: 'Testfest', trainingMode: false },
    });

    const original = await prisma.payment.create({
      data: {
        invoiceNumber: 'INV-REF-TEST-001',
        totalGrossCents: 2000, // 20,00 €
        totalNetCents: 1737,
        totalTaxCents: 263,
        taxAmount19Cents: 192, // 12,00 € @ 19%
        taxAmount7Cents: 39,   // 6,00 € @ 7%
        taxBase0Cents: 200,    // 2,00 € Pfand @ 0%
        totalDepositCents: 200,
        paymentMethod: 'CASH',
        waiterName: 'Admin',
        isTraining: false,
      },
    });
    paymentId = original.id;
  });

  it('erstattet exakten Teilbetrag in Euro ohne 100x-Multiplikationsfehler und verteilt MwSt proportional', async () => {
    const req = await adminRequest(`http://localhost/api/payments/${paymentId}/refund`, {
      amount: 10.0, // 10,00 € = genau 50 %
      reason: 'Teil-Storno Gast',
    });

    const res = await refundPost(req, { params: { id: paymentId } });
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.refund).toBeDefined();
    expect(data.refund.paymentMethod).toBe('CASH_REFUND');
    // Exakt -1000 Cent (NICHT -100000 Cent!)
    expect(data.refund.totalGrossCents).toBe(-1000);
    // 50 % proportional auf 19 % / 7 % / 0 %
    expect(data.refund.taxAmount19Cents).toBe(-96);
    expect(data.refund.taxAmount7Cents).toBe(-20);
    expect(data.refund.taxBase0Cents).toBe(-100);
    expect(data.refund.totalNetCents + data.refund.totalTaxCents).toBe(data.refund.totalGrossCents);
  });

  it('blockiert Doppel- bzw. Über-Erstattung mit HTTP 409', async () => {
    const first = await refundPost(
      await adminRequest(`http://localhost/api/payments/${paymentId}/refund`, {
        amount: 20.0,
        reason: 'Vollerstattung',
      }),
      { params: { id: paymentId } }
    );
    expect(first.status).toBe(200);

    const second = await refundPost(
      await adminRequest(`http://localhost/api/payments/${paymentId}/refund`, {
        amount: 5.0,
        reason: 'Versehentliche Zweit-Erstattung',
      }),
      { params: { id: paymentId } }
    );
    expect(second.status).toBe(409);
  });

  it('verweigert Erstattung für Nicht-ADMIN-Rollen (403) und Kartenzahlungen (422)', async () => {
    const waiterRes = await refundPost(
      await adminRequest(
        `http://localhost/api/payments/${paymentId}/refund`,
        { reason: 'Unbefugt' },
        'WAITER'
      ),
      { params: { id: paymentId } }
    );
    expect(waiterRes.status).toBe(403);

    const cardPay = await prisma.payment.create({
      data: {
        invoiceNumber: 'INV-CARD-001',
        totalGrossCents: 1500,
        totalNetCents: 1261,
        totalTaxCents: 239,
        taxAmount19Cents: 239,
        paymentMethod: 'CARD_TERMINAL',
        waiterName: 'Admin',
        isTraining: false,
      },
    });
    const cardRes = await refundPost(
      await adminRequest(`http://localhost/api/payments/${cardPay.id}/refund`, {
        reason: 'Karte testen',
      }),
      { params: { id: cardPay.id } }
    );
    expect(cardRes.status).toBe(422);
  });
});
