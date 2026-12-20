import { NextResponse } from 'next/server';
import prisma from '@/lib/db';
import PaymentAdapterRegistry from '@/lib/payment/adapters/registry';
import { requireApiAuth } from '@/lib/api-guard';
import type { PaymentProviderType, ProviderConfiguration, PaymentRequest } from '@/lib/payment/types';

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, ['ADMIN', 'POS_CASHIER', 'WAITER']);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const {
      provider,
      amountCents,
      orderId,
      tableId,
      waiterName,
      deviceId,
      title,
      context,
      idempotencyKey,
    } = body;

    if (!provider || !amountCents || amountCents <= 0) {
      return NextResponse.json(
        { error: 'Provider und ein positiver Betrag in Cent sind erforderlich.' },
        { status: 400 }
      );
    }

    const config = await prisma.eventConfig.findUnique({ where: { id: 'default' } });
    if (!config) {
      return NextResponse.json({ error: 'Systemkonfiguration nicht gefunden' }, { status: 500 });
    }

    const providerType = String(provider).toUpperCase().replace(/^CARD_/, '') as PaymentProviderType;
    const adapter = PaymentAdapterRegistry.getAdapter(providerType);
    if (!adapter) {
      return NextResponse.json({ error: `Nicht unterstützter Zahlungsanbieter: ${provider}` }, { status: 400 });
    }

    const providerConfig: ProviderConfiguration = {
      type: adapter.type,
      sumupAppId: config.sumupAppId,
      sumupMerchantCode: config.sumupMerchantCode,
      vrPayApiKey: config.vrPayApiKey,
      vrPayTerminalId: config.vrPayTerminalId,
      sparkasseMerchantId: config.sparkasseMerchantId,
      zvtHost: config.zvtHost,
      zvtPort: config.zvtPort,
      zvtPassword: config.zvtPassword,
    };

    const idemKey = idempotencyKey || `PAY-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    const session = await prisma.paymentSession.create({
      data: {
        provider: adapter.type,
        status: 'PENDING',
        amountCents: Math.round(amountCents),
        currency: config.currency || 'EUR',
        orderId,
        tableId,
        deviceId,
        waiterName: waiterName || auth.session.waiterName || 'Bedienung',
        customerReference: idemKey,
        idempotencyKey: idemKey,
        contextJson: context ? JSON.stringify(context) : null,
        expiresAt,
      },
    });

    const paymentReq: PaymentRequest = {
      orderId,
      tableId,
      deviceId,
      waiterName: waiterName || auth.session.waiterName,
      amountInCents: Math.round(amountCents),
      currency: config.currency || 'EUR',
      customerReference: session.id,
      title: title || `OpenBon #${orderId || tableId || 'Direkt'}`,
      baseUrl: config.baseUrl || 'http://openbon.local',
      context,
    };

    const initResult = await adapter.initiatePayment(paymentReq, providerConfig);

    if (initResult.kind === 'sync') {
      const syncStatus = initResult.result.status;
      await prisma.paymentSession.update({
        where: { id: session.id },
        data: {
          status: syncStatus,
          authCode: initResult.result.authCode,
          externalTxId: initResult.result.externalTransactionId,
          errorMessage: initResult.result.errorMessage,
          resolvedAt: new Date(),
        },
      });
      if (syncStatus === 'SUCCESS' && global.io) {
        global.io.emit('payment:completed', {
          sessionId: session.id,
          orderId: session.orderId,
          tableId: session.tableId,
          amountCents: session.amountCents,
          amount: session.amountCents / 100,
          status: 'SUCCESS',
        });
      }
    } else if (global.io) {
      // Geht durch server.js Default-Deny nur an staff_room (keine Secrets enthalten)
      global.io.emit('payment:session_created', {
        sessionId: session.id,
        status: session.status,
        amountCents: session.amountCents,
        currency: session.currency,
        provider: adapter.type,
        orderId: session.orderId,
        tableId: session.tableId,
        deviceId: session.deviceId,
        waiterName: session.waiterName,
        title: paymentReq.title,
        initiate: initResult,
        initiatedAt: session.initiatedAt,
      });
    }

    return NextResponse.json({
      sessionId: session.id,
      status: initResult.kind === 'sync' ? initResult.result.status : session.status,
      idempotencyKey: idemKey,
      initiate: initResult,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
