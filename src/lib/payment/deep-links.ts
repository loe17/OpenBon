/**
 * Spec 4.1 / 4.2 / 4.3: App-to-App Deep Linking fuer SumUp, VR-Pay Me und Sparkasse S-POS.
 *
 * Alle Builder sind reine Funktionen ohne Seiteneffekte, damit sie in der
 * Test-Suite ohne Geraet geprueft werden koennen.
 */

export interface DeepLinkContext {
  /** Zahlbetrag in Euro, z. B. 12.5 */
  amount: number;
  /** Beschreibung, z. B. "OpenBon Tisch 14" */
  title: string;
  /** Interne Zahlungs-/Bestell-Referenz fuer den Callback */
  referenceId: string;
  /** Basis-URL des Servers, z. B. http://openbon.local */
  baseUrl: string;
  currency?: string;
  /**
   * N2.1: Serverseitige Signatur des Ruecksprung-Callbacks (ts+sig). Wird
   * vom /api/payments/card Handler beigefuegt und von der Callback-Seite
   * verifiziert - ohne gueltige Signatur gilt die App-Rueckkehr als
   * nicht autorisiert.
   */
  callbackSignature?: { ts: string; sig: string } | null;
}

export interface SumUpConfig {
  affiliateKey: string | null;
  merchantCode?: string | null;
}

export interface VrPayConfig {
  terminalId: string | null;
}

export interface SparkasseConfig {
  merchantId: string | null;
}

/** Betrag im von den Apps erwarteten Format: Punkt als Dezimaltrenner, 2 Nachkommastellen */
export function formatDeepLinkAmount(amount: number): string {
  return (Math.round(amount * 100) / 100).toFixed(2);
}

/**
 * Serialisiert Query-Parameter nach RFC 3986.
 *
 * `URLSearchParams` kodiert Leerzeichen als "+" (application/x-www-form-urlencoded).
 * Die Custom-URI-Schemes der Zahl-Apps interpretieren "+" jedoch nicht zuverlässig
 * als Leerzeichen – ein Titel wie "OpenBon Tisch 14" käme dort als
 * "OpenBon+Tisch+14" an. Deshalb wird durchgängig %20 verwendet.
 */
export function encodeQuery(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
}

export function buildCallbackUrl(
  baseUrl: string,
  referenceId: string,
  provider: string,
  status: 'success' | 'failed' = 'success',
  callbackSignature?: { ts: string; sig: string } | null
): string {
  const normalized = baseUrl.replace(/\/+$/, '');
  const params: Record<string, string> = {
    orderId: referenceId,
    provider,
    status,
  };
  if (callbackSignature) {
    params.ts = callbackSignature.ts;
    params.sig = callbackSignature.sig;
  }
  return `${normalized}/waiter/payment/callback?${encodeQuery(params)}`;
}

/** Spec 4.1: sumupmerchant://pay/1.0 */
export function buildSumUpDeepLink(ctx: DeepLinkContext, config: SumUpConfig): string {
  const successCb = buildCallbackUrl(ctx.baseUrl, ctx.referenceId, 'sumup', 'success', ctx.callbackSignature);
  const failCb = buildCallbackUrl(ctx.baseUrl, ctx.referenceId, 'sumup', 'failed', ctx.callbackSignature);
  const affiliateKey = config.affiliateKey ?? config.merchantCode ?? '';
  const params = encodeQuery({
    'affiliate-key': affiliateKey,
    'app-id': affiliateKey,
    total: formatDeepLinkAmount(ctx.amount),
    amount: formatDeepLinkAmount(ctx.amount),
    currency: ctx.currency ?? 'EUR',
    title: ctx.title,
    'foreign-tx-id': ctx.referenceId,
    callback: successCb,
    callbacksuccess: successCb,
    callbackfail: failCb,
  });
  return `sumupmerchant://pay/1.0?${params}`;
}

/** Spec 4.2: vrpayme://payment */
export function buildVrPayDeepLink(ctx: DeepLinkContext, config: VrPayConfig): string {
  const successCb = buildCallbackUrl(ctx.baseUrl, ctx.referenceId, 'vrpay', 'success', ctx.callbackSignature);
  const failCb = buildCallbackUrl(ctx.baseUrl, ctx.referenceId, 'vrpay', 'failed', ctx.callbackSignature);
  const amountCents = String(Math.round(ctx.amount * 100));
  const params = encodeQuery({
    terminalId: config.terminalId ?? '',
    amount: amountCents,
    amountDecimal: formatDeepLinkAmount(ctx.amount),
    currency: ctx.currency ?? 'EUR',
    userReference: ctx.referenceId,
    reference: ctx.referenceId,
    purpose: ctx.title,
    callbackSuccess: successCb,
    callbackFailure: failCb,
    callback: successCb,
  });
  return `vrpayme://payment?${params}`;
}

/** Spec 4.3.1: Sparkasse S-POS (SoftPOS auf dem Smartphone) */
export function buildSparkasseDeepLink(ctx: DeepLinkContext, config: SparkasseConfig): string {
  const callback = buildCallbackUrl(ctx.baseUrl, ctx.referenceId, 'sparkasse', 'success', ctx.callbackSignature);
  const amountCents = String(Math.round(ctx.amount * 100));
  const params = encodeQuery({
    amount: formatDeepLinkAmount(ctx.amount),
    amountInCents: amountCents,
    currency: ctx.currency ?? 'EUR',
    merchantId: config.merchantId ?? '',
    receiptId: ctx.referenceId,
    reference: ctx.referenceId,
    description: ctx.title,
    callbackUrl: callback,
    callback,
  });
  return `spos://pay?${params}`;
}

export type CardProvider = 'sumup' | 'vrpay' | 'sparkasse';

export interface TerminalConfigBundle {
  sumupAppId: string | null;
  sumupMerchantCode: string | null;
  vrPayTerminalId: string | null;
  sparkasseMerchantId: string | null;
}

export function buildDeepLinkFor(
  provider: CardProvider,
  ctx: DeepLinkContext,
  config: TerminalConfigBundle
): string {
  switch (provider) {
    case 'sumup':
      return buildSumUpDeepLink(ctx, {
        affiliateKey: config.sumupAppId,
        merchantCode: config.sumupMerchantCode,
      });
    case 'vrpay':
      return buildVrPayDeepLink(ctx, { terminalId: config.vrPayTerminalId });
    case 'sparkasse':
      return buildSparkasseDeepLink(ctx, { merchantId: config.sparkasseMerchantId });
  }
}

export const PAYMENT_METHOD_TO_PROVIDER: Record<string, CardProvider | 'zvt' | undefined> = {
  CARD_SUMUP: 'sumup',
  CARD_VRPAY: 'vrpay',
  CARD_SPARKASSE: 'sparkasse',
  CARD_TERMINAL: 'zvt',
};
