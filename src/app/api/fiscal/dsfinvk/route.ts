import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import {
  generateDsfinvkTables,
  DsfinvkBonkopf,
  DsfinvkBonpos,
  DsfinvkBonposPreise,
} from '@/lib/dsfinvk-exporter';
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

    const payments = await prisma.payment.findMany({
      where: {
        createdAt: { gte: startDate, lte: endDate },
      },
      include: {
        items: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    // Ehrliche Kennzeichnung: OpenBon arbeitet im Vereins-/Festbetrieb ohne
    // zertifizierte TSE (TSE-Spalten nur aus echten TSE-Feldern am Payment).
    const bonkoepfe: DsfinvkBonkopf[] = [];
    const bonpos: DsfinvkBonpos[] = [];
    const bonposPreise: DsfinvkBonposPreise[] = [];
    let anyRealTse = false;

    for (const p of payments) {
      const hasPaymentTse = Boolean(p.tseSignature && p.tseSerial);
      if (hasPaymentTse) anyRealTse = true;

      bonkoepfe.push({
        bonId: p.id,
        bonNr: p.invoiceNumber,
        bonTyp: p.isTraining ? 'TRAINING' : p.isCancelled ? 'STORNO' : p.isRefund ? 'ERSTATTUNG' : 'BELEG',
        bonStatus: p.isCancelled ? 'ABGEBROCHEN' : 'ABGESCHLOSSEN',
        zeitBeginn: p.createdAt.toISOString(),
        zeitEnde: p.createdAt.toISOString(),
        kassenId: config?.id || 'POS-01',
        bedienerName: p.waiterName,
        // Niemals cardAuthCode als TSE-Signatur ausgeben!
        tseSeriennr: hasPaymentTse ? p.tseSerial : null,
        tseSignaturzaehler: hasPaymentTse ? p.tseSignatureCounter || 0 : 0,
        tseSignatur: hasPaymentTse ? p.tseSignature : null,
      });

      let posZeile = 1;
      for (const item of p.items) {
        bonpos.push({
          bonId: p.id,
          posZeile: posZeile++,
          artikeltext: item.productName,
          menge: item.quantity,
          einzelpreisGrossCents: item.unitPriceCents,
          gesamtGrossCents: item.unitPriceCents * item.quantity,
          ustSatz: item.taxRate,
        });
      }

      if (p.taxAmount19Cents !== 0 || p.taxBase19Cents !== 0) {
        bonposPreise.push({
          bonId: p.id,
          ustSatz: 19.0,
          nettoCents: p.taxBase19Cents,
          ustCents: p.taxAmount19Cents,
          bruttoCents: p.taxBase19Cents + p.taxAmount19Cents,
        });
      }

      if (p.taxAmount7Cents !== 0 || p.taxBase7Cents !== 0) {
        bonposPreise.push({
          bonId: p.id,
          ustSatz: 7.0,
          nettoCents: p.taxBase7Cents,
          ustCents: p.taxAmount7Cents,
          bruttoCents: p.taxBase7Cents + p.taxAmount7Cents,
        });
      }

      if (p.taxBase0Cents !== 0) {
        bonposPreise.push({
          bonId: p.id,
          ustSatz: 0.0,
          nettoCents: p.taxBase0Cents,
          ustCents: 0,
          bruttoCents: p.taxBase0Cents,
        });
      }
    }

    const totalGrossCents = payments.reduce((s, p) => s + (p.totalGrossCents ?? 0), 0);
    const result = generateDsfinvkTables(bonkoepfe, bonpos, bonposPreise, {
      kassenId: config?.id || 'POS-01',
      totalGrossCents: totalGrossCents,
      transactionCount: payments.length,
    });

    const tseState = anyRealTse ? 'CONFIGURED' : 'NO_TSE';
    const tseNotice = anyRealTse
      ? null
      : 'Vereins-/Kassenarchiv-Export ohne zertifizierte TSE (TSE_PROVIDER=NONE). Kein zertifizierter DSFinV-K-2.3-Export für gewerbliche KassenSichV-Prüfungen.';

    const { searchParams: sp } = new URL(req.url);
    if (sp.get('format') === 'json') {
      return NextResponse.json({
        success: true,
        periodStart: startDate.toISOString(),
        periodEnd: endDate.toISOString(),
        checksumSha256: result.checksumSha256,
        tseState,
        tseNotice,
        tables: {
          bonkopfCsv: result.bonkopfCsv,
          bonposCsv: result.bonposCsv,
          bonposPreiseCsv: result.bonposPreiseCsv,
          tseTransaktionenCsv: result.tseTransaktionenCsv,
          cashPointClosingCsv: result.cashPointClosingCsv,
          indexXml: result.indexXml,
        },
      });
    }

    const { buildDsfinvkZip } = await import('@/lib/dsfinvk-archive');
    const label = `${startDate.toISOString().slice(0, 10)}_${endDate.toISOString().slice(0, 10)}`;
    const zip = await buildDsfinvkZip(result, label);
    const filename = `DSFinVK_${label}.zip`;
    await prisma.fiscalExport
      .create({
        data: {
          exportType: 'DSFINVK_ZIP',
          periodStart: startDate,
          periodEnd: endDate,
          filename,
          checksumSha256: result.checksumSha256,
          status: 'COMPLETED',
        },
      })
      .catch(() => null);
    return new Response(zip as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    console.error('GET /api/fiscal/dsfinvk error:', error);
    return NextResponse.json({ error: 'Fehler beim Generieren des DSFinV-K Exports' }, { status: 500 });
  }
}
