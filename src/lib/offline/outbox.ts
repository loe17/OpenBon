/**
 * Offline-Outbox fuer OpenBon.
 *
 * Alle kassenrelevanten Schreibvorgaenge (Bestellung, Zahlung) laufen ueber
 * `sendWithOutboxFallback`. Kann der Server den Vorgang nicht bestaetigen,
 * wird er lokal (IndexedDB, Fallback localStorage) zwischengespeichert und
 * streng chronologisch (`createdAt` aufsteigend) mit wachsendem Abstand
 * (Backoff) erneut gesendet.
 *
 * Bei HTTP 401 waehrend des Nachsendens wird der Vorgang NICHT als FAILED
 * verworfen, sondern als `PAUSED_AUTH` geparkt, bis die Station erneut
 * angemeldet ist.
 */

export type OutboxPayload = Record<string, any>;

export type OutboxFailureReason = 'OFFLINE' | 'SERVER_ERROR' | 'NETWORK_ERROR' | 'AUTH_REQUIRED';

export interface OutboxItem {
  id: string; // Eindeutige Idempotency-Key UUID
  type: 'ORDER' | 'PAYMENT';
  endpoint: string;
  payload: OutboxPayload;
  createdAt: number;
  attempts: number;
  lastError?: string;
  /** Zeitpunkt, ab dem der naechste Sendeversuch erlaubt ist (Backoff). */
  nextAttemptAt?: number;
  status?: 'PENDING' | 'FAILED' | 'PAUSED_AUTH';
  /** Grund, warum der Vorgang eingereiht wurde. */
  reason?: OutboxFailureReason;
}

export interface OutboxSendResult {
  /** false = endgueltig abgelehnt (fachlicher Fehler, kein Retry). */
  success: boolean;
  /** Nur gesetzt, wenn der Server den Vorgang bestaetigt hat. */
  data?: any;
  /** Vorgang liegt in der lokalen Outbox. */
  queuedOffline?: boolean;
  /** Server hat den Vorgang NICHT bestaetigt - Ausgang noch offen. */
  pending?: boolean;
  /** True wenn Sitzung abgelaufen (HTTP 401) */
  authRequired?: boolean;
  reason?: OutboxFailureReason;
  error?: string;
}

export interface OutboxState {
  pending: number;
  failed: number;
  pausedAuth: number;
}

const DB_NAME = 'openbon_offline_db';
const STORE_NAME = 'outbox';
const DB_VERSION = 1;

/** Backoff-Staffel je Versuch: 2s, 10s, 30s, 2min, 5min. */
const BACKOFF_STEPS_MS = [2_000, 10_000, 30_000, 120_000, 300_000];
const MAX_ATTEMPTS = BACKOFF_STEPS_MS.length;
/** Intervall, in dem faellige Vorgaenge automatisch nachgesendet werden. */
const AUTO_SYNC_INTERVAL_MS = 15_000;
const FETCH_TIMEOUT_MS = 5_000;

let dbPromise: Promise<IDBDatabase> | null = null;

function createTimeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  if (typeof AbortController !== 'undefined') {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  }
  return undefined;
}

function getDb(): Promise<IDBDatabase> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.reject(new Error('IndexedDB ist in dieser Umgebung nicht verfügbar'));
  }

  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
      request.onupgradeneeded = (event: any) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
    });
  }
  return dbPromise;
}

function generateIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`;
}

function backoffDelay(attempts: number): number {
  const idx = Math.min(Math.max(attempts, 0), BACKOFF_STEPS_MS.length - 1);
  return BACKOFF_STEPS_MS[idx];
}

function readLocalItems(): OutboxItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem('openbon_outbox') || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeLocalItems(items: OutboxItem[]): void {
  try {
    localStorage.setItem('openbon_outbox', JSON.stringify(items));
  } catch {}
}

function sortByCreatedAtAsc(items: OutboxItem[]): OutboxItem[] {
  return [...items].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export async function enqueueOutboxItem(
  type: 'ORDER' | 'PAYMENT',
  endpoint: string,
  payload: OutboxPayload,
  reason: OutboxFailureReason = 'OFFLINE',
  lastError?: string,
  status: 'PENDING' | 'PAUSED_AUTH' = 'PENDING'
): Promise<OutboxItem> {
  const idempotencyKey = (payload.idempotencyKey as string) || generateIdempotencyKey('ob');

  const item: OutboxItem = {
    id: idempotencyKey,
    type,
    endpoint,
    payload: { ...payload, idempotencyKey },
    createdAt: Date.now(),
    attempts: 0,
    nextAttemptAt: Date.now() + backoffDelay(0),
    status,
    reason,
    lastError,
  };

  try {
    const db = await getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const existing = readLocalItems();
    existing.push(item);
    writeLocalItems(existing);
  }

  notifyOutboxListeners();
  return item;
}

export async function updateOutboxItem(item: OutboxItem): Promise<void> {
  try {
    const db = await getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const existing = readLocalItems();
    const idx = existing.findIndex((i) => i.id === item.id);
    if (idx !== -1) {
      existing[idx] = item;
    } else {
      existing.push(item);
    }
    writeLocalItems(existing);
  }
  notifyOutboxListeners();
}

/** Liest ausnahmslos alle gespeicherten Vorgaenge, chronologisch aufsteigend sortiert. */
export async function getAllOutboxItems(): Promise<OutboxItem[]> {
  try {
    const db = await getDb();
    const items = await new Promise<OutboxItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const request = tx.objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve((request.result as OutboxItem[]) || []);
      request.onerror = () => reject(request.error);
    });
    return sortByCreatedAtAsc(items);
  } catch {
    return sortByCreatedAtAsc(readLocalItems());
  }
}

export async function getPendingOutboxItems(): Promise<OutboxItem[]> {
  const items = await getAllOutboxItems();
  return items.filter((i) => i.status !== 'FAILED' && i.status !== 'PAUSED_AUTH');
}

export async function getPausedAuthOutboxItems(): Promise<OutboxItem[]> {
  const items = await getAllOutboxItems();
  return items.filter((i) => i.status === 'PAUSED_AUTH');
}

export async function getFailedOutboxItems(): Promise<OutboxItem[]> {
  const items = await getAllOutboxItems();
  return items.filter((i) => i.status === 'FAILED');
}

async function getDueOutboxItems(): Promise<OutboxItem[]> {
  const now = Date.now();
  const items = await getPendingOutboxItems();
  return items.filter((i) => !i.nextAttemptAt || i.nextAttemptAt <= now);
}

export async function getOutboxState(): Promise<OutboxState> {
  const items = await getAllOutboxItems();
  return {
    pending: items.filter((i) => !i.status || i.status === 'PENDING').length,
    failed: items.filter((i) => i.status === 'FAILED').length,
    pausedAuth: items.filter((i) => i.status === 'PAUSED_AUTH').length,
  };
}

export async function retryFailedOutboxItems(): Promise<number> {
  const items = await getAllOutboxItems();
  const toRetry = items.filter((i) => i.status === 'FAILED' || i.status === 'PAUSED_AUTH');
  for (const item of toRetry) {
    item.status = 'PENDING';
    item.attempts = 0;
    item.nextAttemptAt = Date.now();
    await updateOutboxItem(item);
  }
  if (toRetry.length > 0) {
    await syncOutboxWithServer();
  }
  return toRetry.length;
}

/** Nach erfolgreicher Neuanmeldung alle wegen 401 geparkten Vorgaenge wieder anstossen. */
export async function resumePausedAuthOutboxItems(): Promise<number> {
  const paused = await getPausedAuthOutboxItems();
  for (const item of paused) {
    item.status = 'PENDING';
    item.nextAttemptAt = Date.now();
    await updateOutboxItem(item);
  }
  if (paused.length > 0) {
    await syncOutboxWithServer();
  }
  return paused.length;
}

export async function removeOutboxItem(id: string): Promise<void> {
  try {
    const db = await getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    writeLocalItems(readLocalItems().filter((item) => item.id !== id));
  }
  notifyOutboxListeners();
}

export async function discardFailedOutboxItem(id: string): Promise<void> {
  await removeOutboxItem(id);
}

export async function sendWithOutboxFallback(
  type: 'ORDER' | 'PAYMENT',
  endpoint: string,
  payload: OutboxPayload
): Promise<OutboxSendResult> {
  const idempotencyKey = (payload.idempotencyKey as string) || generateIdempotencyKey('ob');
  const bodyWithKey = { ...payload, idempotencyKey };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    await enqueueOutboxItem(type, endpoint, bodyWithKey, 'OFFLINE');
    return {
      success: true,
      queuedOffline: true,
      pending: true,
      reason: 'OFFLINE',
      error: 'Keine Netzwerkverbindung – Vorgang wurde lokal gesichert.',
    };
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(bodyWithKey),
      signal: createTimeoutSignal(FETCH_TIMEOUT_MS),
    });

    if (res.ok) {
      const data = await res.json();
      return { success: true, data };
    }

    if (res.status === 401) {
      await enqueueOutboxItem(
        type,
        endpoint,
        bodyWithKey,
        'AUTH_REQUIRED',
        'Sitzung abgelaufen (401) – nach Neuanmeldung wird automatisch synchronisiert.',
        'PAUSED_AUTH'
      );
      return {
        success: false,
        queuedOffline: true,
        pending: true,
        authRequired: true,
        reason: 'AUTH_REQUIRED',
        error: 'Sitzung abgelaufen – Vorgang wurde lokal geparkt. Bitte neu anmelden.',
      };
    }

    if (res.status >= 500) {
      const serverMsg = await res
        .json()
        .then((d: any) => d?.error as string | undefined)
        .catch(() => undefined);
      const message = serverMsg || `Serverfehler ${res.status} – Vorgang wurde zum Nachsenden gesichert.`;
      await enqueueOutboxItem(type, endpoint, bodyWithKey, 'SERVER_ERROR', message);
      return {
        success: true,
        queuedOffline: true,
        pending: true,
        reason: 'SERVER_ERROR',
        error: message,
      };
    }

    const errData = await res.json().catch(() => ({}));
    return { success: false, error: errData.error || `Server-Fehler (${res.status})` };
  } catch (netErr) {
    const message = netErr instanceof Error ? netErr.message : String(netErr);
    await enqueueOutboxItem(type, endpoint, bodyWithKey, 'NETWORK_ERROR', message);
    return {
      success: true,
      queuedOffline: true,
      pending: true,
      reason: 'NETWORK_ERROR',
      error: 'Server nicht erreichbar – Vorgang wurde lokal gesichert.',
    };
  }
}

let syncInFlight: Promise<{ synced: number; failed: number; pausedAuth?: number }> | null = null;

export async function syncOutboxWithServer(): Promise<{ synced: number; failed: number; pausedAuth?: number }> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = runSync().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

async function runSync(): Promise<{ synced: number; failed: number; pausedAuth: number }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { synced: 0, failed: 0, pausedAuth: 0 };
  }

  const items = await getDueOutboxItems();
  if (items.length === 0) return { synced: 0, failed: 0, pausedAuth: 0 };

  let synced = 0;
  let failed = 0;
  let pausedAuth = 0;

  for (const item of items) {
    try {
      const res = await fetch(item.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': item.id,
        },
        body: JSON.stringify(item.payload),
        signal: createTimeoutSignal(FETCH_TIMEOUT_MS),
      });

      if (res.ok) {
        await removeOutboxItem(item.id);
        synced++;
        continue;
      }

      // HTTP 401: Sitzung abgelaufen -> NICHT als FAILED aufgeben, sondern parken!
      if (res.status === 401) {
        item.status = 'PAUSED_AUTH';
        item.reason = 'AUTH_REQUIRED';
        item.lastError = 'Sitzung abgelaufen (401) – Neuanmeldung erforderlich.';
        await updateOutboxItem(item);
        pausedAuth++;
        continue;
      }

      item.attempts += 1;
      item.lastError = `Server-Status ${res.status}`;
      if (res.status >= 400 && res.status < 500) {
        item.status = 'FAILED';
        item.reason = 'SERVER_ERROR';
      } else if (item.attempts >= MAX_ATTEMPTS) {
        item.status = 'FAILED';
        item.reason = 'SERVER_ERROR';
      } else {
        item.nextAttemptAt = Date.now() + backoffDelay(item.attempts);
      }
      await updateOutboxItem(item);
      failed++;
    } catch (err) {
      item.attempts += 1;
      item.lastError = err instanceof Error ? err.message : String(err);
      if (item.attempts >= MAX_ATTEMPTS) {
        item.status = 'FAILED';
        item.reason = 'NETWORK_ERROR';
      } else {
        item.nextAttemptAt = Date.now() + backoffDelay(item.attempts);
      }
      await updateOutboxItem(item);
      failed++;
    }
  }

  notifyOutboxListeners();
  return { synced, failed, pausedAuth };
}

type Listener = (count: number, failed: number, pausedAuth?: number) => void;
const listeners = new Set<Listener>();

export function subscribeToOutbox(listener: Listener): () => void {
  listeners.add(listener);
  getOutboxState()
    .then((state) => listener(state.pending, state.failed, state.pausedAuth))
    .catch(() => {});
  return () => {
    listeners.delete(listener);
  };
}

function notifyOutboxListeners() {
  getOutboxState()
    .then((state) => {
      listeners.forEach((l) => l(state.pending, state.failed, state.pausedAuth));
    })
    .catch(() => {});
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void syncOutboxWithServer();
  });

  window.setInterval(() => {
    if (navigator.onLine === false) return;
    void getDueOutboxItems().then((due) => {
      if (due.length > 0) void syncOutboxWithServer();
    });
  }, AUTO_SYNC_INTERVAL_MS);
}
