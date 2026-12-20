import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  verifySessionToken,
  SESSION_COOKIE_NAME,
  SESSION_LEGACY_COOKIE_NAME,
} from '@/lib/auth-session';
import { matchApiRule, ruleAllowsRole } from '@/lib/rbac';

// Oeffentliche API-Pfade fuer schnellen Einstieg (ergaenzend zur zentralen API_RULES-Matrix)
export const PUBLIC_PATHS = [
  '/api/auth/pin',
  '/api/auth/session',
  '/api/auth/initial-setup',
  '/api/config/public',
  '/api/health',
  '/api/receipt',
  '/api/guest/orders',
  '/api/payments/callback',
  '/api/tables/guest',
];

function getTrustedOrigins(): string[] {
  const raw = process.env.TRUSTED_ORIGINS || '';
  return raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
}

/**
 * CSRF-Origin-Pruefung fuer mutierende Anfragen.
 * Lehnt fremde Origins und unparsbare/null Origins konsequent mit 403 ab.
 */
function checkCsrfOrigin(req: NextRequest): NextResponse | null {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return null;
  }

  const originHeader = req.headers.get('origin');
  const referer = req.headers.get('referer');
  if (!originHeader && !referer) {
    return null; // Nicht-Browser-Kontext (curl, App-to-App, Tests) -> Node-Guards greifen
  }

  const requestHost = (req.headers.get('host') || '').toLowerCase();
  if (!requestHost) return null;

  const rawSource = originHeader || referer || '';
  if (rawSource.trim().toLowerCase() === 'null') {
    return NextResponse.json(
      { error: 'Anfrage mit ungültigem Origin (null) wegen CSRF-Schutz abgelehnt.' },
      { status: 403 }
    );
  }

  let sourceHost = '';
  try {
    sourceHost = new URL(rawSource).host.toLowerCase();
  } catch {
    return NextResponse.json(
      { error: 'Anfrage mit ungültigem Origin-Header abgelehnt.' },
      { status: 403 }
    );
  }

  const sameHost = sourceHost === requestHost;
  const trusted = getTrustedOrigins().includes(sourceHost);

  if (!sameHost && !trusted) {
    console.warn(
      `[MIDDLEWARE] Mutierender Request von fremdem Origin abgelehnt: ${sourceHost} -> ${requestHost} ${req.nextUrl.pathname}`
    );
    return NextResponse.json(
      { error: 'Anfrage wurde wegen fremden Ursprungs (CSRF-Schutz) abgelehnt.' },
      { status: 403 }
    );
  }

  return null;
}

function withSecurityHeaders(res: NextResponse): NextResponse {
  res.headers.set('X-Frame-Options', 'SAMEORIGIN');
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  res.headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws: wss: http: https:; frame-ancestors 'self'"
  );
  return res;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (req.method === 'OPTIONS') {
    return withSecurityHeaders(new NextResponse(null, { status: 204 }));
  }

  // 1. Zentrale RBAC-Regel fuer /api/* ermitteln
  const apiRule = pathname.startsWith('/api/') ? matchApiRule(pathname, req.method) : null;
  if (apiRule && apiRule.roles === 'PUBLIC') {
    return withSecurityHeaders(NextResponse.next());
  }

  // 2. CSRF-Schutz fuer nicht-oeffentliche mutierende Requests
  const csrfRejection = checkCsrfOrigin(req);
  if (csrfRejection) {
    return withSecurityHeaders(csrfRejection);
  }

  // 3. Session pruefen (fail-closed)
  const secretKnown = (() => {
    const envSecret = process.env.SESSION_SECRET?.trim();
    if (envSecret && envSecret.length >= 16) return true;
    try {
      const runtimeSecret = String((globalThis as Record<string, unknown>).__OPENBON_JWT_SECRET__ || '').trim();
      return runtimeSecret.length >= 16;
    } catch {
      return false;
    }
  })();

  if (!secretKnown && pathname.startsWith('/api/')) {
    return withSecurityHeaders(
      NextResponse.json(
        { error: 'Server-Session-Secret fehlt. Bitte Server neu starten.' },
        { status: 500 }
      )
    );
  }

  let session = null;
  const cookieVal =
    req.cookies.get(SESSION_COOKIE_NAME)?.value ||
    req.cookies.get(SESSION_LEGACY_COOKIE_NAME)?.value;
  if (cookieVal) {
    session = await verifySessionToken(cookieVal);
  }

  if (!session) {
    const authHeader = req.headers.get('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      session = await verifySessionToken(authHeader.substring(7).trim());
    }
  }

  // 4. Admin Web-Oberflaeche (/admin/*)
  if (pathname.startsWith('/admin')) {
    if (!session || session.role !== 'ADMIN') {
      const url = req.nextUrl.clone();
      url.pathname = '/';
      url.searchParams.set('auth_required', 'admin');
      url.searchParams.set('returnTo', pathname);
      return withSecurityHeaders(NextResponse.redirect(url));
    }
    return withSecurityHeaders(NextResponse.next());
  }

  // 5. API-Zugriff anhand zentraler RBAC-Matrix
  if (pathname.startsWith('/api/')) {
    if (!session) {
      return withSecurityHeaders(
        NextResponse.json(
          { error: 'Authentifizierung erforderlich. Bitte an der Kassenstation mit PIN anmelden.' },
          { status: 401 }
        )
      );
    }

    if (apiRule && !ruleAllowsRole(apiRule, session.role)) {
      return withSecurityHeaders(
        NextResponse.json(
          {
            error: `Nicht autorisiert. Diese Aktion ist fuer die Rolle ${session.role} nicht freigegeben.`,
            code: 'FORBIDDEN',
          },
          { status: 403 }
        )
      );
    }
  }

  return withSecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: ['/admin/:path*', '/api/:path*'],
};
