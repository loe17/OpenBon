import { describe, it, expect } from 'vitest';
import { matchApiRule, ruleAllowsRole } from '@/lib/rbac';
import { sanitizeConfigForAdmin, sanitizeConfigForBroadcast } from '@/lib/config-sanitize';
import { isExternalBridgeUrl } from '@/lib/webhosting-push';
import { signSessionToken, verifySessionToken, revokeSessionToken } from '@/lib/auth-session';

describe('Security, Central RBAC Matrix & Session Revocation (v0.5.0)', () => {
  it('erzwingt ADMIN-only auf kritischen Endpunkten und blockiert Nicht-Admins', () => {
    const adminOnlyRoutes = [
      { path: '/api/bridge/menu-upload', method: 'POST' },
      { path: '/api/bridge/sync-menu', method: 'POST' },
      { path: '/api/products/batch-import', method: 'POST' },
      { path: '/api/products/pdf-preview', method: 'POST' },
      { path: '/api/config', method: 'POST' },
      { path: '/api/system/reset', method: 'POST' },
      { path: '/api/system/update', method: 'POST' },
      { path: '/api/payments/pay-123/refund', method: 'POST' },
      { path: '/api/backup', method: 'GET' },
      { path: '/api/fiscal/datev', method: 'GET' },
    ];

    for (const r of adminOnlyRoutes) {
      const rule = matchApiRule(r.path, r.method);
      expect(rule, `Regel fehlt für ${r.method} ${r.path}`).not.toBeNull();
      expect(ruleAllowsRole(rule!, 'ADMIN')).toBe(true);
      expect(ruleAllowsRole(rule!, 'WAITER')).toBe(false);
      expect(ruleAllowsRole(rule!, 'POS_CASHIER')).toBe(false);
      expect(ruleAllowsRole(rule!, 'KITCHEN')).toBe(false);
      expect(ruleAllowsRole(rule!, null)).toBe(false);
    }
  });

  it('erlaubt öffentlichen Lesezugriff nur auf Katalog/Health/Gast-Endpunkte', () => {
    for (const r of [
      { path: '/api/health', method: 'GET' },
      { path: '/api/config/public', method: 'GET' },
      { path: '/api/products', method: 'GET' },
      { path: '/api/categories', method: 'GET' },
      { path: '/api/guest/orders', method: 'POST' },
    ]) {
      const rule = matchApiRule(r.path, r.method);
      expect(rule).not.toBeNull();
      expect(ruleAllowsRole(rule!, null)).toBe(true);
    }

    // Schreiben auf /api/products bleibt strikt ADMIN-only
    const writeRule = matchApiRule('/api/products', 'POST');
    expect(writeRule).not.toBeNull();
    expect(ruleAllowsRole(writeRule!, null)).toBe(false);
    expect(ruleAllowsRole(writeRule!, 'WAITER')).toBe(false);
    expect(ruleAllowsRole(writeRule!, 'ADMIN')).toBe(true);
  });

  it('entfernt sämtliche Secrets & PIN-Hashes aus Admin- und Broadcast-Config', () => {
    const raw = {
      name: 'Dorffest',
      adminPin: '$pbkdf2$100000$salt$hash',
      posPin: '$pbkdf2$100000$salt$hash2',
      kitchenPin: '$pbkdf2$100000$salt$hash3',
      waiterPin: '$pbkdf2$100000$salt$hash4',
      vrPayApiKey: 'super-secret-vrpay-key',
      zvtPassword: '123456',
      sessionSecret: 'jwt-secret-xyz',
      receiptSigningSecret: 'hmac-secret-xyz',
      webhostingSyncToken: 'bridge-token-xyz',
    };

    const adminSafe = sanitizeConfigForAdmin(raw);
    expect(adminSafe.adminPin).toBe('');
    expect(adminSafe.hasAdminPin).toBe(true);
    expect(adminSafe.hasVrPayApiKey).toBe(true);
    expect(adminSafe.hasZvtPassword).toBe(true);
    expect(adminSafe.vrPayApiKey).toBeUndefined();
    expect(adminSafe.zvtPassword).toBeUndefined();
    expect(adminSafe.sessionSecret).toBeUndefined();
    expect(adminSafe.receiptSigningSecret).toBeUndefined();
    expect(adminSafe.webhostingSyncToken).toBeUndefined();

    const broadcastSafe = sanitizeConfigForBroadcast(raw);
    expect(broadcastSafe.adminPin).toBeUndefined();
    expect(broadcastSafe.vrPayApiKey).toBeUndefined();
    expect(broadcastSafe.zvtPassword).toBeUndefined();
    expect(broadcastSafe.name).toBe('Dorffest');
  });

  it('blockiert SSRF-Ziele in Webhosting-Bridge-URLs', () => {
    expect(isExternalBridgeUrl('http://127.0.0.1:3000')).toBe(false);
    expect(isExternalBridgeUrl('http://localhost/admin')).toBe(false);
    expect(isExternalBridgeUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isExternalBridgeUrl('http://192.168.1.10/api')).toBe(false);
    expect(isExternalBridgeUrl('http://10.0.0.5/hook')).toBe(false);
    expect(isExternalBridgeUrl('https://bon.mein-verein.de')).toBe(true);
  });

  it('widerruft Sessions kryptografisch serverseitig via RevokedSession', async () => {
    const token = await signSessionToken({
      role: 'ADMIN',
      waiterName: 'TestAdmin',
      deviceId: 'dev-revoke-test',
    });
    const validBefore = await verifySessionToken(token);
    expect(validBefore).not.toBeNull();
    expect(validBefore?.role).toBe('ADMIN');

    await revokeSessionToken(token);
    const afterRevoke = await verifySessionToken(token);
    expect(afterRevoke).toBeNull();
  });
});
