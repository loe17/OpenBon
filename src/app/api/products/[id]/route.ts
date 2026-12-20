import { NextResponse } from 'next/server';
import { logSystemActionSafe } from '@/lib/action-logger';
import prisma from '@/lib/db';
import { requireApiAuth } from '@/lib/api-guard';
import { toCents } from '@/lib/pricing';

interface VariantInput {
  name: string;
  priceDelta?: number;
  priceDeltaCents?: number;
  isSoldOut?: boolean;
  // Eigene Werte des Untereintrags. Bleibt ein Feld leer, gilt der Wert des
  // Hauptartikels (Vererbung, siehe src/lib/product-resolve.ts).
  alternativeTicketName?: string | null;
  color?: string | null;
  printGroupId?: string | null;
  deposit?: number | null;
  taxRate?: number | null;
}

interface OptionInput {
  name: string;
  priceDelta?: number;
  priceDeltaCents?: number;
  // Mehrfach waehlbare Optionen: Voreinstellung und Hoechstzahl.
  defaultQuantity?: number;
  maxQuantity?: number;
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireApiAuth(req, ['ADMIN', 'KITCHEN']);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const productId = params.id;

    // Küchenpersonal darf gezielt den Ausverkauft-Status umschalten
    if (auth.session.role === 'KITCHEN') {
      if (body.isSoldOut === undefined) {
        return NextResponse.json({ error: 'Küchenpersonal darf nur den Ausverkauft-Status anpassen.' }, { status: 403 });
      }
      const updatedProduct = await prisma.product.update({
        where: { id: productId },
        data: { isSoldOut: Boolean(body.isSoldOut) },
        include: {
          category: true,
          variants: true,
          options: true,
        },
      });

      if (global.io) {
        global.io.emit('product:updated', updatedProduct);
      }

      await logSystemActionSafe(() => ({
        action: 'PRODUCT_SOLDOUT_TOGGLED',
        category: 'ADMIN',
        actor: auth.session.waiterName || auth.session.role,
        details: `Artikel "${updatedProduct.name}" Ausverkauft: ${updatedProduct.isSoldOut ? 'JA' : 'NEIN'}.`,
      }));

      return NextResponse.json(updatedProduct);
    }

    const normalizedPrintGroupId =
      body.printGroupId === '' || body.printGroupId === 'none' || body.printGroupId === null
        ? null
        : body.printGroupId;

    // Ein leerer String wuerde als Fremdschluessel scheitern und einen 500er
    // erzeugen. Fehlt die Warengruppe, bleibt die bisherige erhalten.
    const normalizedCategoryId =
      typeof body.categoryId === 'string' && body.categoryId.trim().length > 0
        ? body.categoryId.trim()
        : undefined;

    const existing = await prisma.product.findUnique({ where: { id: productId } });
    if (!existing) {
      return NextResponse.json({ error: 'Artikel nicht gefunden' }, { status: 404 });
    }

