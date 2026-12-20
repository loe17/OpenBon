import crypto from 'crypto';

/**
 * Digitaler Kassenbeleg / E-Bon Generator.
 * Erstellt eindeutige, kryptografisch signierte Beleg-Codes fuer den
 * papierlosen Belegabruf via QR-Code & NFC (Vereins- & Festbetrieb).
 */
export function generateDigitalReceiptCode(invoiceNumber: string, createdAt: Date = new Date()): string {
  const secret =
    process.env.RECEIPT_SIGNING_SECRET?.trim() ||
    String((globalThis as Record<string, unknown>).__OPENBON_RECEIPT_SECRET__ || '').trim() ||
    process.env.LICENSE_HMAC_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    String((globalThis as Record<string, unknown>).__OPENBON_JWT_SECRET__ || '').trim() ||
    (process.env.VITEST || process.env.NODE_ENV === 'test'
      ? 'OPENBON-TEST-RECEIPT-SECRET-MIN-16'
      : '');

  if (!secret || secret.length < 16) {
    throw new Error(
      '[E-BON] Kein Signaturschluessel verfuegbar (RECEIPT_SIGNING_SECRET / SESSION_SECRET min. 16 Zeichen).'
    );
  }

  const rand = crypto.randomBytes(16).toString('hex').toUpperCase();
  const payload = `${invoiceNumber}:${createdAt.getTime()}:${rand}`;
  const hash = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex')
    .substring(0, 16)
    .toUpperCase();
  return `EBON-${hash.substring(0, 4)}-${hash.substring(4, 8)}-${hash.substring(8, 12)}-${hash.substring(12, 16)}`;
}

export { isExternalBridgeUrl, buildReceiptUrl } from './digital-receipt-url';
