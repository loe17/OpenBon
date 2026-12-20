import { z } from 'zod';
import { NextResponse } from 'next/server';

export const OrderItemInputSchema = z.object({
  productId: z.string().min(1, 'Produkt-ID ist erforderlich'),
  quantity: z.number().int().positive('Menge muss positiv sein'),
  variantName: z.string().nullable().optional(),
  selectedOptions: z.union([
    z.array(z.string()),
    z.array(z.object({ name: z.string(), quantity: z.number().optional() })),
    z.string()
  ]).nullable().optional(),
  customizationText: z.string().nullable().optional(),
  courseNumber: z.number().int().min(1).default(1),
  isHold: z.boolean().default(false),
});

export const CreateOrderSchema = z.object({
  tableId: z.string().nullable().optional(),
  waiterId: z.string().nullable().optional(),
  waiterName: z.string().default('Bedienung'),
  deviceId: z.string().nullable().optional(),
  source: z.enum(['WAITER', 'GUEST_QR', 'KIOSK', 'POS_CASHIER']).default('WAITER'),
  orderType: z.enum(['TABLE', 'COUNTER_DIRECT', 'COUNTER_VOUCHER', 'DIRECT_SALE', 'VOUCHER', 'KIOSK']).default('TABLE'),
  idempotencyKey: z.string().optional(),
  items: z.array(OrderItemInputSchema).min(1, 'Bestellung muss mindestens einen Artikel enthalten'),
});

export const PaymentItemInputSchema = z.object({
  orderItemId: z.string().nullable().optional(),
  productName: z.string().min(1),
  quantityToPay: z.number().int().positive(),
  unitPriceCents: z.number().int().nonnegative().optional(),
  depositCents: z.number().int().nonnegative().optional(),
  taxRate: z.number().default(19),
  /** @deprecated Legacy Euro-Aliase (Migration Gruppen 2/3) */
  unitPrice: z.number().nonnegative().optional(),
  /** @deprecated Legacy Euro-Alias */
  deposit: z.number().optional(),
}).transform((item) => {
  const unitPriceCents =
    item.unitPriceCents !== undefined
      ? item.unitPriceCents
      : typeof item.unitPrice === 'number'
        ? Math.round(item.unitPrice * 100)
        : 0;

  const depositCents =
    item.depositCents !== undefined
      ? item.depositCents
      : typeof item.deposit === 'number'
        ? Math.round(item.deposit * 100)
        : 0;

  return {
    ...item,
    unitPriceCents,
    depositCents,
  };
});

export const PaymentMethodEnum = z.enum([
  'CASH',
  'CASH_REFUND',
  'CARD_SUMUP',
  'CARD_VRPAY',
  'CARD_SPARKASSE',
  'CARD_TERMINAL',
  'TOKEN',
  'NON_PAID_STAFF',
  'NON_PAID_COMPLAINT',
  'VOID_UNPAID',
  'DISCOUNT',
]);

export const ChatMessageSchema = z.object({
  message: z.string().min(1).max(500),
  senderName: z.string().min(1).max(60),
  targetDeviceId: z.string().max(128).nullable().optional(),
  isUrgent: z.boolean().default(false),
});

export const KdsUndoSchema = z.object({
  orderItemId: z.string().min(1),
});

export const TableGuestSchema = z.object({
  guestName: z.string().max(80).nullable().optional(),
  reservationName: z.string().max(80).nullable().optional(),
  status: z.enum(['FREE', 'OCCUPIED', 'BILL_REQUESTED', 'RESERVED']).optional(),
});

export const StockCountSchema = z.object({
  stockUnitId: z.string().min(1).optional(),
  productId: z.string().min(1).optional(),
  countedQuantity: z.number().nonnegative(),
  note: z.string().max(200).nullable().optional(),
});

export const AmountSplitSchema = z.object({
  orderId: z.string().min(1).optional(),
  tableId: z.string().min(1).optional(),
  amountCents: z.number().int().positive().max(10000000),
  paymentMethod: PaymentMethodEnum.default('CASH'),
  waiterName: z.string().default('Bedienung'),
});

export const CreatePaymentSchema = z.object({
  tableId: z.string().nullable().optional(),
  orderId: z.string().nullable().optional(),
  waiterId: z.string().nullable().optional(),
  waiterName: z.string().default('Bedienung'),
  deviceId: z.string().nullable().optional(),
  paymentMethod: PaymentMethodEnum.default('CASH'),
  givenAmountCents: z.number().int().nonnegative().optional(),
  tipAmountCents: z.number().int().nonnegative().default(0),
  discountAmountCents: z.number().int().nonnegative().default(0),
  surchargeAmountCents: z.number().int().nonnegative().default(0),
  surchargePercent: z.number().nonnegative().default(0),
  surchargeReason: z.string().nullable().optional(),
  cardAuthCode: z.string().nullable().optional(),
  cardTerminalId: z.string().nullable().optional(),
  printReceipt: z.boolean().default(true),
  openDrawer: z.boolean().default(true),
  nonPaidReason: z.string().nullable().optional(),
  requestId: z.string().optional(),
  returnDepositCount: z.number().int().nonnegative().optional(),
  returnDepositAmountCents: z.number().int().nonnegative().optional(),
  idempotencyKey: z.string().optional(),
  itemsToPay: z.array(PaymentItemInputSchema).default([]),
  /** @deprecated Legacy Euro-Aliase (Migration Gruppen 2/3) */
  givenAmount: z.number().nonnegative().optional(),
  /** @deprecated Legacy Euro-Alias */
  tipAmount: z.number().nonnegative().optional(),
  /** @deprecated Legacy Euro-Alias */
  discountAmount: z.number().nonnegative().optional(),
  /** @deprecated Legacy Euro-Alias */
  surchargeAmount: z.number().nonnegative().optional(),
  /** @deprecated Legacy Euro-Alias */
  returnDepositAmount: z.number().nonnegative().optional(),
}).transform((data) => ({
  ...data,
  givenAmountCents: data.givenAmountCents ?? (typeof data.givenAmount === 'number' ? Math.round(data.givenAmount * 100) : undefined),
  tipAmountCents: data.tipAmountCents || (typeof data.tipAmount === 'number' ? Math.round(data.tipAmount * 100) : 0),
  returnDepositAmountCents: data.returnDepositAmountCents ?? (typeof data.returnDepositAmount === 'number' ? Math.round(data.returnDepositAmount * 100) : undefined),
}));