    if (normalizedCategoryId) {
      const category = await prisma.productCategory.findUnique({
        where: { id: normalizedCategoryId },
      });
      if (!category) {
        return NextResponse.json(
          { error: 'Die gewählte Warengruppe existiert nicht.' },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (body.variants !== undefined) {
        await tx.productVariant.deleteMany({ where: { productId } });
      }
      if (body.options !== undefined) {
        await tx.productOption.deleteMany({ where: { productId } });
      }

      return tx.product.update({
        where: { id: productId },
        data: {
          name: body.name,
          alternativeTicketName: body.alternativeTicketName !== undefined ? body.alternativeTicketName : undefined,
          priceCents: body.price !== undefined ? toCents(Number(body.price)) : body.priceCents !== undefined ? Number(body.priceCents) : undefined,
          depositCents: body.deposit !== undefined ? toCents(Number(body.deposit)) : body.depositCents !== undefined ? Number(body.depositCents) : undefined,
          taxRate: body.taxRate !== undefined ? parseFloat(body.taxRate) : undefined,
          buttonColor: body.buttonColor,
          status: body.status,
          isSoldOut: body.isSoldOut !== undefined ? body.isSoldOut : undefined,
          trackStock: body.trackStock !== undefined ? body.trackStock : undefined,
          stockQuantity: body.stockQuantity !== undefined ? parseInt(body.stockQuantity, 10) : undefined,
          minStockAlert:
            body.minStockAlert !== undefined
              ? body.minStockAlert === null || body.minStockAlert === ''
                ? null
                : parseInt(body.minStockAlert, 10)
              : undefined,
          stockAlertThreshold:
            body.stockAlertThreshold !== undefined ? parseInt(body.stockAlertThreshold, 10) : undefined,
          hasAgeRestriction: body.hasAgeRestriction !== undefined ? Boolean(body.hasAgeRestriction) : undefined,
          minAge:
            body.minAge !== undefined
              ? body.minAge === null || body.minAge === ''
                ? null
                : parseInt(body.minAge, 10)
              : undefined,
          allergens:
            body.allergens !== undefined
              ? typeof body.allergens === 'string'
                ? body.allergens
                : JSON.stringify(body.allergens)
              : undefined,
          additives:
            body.additives !== undefined
              ? typeof body.additives === 'string'
                ? body.additives
                : JSON.stringify(body.additives)
              : undefined,
          happyHourPriceCents:
            body.happyHourPrice !== undefined
              ? body.happyHourPrice === null || body.happyHourPrice === ''
                ? null
                : toCents(Number(body.happyHourPrice))
              : body.happyHourPriceCents !== undefined
              ? body.happyHourPriceCents === null || body.happyHourPriceCents === ''
                ? null
                : Number(body.happyHourPriceCents)
              : undefined,
          happyHourStart: body.happyHourStart !== undefined ? body.happyHourStart : undefined,
          happyHourEnd: body.happyHourEnd !== undefined ? body.happyHourEnd : undefined,
          happyHourDays:
            body.happyHourDays !== undefined
              ? typeof body.happyHourDays === 'string'
                ? body.happyHourDays
                : JSON.stringify(body.happyHourDays)
              : undefined,
          happyHourRules:
            body.happyHourRules !== undefined
              ? body.happyHourRules === null
                ? null
                : typeof body.happyHourRules === 'string'
                ? body.happyHourRules
                : JSON.stringify(body.happyHourRules)
              : undefined,
          hasTimeWindows: body.hasTimeWindows !== undefined ? Boolean(body.hasTimeWindows) : undefined,
          timeWindows:
            body.timeWindows !== undefined
              ? body.timeWindows === null
                ? '[]'
                : typeof body.timeWindows === 'string'
                ? body.timeWindows
                : JSON.stringify(body.timeWindows)
              : undefined,
          isTokenProduct: body.isTokenProduct !== undefined ? Boolean(body.isTokenProduct) : undefined,
          tokenType: body.tokenType !== undefined ? body.tokenType : undefined,
          subCategory: body.subCategory !== undefined ? body.subCategory : undefined,
          sortIndex: body.sortIndex !== undefined ? parseInt(body.sortIndex, 10) : undefined,
          categoryId: normalizedCategoryId,
          printGroupId: normalizedPrintGroupId,
          variants: body.variants
            ? {
                create: (body.variants as VariantInput[]).map((v, idx: number) => ({
                  name: v.name,
                  priceDeltaCents:
                    typeof v.priceDeltaCents === 'number'
                      ? Math.round(v.priceDeltaCents)
                      : toCents(Number(v.priceDelta ?? 0)),
                  isSoldOut: v.isSoldOut ?? false,
                  sortIndex: idx,
                  alternativeTicketName: v.alternativeTicketName?.trim() || null,
                  color: v.color?.trim() || null,
                  printGroupId: v.printGroupId || null,
                  depositCents: (v as any).deposit === undefined || (v as any).deposit === null ? ((v as any).depositCents === undefined || (v as any).depositCents === null ? null : Number((v as any).depositCents)) : toCents(Number((v as any).deposit)),
                  taxRate: v.taxRate === undefined || v.taxRate === null ? null : Number(v.taxRate),
                })),
              }
            : undefined,
          options: body.options
            ? {
                create: (body.options as OptionInput[]).map((o, idx: number) => ({
                  name: o.name,
                  priceDeltaCents:
                    typeof o.priceDeltaCents === 'number'
                      ? Math.round(o.priceDeltaCents)
                      : toCents(Number(o.priceDelta ?? 0)),
                  sortIndex: idx,
                  defaultQuantity: Math.max(0, Number(o.defaultQuantity ?? 0)),
                  maxQuantity: Math.max(1, Number(o.maxQuantity ?? 1)),
                })),
              }
            : undefined,
        },
        include: {
          variants: true,
          options: true,
          printGroup: true,
          category: true,
          stockItem: true,
        },
      });
    });

    if (global.io) {
      global.io.emit('product:updated', updated);
    }

    await logSystemActionSafe(() => ({
      action: 'PRODUCT_UPDATED',
      category: 'ADMIN',
      actor: auth.session.waiterName || auth.session.role,
      details: 'Artikel geaendert.',
    }));

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Fehler beim Aktualisieren des Produkts:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const productId = params.id;
    // Soft-Delete (auf HIDDEN setzen)
    const updated = await prisma.product.update({
      where: { id: productId },
      data: { status: 'HIDDEN' },
    });

    if (global.io) {
      global.io.emit('product:deleted', { id: productId });
    }

    await logSystemActionSafe(() => ({
      action: 'PRODUCT_DELETED',
      category: 'ADMIN',
      actor: auth.session.waiterName || auth.session.role,
      details: 'Artikel deaktiviert.',
    }));

    return NextResponse.json({ success: true, product: updated });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
