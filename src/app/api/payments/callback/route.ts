import { NextResponse } from 'next/server';
import prisma from '@/lib/db';
import PaymentAdapterRegistry from '@/lib/payment/adapters/registry';
import { logSystemActionSafe } from '@/lib/action-logger';
import type { PaymentResult } from '@/lib/payment/types';

/**
 * Callback-Zustandsmaschine fuer Mobile-Deep-Link-Provider (SumUp, VR Pay:Me, Sparkasse S-POS):
 * App-to-App-Callbacks setzen eine Session hoechstens auf REPORTED_SUCCESS und
 * erfordern die Bestaetigung der angemeldeten Bedienung/Kasse (CONFIRM_REPORTED).
 */
async function processCallback(params: Record<string, string>) {
  const providerKey = params['smp-status'] ? 'SUMUP' : params.provider || 'SUMUP';
  const adapter =
    PaymentAdapterRegistry.getAdapter(providerKey) || PaymentAdapterRegistry.getAdapter('SUMUP');

  const adapterResult: PaymentResult = adapter
    ? adapter.handleCallback(params)
    : {
        status: params.status === 'success' ? 'SUCCESS' : 'FAILED',
        customerReference: params.referenceId || params.orderId,
        authCode: params.authCode,
        externalTransactionId: params.authCode,
        errorMessage: params.error,
      };

  const effectiveStatus = adapterResult.status === 'SUCCESS' ? 'REPORTED_SUCCESS' : adapterResult.status;
  const ref =
    adapterResult.customerReference || params.referenceId || params.orderId || params.reference || '';

  let session = null;
  if (ref) {
    session = await prisma.paymentSession.findFirst({
      where: {
        OR: [{ id: ref }, { customerReference: ref }, { idempotencyKey: ref }, { orderId: ref }],
      },
    });
  }

  if (session && session.status !== 'SUCCESS') {
    session = await prisma.paymentSession.update({
      where: { id: session.id },
      data: {
        status: effectiveStatus,
        authCode: adapterResult.authCode || session.authCode,
        externalTxId: adapterResult.externalTransactionId || session.externalTxId,
        errorMessage: effectiveStatus === 'REPORTED_SUCCESS' ? null : adapterResult.errorMessage,
        resolvedAt: new Date(),
      },
    });

    if (effectiveStatus === 'REPORTED_SUCCESS') {
      await logSystemActionSafe(() => ({
        action: 'PAYMENT_REPORTED',
        category: 'SALES',
        actor: session!.waiterName || 'App-to-App',
        details: `App-to-App Erfolgsmeldung (${session!.provider}) für ${(session!.amountCents / 100).toFixed(2)} € empfangen – wartet auf Bestätigung.`,
        metadata: {
          sessionId: session!.id,
          provider: session!.provider,
          amountCents: session!.amountCents,
        },
      }));
    }
  }

  return { result: { ...adapterResult, status: effectiveStatus }, verified: false, session };
}

export async function GET(req: Request) {
  try {
    const { checkSimpleRateLimit, registerSimpleAttempt, getClientKey } = await import('@/lib/rate-limiter');
    const rlKey = getClientKey(req, 'payments-callback');
    const rl = checkSimpleRateLimit(rlKey, 60, 60 * 1000, 5 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json({ error: 'Zu viele Callback-Anfragen.' }, { status: 429 });
    }
    registerSimpleAttempt(rlKey);

    const { searchParams } = new URL(req.url);
    const params: Record<string, string> = {};
    searchParams.forEach((v, k) => {
      params[k] = v;
    });

    const { result, verified, session } = await processCallback(params);
    return NextResponse.json({
      success: false,
      reportedSuccess: result.status === 'REPORTED_SUCCESS',
      status: result.status,
      requiresCashierConfirmation: result.status === 'REPORTED_SUCCESS',
      result,
      verified,
      sessionId: session?.id || null,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const { checkSimpleRateLimit, registerSimpleAttempt, getClientKey } = await import('@/lib/rate-limiter');
    const rlKey = getClientKey(req, 'payments-callback');
    const rl = checkSimpleRateLimit(rlKey, 60, 60 * 1000, 5 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json({ error: 'Zu viele Callback-Anfragen.' }, { status: 429 });
    }
    registerSimpleAttempt(rlKey);

    const body = await req.json();
    const { result, verified, session } = await processCallback(body);
    return NextResponse.json({
      success: false,
      reportedSuccess: result.status === 'REPORTED_SUCCESS',
      status: result.status,
      requiresCashierConfirmation: result.status === 'REPORTED_SUCCESS',
      result,
      verified,
      sessionId: session?.id || null,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