/**
 * Atomic Checkout: Bestellung + sofortige Vollzahlung in EINER serverseitigen Transaktion.
 * Verhindert verwaiste Bons (Bestandsabzug ohne Zahlung) bei Netzwerkabbruch zwischen
 * den bisher zwei getrennten Requests /api/orders und /api/payments.
 */
export const AtomicCheckoutSchema = z.object({
  orderType: z
    .enum(['COUNTER_DIRECT', 'COUNTER_VOUCHER', 'COUNTER_DUAL', 'DIRECT_SALE', 'VOUCHER', 'KIOSK'])
    .default('COUNTER_DIRECT'),
  source: z.enum(['WAITER', 'GUEST_QR', 'KIOSK', 'POS_CASHIER']).default('POS_CASHIER'),
  tableId: z.string().nullable().optional(),
  waiterName: z.string().default('Bonkasse'),
  deviceId: z.string().nullable().optional(),
  items: z.array(OrderItemInputSchema).min(1, 'Bestellung muss mindestens einen Artikel enthalten'),
  paymentMethod: PaymentMethodEnum.default('CASH'),
  givenAmountCents: z.number().int().nonnegative().optional(),
  tipAmountCents: z.number().int().nonnegative().default(0),
  discountAmountCents: z.number().int().nonnegative().default(0),
  openDrawer: z.boolean().default(true),
  printReceipt: z.boolean().default(false),
  idempotencyKey: z.string().optional(),
  targetPrinterId: z.string().nullable().optional(),
  cashierStationName: z.string().nullable().optional(),
  /** @deprecated Legacy Euro-Aliase (Migration Gruppen 2/3) */
  givenAmount: z.number().nonnegative().optional(),
  /** @deprecated Legacy Euro-Alias */
  tipAmount: z.number().nonnegative().optional(),
  /** @deprecated Legacy Euro-Alias */
  discountAmount: z.number().nonnegative().optional(),
});

export const GuestOrderItemSchema = z.object({
  productId: z.string().min(1, 'Produkt-ID ist erforderlich'),
  quantity: z.number().int().positive().max(10, 'Maximal 10 Stück pro Position'),
  variantName: z.string().nullable().optional(),
  selectedOptions: z.union([z.array(z.string()), z.string()]).nullable().optional(),
  customizationText: z.string().nullable().optional(),
  courseNumber: z.number().int().default(1),
});

export const GuestOrderSchema = z.object({
  tableNumber: z.union([z.number().int().positive(), z.string().min(1)]),
  qrToken: z.string().optional(),
  items: z.array(GuestOrderItemSchema).min(1, 'Bestellung muss mindestens einen Artikel enthalten').max(20, 'Maximal 20 Artikel'),
  guestNote: z.string().nullable().optional(),
});

export const CreateProductCategorySchema = z.object({
  name: z.string().min(1, 'Kategoriename ist erforderlich'),
  sortIndex: z.number().int().default(0),
  color: z.string().optional().default('#3b82f6'),
  icon: z.string().optional().default('Utensils'),
});

export const CreatePrinterSchema = z.object({
  name: z.string().min(1, 'Druckername ist erforderlich'),
  ipAddress: z.string().min(1, 'IP-Adresse ist erforderlich'),
  port: z.number().int().positive().default(9100),
  paperWidth: z.number().int().default(80),
  characterSet: z.string().default('CP858'),
  isVirtual: z.boolean().default(false),
});

/**
 * Validierungs-Wrapper für API-Routen. Fängt Zod-Fehler ab und gibt lesbare 400-Fehlermeldungen zurück.
 */
export async function validateBody<T>(
  req: Request,
  schema: z.ZodSchema<T>
): Promise<{ success: true; data: T } | { success: false; response: NextResponse }> {
  try {
    const json = await req.json();
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      const errorDetails = parsed.error.issues.map((e: z.ZodIssue) => `${e.path.join('.')}: ${e.message}`).join(', ');
      return {
        success: false,
        response: NextResponse.json(
          {
            error: 'Ungültige Eingabedaten',
            details: errorDetails,
            validationErrors: parsed.error.flatten(),
          },
          { status: 400 }
        ),
      };
    }
    return { success: true, data: parsed.data };
  } catch (err) {
    return {
      success: false,
      response: NextResponse.json({ error: 'Ungültiger JSON-Body' }, { status: 400 }),
    };
  }
}
