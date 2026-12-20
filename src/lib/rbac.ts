import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest, SessionPayload, UserRole } from './auth-session';

export const ALL_STAFF: UserRole[] = ['ADMIN', 'POS_CASHIER', 'WAITER', 'KITCHEN'];
export const ADMIN_ONLY: UserRole[] = ['ADMIN'];
export const ADMIN_POS: UserRole[] = ['ADMIN', 'POS_CASHIER'];
export const ADMIN_POS_WAITER: UserRole[] = ['ADMIN', 'POS_CASHIER', 'WAITER'];
export const ADMIN_KITCHEN: UserRole[] = ['ADMIN', 'KITCHEN'];

export const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  ADMIN: ['*'],
  POS_CASHIER: [
    'orders:create',
    'orders:read',
    'payments:create',
    'payments:read',
    'products:read',
    'categories:read',
    'tokens:manage',
    'cashbook:read',
    'cashbook:write',
    'reports:xbon',
  ],
  WAITER: [
    'orders:create',
    'orders:read',
    'payments:create',
    'payments:read',
    'tables:manage',
    'products:read',
    'categories:read',
    'reports:mine',
  ],
  KITCHEN: [
    'orders:read',
    'kitchen:status_update',
    'products:read',
    'categories:read',
  ],
};

export interface ApiRule {
  prefix?: string;
  pattern?: RegExp;
  roles: UserRole[] | 'PUBLIC';
  methods?: string[];
}

/**
 * Zentrale RBAC-Matrix fuer alle API-Routen (spezifischste Regeln zuerst).
 * Wird sowohl von der Edge-Middleware als auch fuer Defense-in-Depth geprueft.
 */
