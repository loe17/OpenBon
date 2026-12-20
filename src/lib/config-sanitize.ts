/**
 * Entfernt saemtliche geheimen Konfigurationsfelder, bevor eine EventConfig
 * an Clients gesendet wird (sowohl Socket.IO-Broadcasts als auch Admin-GET/POST).
 */
const BROADCAST_SENSITIVE_KEYS = new Set([
  'vrPayApiKey',
  'vrPayTerminalId',
  'zvtHost',
  'zvtPort',
  'zvtPassword',
  'sessionSecret',
  'receiptSigningSecret',
  'webhostingSyncToken',
  'adminPin',
  'posPin',
  'kitchenPin',
  'waiterPin',
]);

const ADMIN_SECRET_KEYS = new Set([
  'sessionSecret',
  'receiptSigningSecret',
  'vrPayApiKey',
  'zvtPassword',
  'webhostingSyncToken',
  'adminPin',
  'posPin',
  'kitchenPin',
  'waiterPin',
]);

export function sanitizeConfigForBroadcast<T extends Record<string, unknown>>(
  config: T
): Record<string, unknown> {
  if (!config || typeof config !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (BROADCAST_SENSITIVE_KEYS.has(key)) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Bereinigt die EventConfig fuer den Admin-Browser:
 * Secrets und PBKDF2-PIN-Hashes verlassen den Server niemals; stattdessen
 * werden boolesche Status-Indikatoren mitgegeben.
 */
export function sanitizeConfigForAdmin<T extends Record<string, unknown>>(
  config: T
): Record<string, unknown> {
  if (!config || typeof config !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (ADMIN_SECRET_KEYS.has(key)) continue;
    out[key] = value;
  }
  // Explizite Status-Flags statt Klartext-Secrets/Hashes
  out.hasAdminPin = Boolean(typeof config.adminPin === 'string' && config.adminPin.trim().length > 0);
  out.hasPosPin = Boolean(typeof config.posPin === 'string' && config.posPin.trim().length > 0);
  out.hasKitchenPin = Boolean(typeof config.kitchenPin === 'string' && config.kitchenPin.trim().length > 0);
  out.hasWaiterPin = Boolean(typeof config.waiterPin === 'string' && config.waiterPin.trim().length > 0);
  out.hasVrPayApiKey = Boolean(typeof config.vrPayApiKey === 'string' && config.vrPayApiKey.trim().length > 0);
  out.hasZvtPassword = Boolean(typeof config.zvtPassword === 'string' && config.zvtPassword.trim().length > 0);
  out.hasWebhostingSyncToken = Boolean(
    typeof config.webhostingSyncToken === 'string' && config.webhostingSyncToken.trim().length > 0
  );
  // Leere Eingabefelder fuer optionale PIN-Aenderung im Admin-UI
  out.adminPin = '';
  out.posPin = '';
  out.kitchenPin = '';
  out.waiterPin = '';
  return out;
}
