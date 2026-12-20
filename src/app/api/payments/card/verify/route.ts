import { NextResponse } from 'next/server';
import { verifyCardCallback } from '@/lib/payment/callback-signature';
import { requireApiAuth } from '@/lib/api-guard';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN', 'POS_CASHIER', 'WAITER']);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const result = await verifyCardCallback(body);

    if (!result.verified) {
      return NextResponse.json(
        {
          verified: false,
          reason: result.reason,
          error:
            result.reason === 'EXPIRED'
              ? 'Die Rückkehr ist abgelaufen (>30 Min). Bitte Zahlung erneut starten.'
              : result.reason === 'MISSING_PARAMS'
                ? 'Unvollständige Rückkehr - Signaturprüfung unmöglich.'
                : 'Ungültige Server-Signatur der Rückkehr.',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({ verified: true });
  } catch (error) {
    return NextResponse.json(
      { verified: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
