/**
 * Reiner URL-Helfer fuer digitale Kassenbelege (E-Bon) mit SSRF-Schutz.
 * Plattformunabhaengig (Client- & Server-kompatibel, ohne Node.js fs/crypto).
 */

function isPrivateOrLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === 'openbon.local' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '::'
  ) {
    return true;
  }
  // IPv4 private / loopback / link-local / CGNAT
  if (/^127\./.test(h)) return true;
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(h)) return true;
  if (/^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\./.test(h)) return true;
  // IPv6 ULA (fc00::/7) und Link-Local (fe80::/10)
  if (/^(fc|fd|fe8|fe9|fea|feb)/i.test(h) && h.includes(':')) return true;
  return false;
}

export function isExternalBridgeUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (isPrivateOrLocalHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function buildReceiptUrl(baseUrl: string, receiptCode: string): string {
  const cleanBase = (baseUrl || '').replace(/\/+$/, '');
  if (isExternalBridgeUrl(cleanBase)) {
    return `${cleanBase}/?code=${encodeURIComponent(receiptCode)}`;
  }
  return `${cleanBase}/receipt/${encodeURIComponent(receiptCode)}`;
}
