import { describe, it, expect } from 'vitest';
import {
  buildRegistration,
  buildAuthorisation,
  buildEndOfDay,
  parseFrames,
  parseStatusInfo,
  toBcd,
  ZVT_CONTROL,
} from '@/lib/payment/zvt-client';
import PaymentAdapterRegistry from '@/lib/payment/adapters/registry';
import { buildDeepLinkFor } from '@/lib/payment/deep-links';
import { getActiveCardPaymentMethod } from '@/lib/payment/methods';

describe('4 Card Payment Providers & ZVT-over-IP Protocol (v0.5.0)', () => {
  it('registriert exakt die 4 freigegebenen Anbieter (kein Stripe, kein Zettle)', () => {
    const all = PaymentAdapterRegistry.getAllAdapters().map((a) => a.type).sort();
    expect(all).toEqual(['SPARKASSE_SPOS', 'SUMUP', 'VR_PAYME', 'ZVT']);
    expect(PaymentAdapterRegistry.getAdapter('STRIPE_TERMINAL')).toBeUndefined();
    expect(PaymentAdapterRegistry.getAdapter('ZETTLE')).toBeUndefined();
  });

  it('baut gültige ZVT-APDUs inkl. 06 50 Kassenschnitt und parst 04 0F BMP-Felder', () => {
    const reg = buildRegistration('123456');
    expect(reg[0]).toBe(ZVT_CONTROL.REGISTRATION[0]);
    expect(reg[1]).toBe(ZVT_CONTROL.REGISTRATION[1]);

    const auth = buildAuthorisation(1250, 42);
    expect(auth[0]).toBe(ZVT_CONTROL.AUTHORISATION[0]);
    expect(auth[1]).toBe(ZVT_CONTROL.AUTHORISATION[1]);

    const eod = buildEndOfDay('000000');
    expect(eod[0]).toBe(0x06);
    expect(eod[1]).toBe(0x50);
    expect(eod[2]).toBe(3);

    const bmpPayload = Buffer.concat([
      Buffer.from([0x27, 0x00]),
      Buffer.from([0x04]), toBcd(1990, 6),
      Buffer.from([0x0b]), toBcd(1234, 3),
      Buffer.from([0x87]), toBcd(77, 2),
      Buffer.from([0x29]), toBcd(65432100, 4),
      Buffer.from([0x60]), toBcd(987654, 3),
    ]);
    const frameBuf = Buffer.concat([Buffer.from([0x04, 0x0f, bmpPayload.length]), bmpPayload]);
    const frames = parseFrames(frameBuf);
    expect(frames).toHaveLength(1);

    const parsed = parseStatusInfo(frames[0].data);
    expect(parsed.resultCode).toBe(0);
    expect(parsed.amountCents).toBe(1990);
    expect(parsed.traceNumber).toBe('001234');
    expect(parsed.receiptNumber).toBe('0077');
    expect(parsed.terminalId).toBe('65432100');
    expect(parsed.authCode).toBe('987654');
  });

  it('erzeugt konsistente Deep-Links mit OpenBon-Branding und leakt keinen apiKey in VR Pay:Me URLs', async () => {
    const emptyCfg = {
      sumupAppId: 'aff-key-1',
      sumupMerchantCode: 'M12345',
      vrPayTerminalId: 'TID-999',
      sparkasseMerchantId: 'SPK-123',
    };

    const sumupUrl = buildDeepLinkFor(
      'sumup',
      { amount: 14.5, title: 'OpenBon Tisch 5', referenceId: 'REF-1', baseUrl: 'http://openbon.local:3000' },
      emptyCfg
    );
    expect(sumupUrl.startsWith('sumupmerchant://pay/1.0?')).toBe(true);
    expect(sumupUrl).toContain('OpenBon');

    const vrAdapter = PaymentAdapterRegistry.getAdapter('VR_PAYME')!;
    const vrRes = await vrAdapter.initiatePayment(
      { amountInCents: 1200, currency: 'EUR', customerReference: 'REF-2', baseUrl: 'http://openbon.local:3000' },
      { type: 'VR_PAYME', vrPayTerminalId: 'TID-999', vrPayApiKey: 'TOP_SECRET_API_KEY' }
    );
    expect(vrRes.kind).toBe('deeplink');
    if (vrRes.kind === 'deeplink') {
      expect(vrRes.url).not.toContain('TOP_SECRET_API_KEY');
      expect(vrRes.url).not.toContain('apiKey');
    }

    const sparkasseUrl = buildDeepLinkFor(
      'sparkasse',
      { amount: 8.0, title: 'OpenBon', referenceId: 'REF-3', baseUrl: 'http://openbon.local:3000' },
      emptyCfg
    );
    expect(sparkasseUrl.startsWith('spos://pay?')).toBe(true);
  });

  it('aktiviert nur konfigurierte und freigeschaltete Zahlarten', () => {
    expect(
      getActiveCardPaymentMethod({
        cardZvtEnabled: true,
        zvtHost: '192.168.1.50',
      } as Parameters<typeof getActiveCardPaymentMethod>[0])
    ).toBe('CARD_TERMINAL');

    expect(
      getActiveCardPaymentMethod({
        cardVrPayEnabled: true,
        vrPayTerminalId: '', // fehlt -> nicht aktiv!
      } as Parameters<typeof getActiveCardPaymentMethod>[0])
    ).toBeNull();

    expect(
      getActiveCardPaymentMethod({
        cardSparkasseEnabled: true,
        sparkasseMerchantId: 'SPK-1',
      } as Parameters<typeof getActiveCardPaymentMethod>[0])
    ).toBe('CARD_SPARKASSE');
  });
});