export const API_RULES: ApiRule[] = [
  // ---- Oeffentlich (ohne Session) ----
  { prefix: '/api/auth/pin', roles: 'PUBLIC' },
  { prefix: '/api/auth/session', roles: 'PUBLIC' },
  { prefix: '/api/auth/initial-setup', roles: 'PUBLIC' },
  { prefix: '/api/config/public', roles: 'PUBLIC' },
  { prefix: '/api/health', roles: 'PUBLIC' },
  { prefix: '/api/receipt', roles: 'PUBLIC', methods: ['GET'] },
  { prefix: '/api/guest/orders', roles: 'PUBLIC', methods: ['POST'] },
  { prefix: '/api/payments/callback', roles: 'PUBLIC' },
  // Oeffentlicher Lese-Katalog fuer Gast-QR & SB-Kiosk (GET liefert nur aktive Artikel)
  { prefix: '/api/products', roles: 'PUBLIC', methods: ['GET'] },
  { prefix: '/api/categories', roles: 'PUBLIC', methods: ['GET'] },
  { prefix: '/api/tables/guest', roles: 'PUBLIC', methods: ['GET'] },

  // ---- Nur ADMIN ----
  { prefix: '/api/system', roles: ADMIN_ONLY },
  { prefix: '/api/backup', roles: ADMIN_ONLY },
  { prefix: '/api/diagnostics', roles: ADMIN_ONLY },
  { prefix: '/api/fiscal', roles: ADMIN_ONLY },
  { prefix: '/api/profiles', roles: ADMIN_ONLY },
  { prefix: '/api/logs', roles: ADMIN_ONLY },
  { prefix: '/api/metrics', roles: ADMIN_ONLY },
  { prefix: '/api/network-ip', roles: ADMIN_ONLY },
  { prefix: '/api/bridge', roles: ADMIN_ONLY },
  { prefix: '/api/config', roles: ADMIN_ONLY },
  { prefix: '/api/products/batch-import', roles: ADMIN_ONLY },
  { prefix: '/api/products/pdf-preview', roles: ADMIN_ONLY },
  { prefix: '/api/products/csv', roles: ADMIN_ONLY },
  { prefix: '/api/products', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/categories', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/printers/scan', roles: ADMIN_ONLY },
  { prefix: '/api/printers', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/print-groups', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/config-lists', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/word-groups', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/tip-profiles', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/taps', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/stock-units', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/inventory', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/procurement', roles: ADMIN_ONLY },
  { prefix: '/api/waiters/settle', roles: ADMIN_ONLY },
  { prefix: '/api/waiters', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/devices', roles: ADMIN_ONLY, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/reports/z-bon', roles: ADMIN_ONLY },
  { prefix: '/api/reports/event-summary', roles: ADMIN_ONLY },
  { pattern: /^\/api\/payments\/[^/]+\/refund$/, roles: ADMIN_ONLY },

  // ---- ADMIN + POS / WAITER ----
  { prefix: '/api/reports/mine', roles: ADMIN_POS_WAITER },
  { prefix: '/api/reports/x-bon', roles: ADMIN_POS },
  { prefix: '/api/reports', roles: ADMIN_ONLY },
  { prefix: '/api/cash-movements', roles: ADMIN_POS },
  { prefix: '/api/tokens', roles: ADMIN_POS, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
  { prefix: '/api/orders/checkout', roles: ADMIN_POS_WAITER },
  { prefix: '/api/orders/repeat', roles: ADMIN_POS_WAITER },
  { pattern: /^\/api\/orders\/[^/]+\/void$/, roles: ADMIN_POS_WAITER },
  { prefix: '/api/payments', roles: ADMIN_POS_WAITER },
  { prefix: '/api/bills/preliminary', roles: ADMIN_POS_WAITER },
  { prefix: '/api/tables/merge', roles: ADMIN_POS_WAITER },
  { prefix: '/api/tables/transfer', roles: ADMIN_POS_WAITER },
  { prefix: '/api/tables/print-markers', roles: ADMIN_ONLY },
  { prefix: '/api/tables', roles: ADMIN_POS_WAITER, methods: ['POST', 'PUT', 'PATCH'] },
  { prefix: '/api/tables', roles: ADMIN_ONLY, methods: ['DELETE'] },
  { prefix: '/api/waiters/checkin', roles: ADMIN_POS_WAITER },
  { prefix: '/api/waiters/logout', roles: ADMIN_POS_WAITER },

  // ---- KDS ----
  { prefix: '/api/kds/mode', roles: ADMIN_KITCHEN, methods: ['POST', 'PUT', 'PATCH'] },
  { prefix: '/api/kds', roles: ALL_STAFF },

  // ---- Alle angemeldeten Personalrollen ----
  { prefix: '/api/orders', roles: ALL_STAFF },
  { prefix: '/api/tables', roles: ALL_STAFF, methods: ['GET'] },
  { prefix: '/api/chat', roles: ALL_STAFF },
  { prefix: '/api/virtual-printer', roles: ALL_STAFF },
  { prefix: '/api/devices', roles: ALL_STAFF, methods: ['GET'] },
  { prefix: '/api/waiters', roles: ALL_STAFF, methods: ['GET'] },
  { prefix: '/api/tokens', roles: ALL_STAFF, methods: ['GET'] },
  { prefix: '/api/inventory', roles: ALL_STAFF, methods: ['GET'] },
  { prefix: '/api/stock-units', roles: ALL_STAFF, methods: ['GET'] },
  { prefix: '/api/taps', roles: ALL_STAFF, methods: ['GET'] },
  { prefix: '/api/printers', roles: ALL_STAFF, methods: ['GET'] },
  { prefix: '/api/print-groups', roles: ALL_STAFF, methods: ['GET'] },
  { prefix: '/api/tip-profiles', roles: ADMIN_POS, methods: ['GET'] },
  { prefix: '/api/config-lists', roles: ALL_STAFF, methods: ['GET'] },
  { prefix: '/api/word-groups', roles: ALL_STAFF, methods: ['GET'] },
];

export function matchApiRule(pathname: string, method: string): ApiRule | null {
  const upperMethod = (method || 'GET').toUpperCase();
  for (const rule of API_RULES) {
    if (rule.prefix && pathname !== rule.prefix && !pathname.startsWith(rule.prefix + '/')) {
      continue;
    }
    if (rule.pattern && !rule.pattern.test(pathname)) continue;
    if (!rule.prefix && !rule.pattern) continue;
    if (rule.methods && !rule.methods.includes(upperMethod)) continue;
    return rule;
  }
  return null;
}

export function ruleAllowsRole(rule: ApiRule, role: UserRole | null | undefined): boolean {
  if (rule.roles === 'PUBLIC') return true;
  if (!role) return false;
  if (role === 'ADMIN') return true;
  return rule.roles.includes(role);
}

/**
 * Prueft, ob eine Rolle in den erlaubten Rollen enthalten ist (ADMIN darf immer alles).
 */
export function hasRequiredRole(userRole: UserRole, allowedRoles: UserRole[]): boolean {
  if (userRole === 'ADMIN') return true;
  return allowedRoles.includes(userRole);
}

/**
 * Zentrale Autorisierungspruefung fuer API-Routen (Defense-in-Depth).
 */
export async function requireAuth(
  req: NextRequest,
  allowedRoles?: UserRole[]
): Promise<{ authorized: true; session: SessionPayload } | { authorized: false; response: NextResponse }> {
  const session = await getSessionFromRequest(req);

  if (!session) {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: 'Nicht autorisiert. Bitte mit gültiger PIN anmelden.', code: 'UNAUTHORIZED' },
        { status: 401 }
      ),
    };
  }

  if (allowedRoles && allowedRoles.length > 0 && !hasRequiredRole(session.role, allowedRoles)) {
    return {
      authorized: false,
      response: NextResponse.json(
        {
          error: `Unzureichende Berechtigung. Erforderliche Rolle: ${allowedRoles.join(', ')} (Ihre Rolle: ${session.role})`,
          code: 'FORBIDDEN',
        },
        { status: 403 }
      ),
    };
  }

  return { authorized: true, session };
}
