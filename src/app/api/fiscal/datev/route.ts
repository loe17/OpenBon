import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { generateDatevCsv, generateDatevZipManifest, resolveDatevAccounts, DatevBookingLine } from '@/lib/datev-exporter';
import { requireAdmin } from '@/lib/admin-guard';
import { requireApiAuth } from '@/lib/api-guard';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { searchParams } = new URL(req.url);
    const startDateParam = searchParams.get('startDate');
    const endDateParam = searchParams.get('endDate');

    const startDate = startDateParam ? new Date(startDateParam) : new Date(new Date().setHours(0, 0, 0, 0));
    const endDate = endDateParam ? new Date(endDateParam) : new Date(new Date().setHours(23, 59, 59, 999));

    const config = await prisma.eventConfig.findUnique({
      where: { id: 'default' },
    });

    // Hole alle Z-Bons / Kassenperioden und Einzelzahlungen im Zeitraum
    const periods = await prisma.registerPeriod.findMany({
      where: {
        openedAt: { gte: startDate, lte: endDate },
        status: 'CLOSED',
      },
      include: {
        payments: { where: { isTraining: false, isCancelled: false } },
        cashMovements: { where: { isTraining: false } },
      },
      orderBy: { periodNumber: 'asc' },
    });

    const bookingLines: DatevBookingLine[] = [];

    const accounts = resolveDatevAccounts({
      consultantNumber: config?.datevConsultantNumber,
      clientNumber: config?.datevClientNumber,
      cashAccount: config?.datevCashAccount,
    });

    for (const p of periods) {
      const gross7Cents =
        p.taxAmount7Cents > 0 ? Math.round((p.taxAmount7Cents / 7) * 107) : 0;
      const gross0Cents = Math.max(0, p.taxBase0Cents || 0);
      const gross19Cents =
        p.taxAmount19Cents > 0
          ? Math.max(0, p.totalGrossCents - gross7Cents - gross0Cents)
          : 0;

      // 1. Umsatzerlöse 19% USt (Konto 8400)
      if (gross19Cents > 0) {
        bookingLines.push({
          amountCents: gross19Cents,
          isDebit: true,
          account: accounts.cashAccount,
          contraAccount: accounts.revenueAccount19,
          bookingDate: p.closedAt || p.openedAt,
          documentNumber: `Z-${p.periodNumber.toString().padStart(4, '0')}`,
          text: `Tagesumsatz 19% Z-Bon #${p.periodNumber}`,
        });
      }

      // 2. Umsatzerlöse 7% USt (Konto 8300)
      if (gross7Cents > 0) {
        bookingLines.push({
          amountCents: gross7Cents,
          isDebit: true,
          account: accounts.cashAccount,
          contraAccount: accounts.revenueAccount7,
          bookingDate: p.closedAt || p.openedAt,
          documentNumber: `Z-${p.periodNumber.toString().padStart(4, '0')}`,
          text: `Tagesumsatz 7% Z-Bon #${p.periodNumber}`,
        });
      }

      // 2b. Steuerfreie Umsätze / Pfand 0% (Konto 8200, NICHT auf 8400!)
      const remaining0Cents =
        gross0Cents > 0
          ? gross0Cents
          : p.taxAmount19Cents === 0 && p.taxAmount7Cents === 0 && p.totalGrossCents > 0
          ? p.totalGrossCents
          : 0;
      if (remaining0Cents > 0) {
        bookingLines.push({
          amountCents: remaining0Cents,
          isDebit: true,
          account: accounts.cashAccount,
          contraAccount: accounts.revenueAccount0,
          bookingDate: p.closedAt || p.openedAt,
          documentNumber: `Z-${p.periodNumber.toString().padStart(4, '0')}`,
          text: `Umsatz 0% / Pfand Z-Bon #${p.periodNumber}`,
        });
      }

      // 3. Unbare Kartenzahlungen (Umbuchung Kasse an Geldtransit)
      if (p.totalCardCents > 0) {
        bookingLines.push({
          amountCents: p.totalCardCents,
          isDebit: true,
          account: accounts.transitAccount,
          contraAccount: accounts.cashAccount,
          bookingDate: p.closedAt || p.openedAt,
          documentNumber: `Z-${p.periodNumber.toString().padStart(4, '0')}`,
          text: `Karteneinnahmen Z-Bon #${p.periodNumber}`,
        });
      }

      // 4. Kassenbewegungen (nur Echtbetrieb, isTraining=false)
      for (const cm of p.cashMovements) {
        if (cm.isTraining) continue;
        if (cm.type === 'CASH_IN') {
          bookingLines.push({
            amountCents: cm.amountCents,
            isDebit: true,
            account: accounts.cashAccount,
            contraAccount: accounts.transitAccount,
            bookingDate: cm.createdAt,
            documentNumber: `EIN-${cm.id.substring(0, 6)}`,
            text: `Einlage: ${cm.reason}`,
          });
        } else if (cm.type === 'CASH_OUT') {
          bookingLines.push({
            amountCents: cm.amountCents,
            isDebit: false,
            account: accounts.cashAccount,
            contraAccount: accounts.transitAccount,
            bookingDate: cm.createdAt,
            documentNumber: `ENT-${cm.id.substring(0, 6)}`,
            text: `Entnahme: ${cm.reason}`,
          });
        }
      }
    }

    const csvContent = generateDatevCsv(bookingLines, {
      consultantNumber: config?.datevConsultantNumber,
      clientNumber: config?.datevClientNumber,
      cashAccount: accounts.cashAccount,
      periodStart: startDate,
      periodEnd: endDate,
    });

    const iconv = (await import('iconv-lite')).default;
    const csvCp1252 = iconv.encode(csvContent, 'win1252');

    const dateStr = startDate.toISOString().split('T')[0];
    if (new URL(req.url).searchParams.get('format') === 'csv') {
      const filename = `DATEV_Kassenbuch_${dateStr}.csv`;
      return new NextResponse(new Uint8Array(csvCp1252), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=windows-1252',
          'Content-Disposition': `attachment; filename="${filename}"`,
        },
      });
    }

    const { buildZBonPdf } = await import('@/lib/zbon-pdf');
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    const csvName = `DATEV_Kassenbuch_${dateStr}.csv`;
    zip.file(csvName, csvCp1252);
    const pdfNames: string[] = [];
    for (const p of periods.slice(0, 50)) {
      const pdf = await buildZBonPdf({
        title: `Z-Bon #${p.periodNumber}`,
        lines: [
          { label: 'Zeitraum', value: `${p.openedAt.toISOString()} - ${(p.closedAt || new Date()).toISOString()}` },
          { label: 'Brutto', value: `${((p.totalGrossCents ?? Math.round(p.totalGrossCents * 100)) / 100).toFixed(2)} EUR` },
          { label: 'Transaktionen', value: String(p.transactionCount) },
        ],
        footer: 'OpenBon DATEV-Beleg (ohne Gewähr, TSE siehe DSFinV-K)',
      });
      const pdfName = `ZBON_${String(p.periodNumber).padStart(4, '0')}.pdf`;
      zip.file(pdfName, pdf);
      pdfNames.push(pdfName);
    }
    zip.file('MANIFEST.txt', generateDatevZipManifest(csvName, pdfNames));
    const buf = Buffer.from(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    const filename = `DATEV_Kassenbuch_${dateStr}.zip`;
    const checksum = (await import('crypto')).createHash('sha256').update(buf).digest('hex');
    await prisma.fiscalExport
      .create({
        data: {
          exportType: 'DATEV_ZIP',
          periodStart: startDate,
          periodEnd: endDate,
          filename,
          checksumSha256: checksum,
          status: 'COMPLETED',
        },
      })
      .catch(() => null);
    return new Response(buf as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    console.error('GET /api/fiscal/datev error:', error);
    return NextResponse.json({ error: 'Fehler beim Generieren des DATEV-Exports' }, { status: 500 });
  }
}
