import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { parsePdfMenu, parseMenuFromText } from '@/lib/pdf-menu-extractor';
import { requireApiAuth } from '@/lib/api-guard';

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const contentType = req.headers.get('content-type') || '';
    let items = [];

    const existingCategories = await prisma.productCategory.findMany({
      select: { name: true },
      orderBy: { sortIndex: 'asc' },
    });
    const categoryNames = existingCategories.map((c) => c.name);

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;

      if (!file) {
        return NextResponse.json({ error: 'Keine Datei hochgeladen' }, { status: 400 });
      }
      if (file.size > MAX_PDF_BYTES) {
        return NextResponse.json({ error: 'PDF-Datei ist zu groß (maximal 10 MB).' }, { status: 413 });
      }

      const bytes = await file.arrayBuffer();
      const buffer = Buffer.from(bytes);
      if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
        return NextResponse.json({ error: 'Ungültige PDF-Datei (fehlender PDF-Header).' }, { status: 400 });
      }
      items = await parsePdfMenu(buffer, categoryNames);
    } else {
      const body = await req.json();
      if (body.text) {
        items = parseMenuFromText(body.text, categoryNames);
      } else {
        return NextResponse.json({ error: 'Weder PDF noch Text übergeben' }, { status: 400 });
      }
    }

    return NextResponse.json({
      success: true,
      items,
      totalFound: items.length,
      existingCategories: categoryNames,
    });
  } catch (err: any) {
    console.error('Fehler bei PDF-Speisekarten Vorschau:', err);
    return NextResponse.json(
      { error: err.message || 'Fehler bei der PDF-Analyse' },
      { status: 500 }
    );
  }
}
