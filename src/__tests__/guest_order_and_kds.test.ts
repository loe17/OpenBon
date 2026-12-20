import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import prisma from '@/lib/db';
import { POST as guestOrderPost } from '@/app/api/guest/orders/route';
import { formatSelectedOptions, parseSelectedOptions } from '@/lib/format-options';

describe('Guest QR Orders & KDS Option Formatting (v0.5.0)', () => {
  let productId: string;
  let variantId: string;
  let optionId: string;

  beforeEach(async () => {
    await prisma.orderItem.deleteMany();
    await prisma.order.deleteMany();
    await prisma.stockItem.deleteMany();
    await prisma.productOption.deleteMany();
    await prisma.productVariant.deleteMany();
    await prisma.product.deleteMany();
    await prisma.productCategory.deleteMany();
    await prisma.diningTable.deleteMany();

    await prisma.eventConfig.upsert({
      where: { id: 'default' },
      update: { enableGuestSelfOrder: true, kdsControlsPrinting: true, trainingMode: false },
      create: { id: 'default', name: 'Testfest', enableGuestSelfOrder: true, kdsControlsPrinting: true },
    });

    await prisma.diningTable.create({
      data: { tableNumber: 7, label: 'Tisch 7', gridX: 1, gridY: 1, status: 'FREE' },
    });

    const cat = await prisma.productCategory.create({
      data: { name: 'Grill', sortIndex: 1 },
    });

    const prod = await prisma.product.create({
      data: {
        name: 'Bratwurst',
        priceCents: 400,
        depositCents: 0,
        taxRate: 7,
        categoryId: cat.id,
        trackStock: true,
        stockQuantity: 10,
        status: 'ACTIVE',
        variants: {
          create: [{ name: 'Doppelt', priceDeltaCents: 250 }],
        },
        options: {
          create: [{ name: 'Extra Käse', priceDeltaCents: 100, defaultQuantity: 0, maxQuantity: 2 }],
        },
        stockItem: {
          create: { currentQuantity: 10, initialQuantity: 10, alertThreshold: 2 },
        },
      },
      include: { variants: true, options: true },
    });
    productId = prod.id;
    variantId = prod.variants[0].id;
    optionId = prod.options[0].id;
  });

  it('erstellt Gast-QR-Bestellung mit serverseitiger Varianten-/Optionspreis-Auflösung und Bestandsabzug', async () => {
    const req = new NextRequest('http://localhost/api/guest/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tableNumber: 7,
        items: [
          {
            productId,
            quantity: 2,
            variantId,
            selectedOptions: [{ optionId, name: 'Extra Käse', quantity: 1 }],
            customizationText: 'gut durch',
          },
        ],
      }),
    });

    const res = await guestOrderPost(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.orderId).toBeTruthy();

    const persisted = await prisma.order.findUnique({
      where: { id: data.orderId },
      include: { items: true },
    });
    expect(persisted).not.toBeNull();
    expect(persisted!.items).toHaveLength(1);

    const item = persisted!.items[0];
    // 400 (Basis) + 250 (Doppelt) + 100 (Extra Käse) = 750 Cent
    expect(item.unitPriceCents).toBe(750);
    expect(item.variantName).toBe('Doppelt');
    expect(item.kdsStatus).toBe('PENDING');

    const updatedProduct = await prisma.product.findUnique({
      where: { id: productId },
      include: { stockItem: true },
    });
    expect(updatedProduct?.stockQuantity).toBe(8);
    expect(updatedProduct?.stockItem?.currentQuantity).toBe(8);
  });

  it('formatiert selectedOptions für KDS & Verlauf ohne rohes JSON', () => {
    expect(parseSelectedOptions(null)).toEqual([]);
    expect(parseSelectedOptions('')).toEqual([]);
    expect(formatSelectedOptions(null)).toBe('');
    expect(
      formatSelectedOptions(JSON.stringify([{ name: 'Ketchup', quantity: 2 }, { name: 'Senf', quantity: 1 }]))
    ).toBe('2× Ketchup, Senf');
    expect(parseSelectedOptions(JSON.stringify(['Ohne Zwiebeln', 'Extra scharf']))).toEqual([
      'Ohne Zwiebeln',
      'Extra scharf',
    ]);
    expect(formatSelectedOptions('Mit Kraut')).toBe('Mit Kraut');
  });
});
