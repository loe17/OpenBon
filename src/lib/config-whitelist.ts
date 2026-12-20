import { hashPin, isWeakPin } from './auth-pin';

/**
 * Zentrale Feld-Whitelist und Sanitisierung fuer EventConfig-Eingaben.
 * Wird von /api/config (POST/PUT/PATCH) UND /api/backup (Restore) verwendet.
 */
export const ALLOWED_CONFIG_FIELDS = [
  'name',
  'currency',
  'taxRateNormal',
  'taxRateReduced',
  'trainingMode',
  'trayMaxItems',
  'adminPin',
  'posPin',
  'kitchenPin',
  'waiterPin',
  'enableVirtualPrinters',
  'enableTax',
  'enableCourses',
  'enableDigitalReceipt',
  'enableAgeVerificationAlerts',
  'enableDigitalReceiptQr',
  'enableNfc',
  'enableNfcWaiter',
  'enableNfcPos',
  'enableGuestSelfOrder',
  'enableKioskMode',
  'lockStartScreen',
  'activeTheme',
  'waiterAutoLockMinutes',
  'activeCardProvider',
  'receiptHeader',
  'receiptSubHeader',
  'receiptFooterText',
  'addressStreet',
  'addressCity',
  'taxNumber',
  'vatId',
  'receiptShowTimestamp',
  'receiptShowWaiter',
  'receiptShowTable',
  'receiptShowTse',
  'receiptTableFontSize',
  'receiptItemFontSize',
  'receiptOptionsFontSize',
  'receiptMetaFontSize',
  'receiptFoodTableFontSize',
  'receiptFoodItemFontSize',
  'receiptFoodOptionsFontSize',
  'receiptDrinkTableFontSize',
  'receiptDrinkItemFontSize',
  'receiptDrinkOptionsFontSize',
  'tableMarkerFontSize',
  'receiptTemplate',
  'receiptFoodTemplate',
  'receiptDrinkTemplate',
  'autoBackupEnabled',
  'autoBackupIntervalMinutes',
  'receiptSingleItemKitchenSlips',
  'receiptSingleItemFoodSlips',
  'receiptSingleItemDrinkSlips',
  'receiptFoodShowHeader',
  'receiptFoodShowTable',
  'receiptFoodShowWaiter',
  'receiptFoodShowTimestamp',
  'receiptFoodShowOptions',
  'receiptDrinkShowHeader',
  'receiptDrinkShowTable',
  'receiptDrinkShowWaiter',
  'receiptDrinkShowTimestamp',
  'receiptDrinkShowOptions',
  'lowStockAlertPrinterId',
  'receiptPrinterId',
  'enableWaiterReceiptPrint',
  'enablePosReceiptPrint',
  'enablePaperNearEndWarning',
  'enableOrderPrintDelay',
  'orderPrintDelaySeconds',
  'kdsControlsPrinting',
  'kdsPrintDelayTicket',
  'kdsNotifyWaitersOnReady',
  'cardSumupEnabled',
  'cardVrPayEnabled',
  'cardSparkasseEnabled',
  'cardZvtEnabled',
  'sumupMerchantCode',
  'sumupAppId',
  'vrPayApiKey',
  'vrPayTerminalId',
  'sparkasseMerchantId',
  'zvtHost',
  'zvtPort',
  'zvtPassword',
  'baseUrl',
  'webhostingSyncToken',
  'initialPinSet',
  'tseProvider',
  'tseSerialNumber',
  'datevConsultantNumber',
  'datevClientNumber',
  'datevCashAccount',
  'aisles',
  'tablePlanLandmarks',
  'tokenSequence',
  'invoiceSequence',
  'orderSequence',
] as const;

export const CONFIG_NUMERIC_FIELDS = new Set<string>([
  'taxRateNormal',
  'taxRateReduced',
  'trayMaxItems',
  'receiptTableFontSize',
  'receiptItemFontSize',
  'receiptOptionsFontSize',
  'receiptMetaFontSize',
  'receiptFoodTableFontSize',
  'receiptFoodItemFontSize',
  'receiptFoodOptionsFontSize',
  'receiptDrinkTableFontSize',
  'receiptDrinkItemFontSize',
  'receiptDrinkOptionsFontSize',
  'tableMarkerFontSize',
  'autoBackupIntervalMinutes',
  'waiterAutoLockMinutes',
  'orderPrintDelaySeconds',
  'zvtPort',
  'tokenSequence',
  'invoiceSequence',
  'orderSequence',
]);

