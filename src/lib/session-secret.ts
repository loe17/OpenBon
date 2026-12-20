import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import prisma from './db';

/**
 * Stellt sicher, dass stabile kryptografische Secrets (JWT-Session-Secret und
 * E-Bon-/Z-Bon-Signaturschluessel) dauerhaft in der DB und im Prozess vorliegen.
 */
export async function ensureSessionSecret(): Promise<string> {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    setRuntimeSecret(envSecret);
    await ensureReceiptSigningSecret().catch(() => '');
    return envSecret;
  }

  try {
    const config = await prisma.eventConfig.findUnique({
      where: { id: 'default' },
      select: { sessionSecret: true, receiptSigningSecret: true },
    });

    let secret = config?.sessionSecret?.trim() || '';

    if (secret.length < 16) {
      secret = crypto.randomBytes(32).toString('hex');
      await prisma.eventConfig.upsert({
        where: { id: 'default' },
        update: { sessionSecret: secret },
        create: { id: 'default', sessionSecret: secret },
      });
      persistSecretToEnvFile('SESSION_SECRET', secret);
      console.log('[AUTH] Neues JWT-Session-Secret erzeugt und dauerhaft gespeichert.');
    } else if (!process.env.SESSION_SECRET) {
      persistSecretToEnvFile('SESSION_SECRET', secret);
    }

    setRuntimeSecret(secret);
    await ensureReceiptSigningSecret(config?.receiptSigningSecret).catch(() => '');
    return secret;
  } catch (e) {
    console.warn(
      '[AUTH] Session-Secret konnte nicht aus der DB geladen/erstellt werden:',
      e instanceof Error ? e.message : e,
      '- Anmeldungen bleiben gesperrt (fail-closed).'
    );
    return '';
  }
}

export async function ensureReceiptSigningSecret(existingFromDb?: string | null): Promise<string> {
  const envSecret =
    process.env.RECEIPT_SIGNING_SECRET?.trim() || process.env.LICENSE_HMAC_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    setRuntimeReceiptSecret(envSecret);
    return envSecret;
  }

  try {
    let secret = existingFromDb?.trim() || '';
    if (secret.length < 16) {
      const cfg = await prisma.eventConfig.findUnique({
        where: { id: 'default' },
        select: { receiptSigningSecret: true },
      });
      secret = cfg?.receiptSigningSecret?.trim() || '';
    }
    if (secret.length < 16) {
      secret = crypto.randomBytes(32).toString('hex');
      await prisma.eventConfig.upsert({
        where: { id: 'default' },
        update: { receiptSigningSecret: secret },
        create: { id: 'default', receiptSigningSecret: secret },
      });
      console.log('[AUTH] Persistenter E-Bon-/Z-Bon-Signaturschluessel erzeugt.');
    }
    setRuntimeReceiptSecret(secret);
    return secret;
  } catch {
    return '';
  }
}

function setRuntimeSecret(secret: string): void {
  process.env.SESSION_SECRET = secret;
  if (typeof globalThis !== 'undefined') {
    (globalThis as Record<string, unknown>).__OPENBON_JWT_SECRET__ = secret;
  }
}

function setRuntimeReceiptSecret(secret: string): void {
  process.env.RECEIPT_SIGNING_SECRET = secret;
  if (typeof globalThis !== 'undefined') {
    (globalThis as Record<string, unknown>).__OPENBON_RECEIPT_SECRET__ = secret;
  }
}

function persistSecretToEnvFile(key: string, secret: string): void {
  try {
    const envPath = path.join(process.cwd(), '.env');
    let content = '';
    if (fs.existsSync(envPath)) {
      content = fs.readFileSync(envPath, 'utf-8');
    }

    const pattern = new RegExp(`^${key}=.*$`, 'm');
    if (pattern.test(content)) {
      content = content.replace(pattern, `${key}="${secret}"`);
    } else {
      if (content.length > 0 && !content.endsWith('\n')) content += '\n';
      content += `${key}="${secret}"\n`;
    }

    fs.writeFileSync(envPath, content, 'utf-8');
  } catch (e) {
    console.warn(
      `[AUTH] ${key} konnte nicht in .env geschrieben werden:`,
      e instanceof Error ? e.message : e
    );
  }
}
