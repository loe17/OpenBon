import { describe, it, expect, beforeEach, vi } from 'vitest';
import { validatePrinterAddress } from '@/lib/printer/validate';
import { redactSensitivePrintText } from '@/lib/printer/network-spooler';
import {
  enqueueOutboxItem,
  getAllOutboxItems,
  syncOutboxWithServer,
  resumePausedAuthOutboxItems,
  removeOutboxItem,
  type OutboxItem,
} from '@/lib/offline/outbox';

describe('Spooler Security & Offline Outbox Resilience (v0.5.0)', () => {
  beforeEach(async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
    });
    const existing = await getAllOutboxItems();
    for (const item of existing) {
      await removeOutboxItem(item.id);
    }
  });

  it('validiert Drucker-Adressen strikt (LAN-IPs erlaubt, SSRF/Cloud/Shell-Pfade blockiert)', () => {
    expect(validatePrinterAddress('192.168.1.200', 9100).ok).toBe(true);
    expect(validatePrinterAddress('10.0.0.50', 9100).ok).toBe(true);
    expect(validatePrinterAddress('printer-kueche.local', 9100).ok).toBe(true);
    expect(validatePrinterAddress('/dev/usb/lp0', 9100, 'USB_SERVER').ok).toBe(true);

    expect(validatePrinterAddress('169.254.169.254', 80).ok).toBe(false);
    expect(validatePrinterAddress('8.8.8.8', 9100).ok).toBe(false);
    expect(validatePrinterAddress('/etc/passwd', 9100, 'USB_SERVER').ok).toBe(false);
    expect(validatePrinterAddress('/dev/usb/lp0;rm -rf /', 9100, 'USB_SERVER').ok).toBe(false);
  });

  it('maskiert PINs und Tokens in Bon-Texten zuverlässig', () => {
    const raw = 'Login-Zettel\nAdmin-PIN: 123456\nURL: http://openbon.local/?pin=998877\nToken: abc123xyz';
    const redacted = redactSensitivePrintText(raw);
    expect(redacted).not.toContain('123456');
    expect(redacted).not.toContain('998877');
    expect(redacted).not.toContain('abc123xyz');
    expect(redacted).toContain('••••');
  });

  it('parkt Outbox-Einträge bei HTTP 401 als PAUSED_AUTH, reaktiviert nach Login und sendet streng chronologisch', async () => {
    await enqueueOutboxItem('ORDER', '/api/orders', { tableNumber: 1, seq: 1 }, 'OFFLINE');
    await new Promise((r) => setTimeout(r, 15));
    await enqueueOutboxItem('ORDER', '/api/orders', { tableNumber: 2, seq: 2 }, 'OFFLINE');

    // Backoff-Zeitstempel in der gespeicherten Outbox sofort fällig stellen
    const items = await getAllOutboxItems();
    expect(items).toHaveLength(2);
    expect(items[0].payload.seq).toBe(1);
    expect(items[1].payload.seq).toBe(2);
    const dueNow = items.map((it: OutboxItem) => ({ ...it, nextAttemptAt: 0 }));
    localStorage.setItem('openbon_outbox', JSON.stringify(dueNow));

    // Simuliere abgelaufene Session (401)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }))
    );
    const res401 = await syncOutboxWithServer();
    expect(res401.pausedAuth).toBe(2);

    const afterPause = await getAllOutboxItems();
    expect(afterPause.every((i: OutboxItem) => i.status === 'PAUSED_AUTH')).toBe(true);

    // Nach erneutem Login reaktivieren -> streng chronologische Reihenfolge 1 vor 2
    const sentSeqs: number[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const parsed = JSON.parse(String(init?.body || '{}'));
        sentSeqs.push(parsed.seq);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      })
    );

    const resumed = await resumePausedAuthOutboxItems();
    expect(resumed).toBe(2);
    expect(sentSeqs).toEqual([1, 2]);
    expect(await getAllOutboxItems()).toHaveLength(0);
  });
});