export const CONFIG_BOOLEAN_FIELDS = new Set<string>([
  'autoBackupEnabled',
  'trainingMode',
  'enableVirtualPrinters',
  'enableTax',
  'enableCourses',
  'enableDigitalReceipt',
  'enableAgeVerificationAlerts',
  'enableDigitalReceiptQr',
  'enableNfc',
  'enableNfcWaiter',
  'enableNfcPos',
  'enableGuestSelfOrder',
  'enableKioskMode',
  'lockStartScreen',
  'receiptShowTimestamp',
  'receiptShowWaiter',
  'receiptShowTable',
  'receiptShowTse',
  'receiptSingleItemKitchenSlips',
  'receiptSingleItemFoodSlips',
  'receiptSingleItemDrinkSlips',
  'receiptFoodShowHeader',
  'receiptFoodShowTable',
  'receiptFoodShowWaiter',
  'receiptFoodShowTimestamp',
  'receiptFoodShowOptions',
  'receiptDrinkShowHeader',
  'receiptDrinkShowTable',
  'receiptDrinkShowWaiter',
  'receiptDrinkShowTimestamp',
  'receiptDrinkShowOptions',
  'initialPinSet',
  'enableWaiterReceiptPrint',
  'enablePosReceiptPrint',
  'enablePaperNearEndWarning',
  'enableOrderPrintDelay',
  'kdsControlsPrinting',
  'kdsPrintDelayTicket',
  'kdsNotifyWaitersOnReady',
  'cardSumupEnabled',
  'cardVrPayEnabled',
  'cardSparkasseEnabled',
  'cardZvtEnabled',
]);

/** Niemals ueberschreibbare Laufzeit-Geheimfelder */
export const FORBIDDEN_RESTORE_FIELDS = new Set<string>([
  'sessionSecret',
  'receiptSigningSecret',
]);

export function sanitizeConfigInput(body: Record<string, unknown>): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  if (!body || typeof body !== 'object') return data;
  for (const field of ALLOWED_CONFIG_FIELDS) {
    if (!(field in body)) continue;
    const value = body[field];
    if (value === undefined) continue;
    if (FORBIDDEN_RESTORE_FIELDS.has(field)) continue;

    if (CONFIG_NUMERIC_FIELDS.has(field)) {
      const num = Number(value);
      if (Number.isFinite(num)) data[field] = num;
      continue;
    }
    if (CONFIG_BOOLEAN_FIELDS.has(field)) {
      if (typeof value === 'string') {
        data[field] = value.toLowerCase() === 'true' || value === '1';
      } else {
        data[field] = Boolean(value);
      }
      continue;
    }
    if (value === null) {
      data[field] = null;
      continue;
    }
    data[field] = String(value);
  }
  return data;
}

const PIN_FIELDS = ['adminPin', 'posPin', 'kitchenPin', 'waiterPin'] as const;

/**
 * Validiert und hasht Klartext-PINs als PBKDF2-Hashes.
 * Leere Zeichenketten oder unveraenderte Platzhalter werden entfernt, damit
 * gespeicherte PINs nicht versehentlich geloescht werden.
 */
export function hashPlaintextConfigPins(
  data: Record<string, unknown>,
  options: { allowWeakInRestore?: boolean } = {}
): Record<string, unknown> {
  for (const field of PIN_FIELDS) {
    if (!(field in data)) continue;
    const raw = data[field];
    if (typeof raw !== 'string' || !raw.trim()) {
      delete data[field];
      continue;
    }
    const trimmed = raw.trim();
    if (trimmed.startsWith('$pbkdf2$')) {
      continue;
    }
    if (!options.allowWeakInRestore && isWeakPin(trimmed)) {
      throw new Error(
        `Ungültige PIN für "${field}": Mindestens 6 Ziffern (6–12) und keine einfache Zahlenfolge.`
      );
    }
    data[field] = hashPin(trimmed);
  }
  return data;
}
