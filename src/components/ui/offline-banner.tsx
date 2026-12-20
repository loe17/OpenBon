'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { WifiOff, RefreshCw, Clock, CheckCircle2, AlertTriangle, Eye, Trash2, X, KeyRound } from 'lucide-react';
import {
  subscribeToOutbox,
  syncOutboxWithServer,
  retryFailedOutboxItems,
  getAllOutboxItems,
  removeOutboxItem,
  type OutboxItem,
} from '@/lib/offline/outbox';

/**
 * Globaler Offline-/Sync-Status-Banner im Layoutfluss (ueberdeckt keine
 * Navbar und keine Kassieren-Buttons mehr). Meldet Offline-Zustand, wartende,
 * wegen 401 geparkte (`PAUSED_AUTH`) und fehlgeschlagene Outbox-Vorgaenge.
 */
export default function OfflineBanner() {
  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [pausedAuthCount, setPausedAuthCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [outboxItems, setOutboxItems] = useState<OutboxItem[]>([]);
  const syncingRef = useRef(false);

  const openDetails = async () => {
    const items = await getAllOutboxItems();
    setOutboxItems(items);
    setShowModal(true);
  };

  const handleDeleteItem = async (id: string) => {
    await removeOutboxItem(id);
    const updated = await getAllOutboxItems();
    setOutboxItems(updated);
  };

  const runSync = useCallback(async (retryFailed = false) => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setIsSyncing(true);
    try {
      if (retryFailed) await retryFailedOutboxItems();
      else await syncOutboxWithServer();
      const updated = await getAllOutboxItems();
      setOutboxItems(updated);
    } catch {
      // Zaehler werden ueber das Abonnement aktualisiert.
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    setIsOnline(navigator.onLine);

    const goOnline = () => {
      setIsOnline(true);
      void runSync();
    };
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);

    const unsubscribe = subscribeToOutbox((count, failed, pausedAuth = 0) => {
      setPendingCount(count);
      setFailedCount(failed);
      setPausedAuthCount(pausedAuth);
    });

    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      unsubscribe();
    };
  }, [runSync]);

  if (isOnline && pendingCount === 0 && failedCount === 0 && pausedAuthCount === 0) return null;

  const isCritical = !isOnline || failedCount > 0;
  const totalQueued = pendingCount + failedCount + pausedAuthCount;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`relative z-[60] flex-none flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 text-xs font-bold text-white shadow-sm safe-x print:hidden ${
        isCritical ? 'bg-red-600' : pausedAuthCount > 0 ? 'bg-blue-700' : 'bg-amber-600'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Keine Verbindung – Vorgänge werden lokal zwischengespeichert</span>
        </>
      ) : isSyncing ? (
        <>
          <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
          <span>Synchronisiere {pendingCount} wartende Vorgänge …</span>
        </>
      ) : failedCount > 0 ? (
        <>
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {failedCount} Vorgang/Vorgänge fehlgeschlagen – bitte prüfen!
            {pendingCount > 0 ? ` (${pendingCount} wartend)` : ''}
          </span>
          <button
            type="button"
            onClick={() => void runSync(true)}
            className="inline-flex items-center gap-1 bg-white/20 hover:bg-white/30 px-2.5 py-1 min-h-[32px] rounded-lg transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Erneut senden
          </button>
        </>
      ) : pausedAuthCount > 0 ? (
        <>
          <KeyRound className="w-4 h-4 shrink-0" />
          <span>
            Sitzung abgelaufen: {pausedAuthCount} Vorgang/Vorgänge geparkt – bitte neu anmelden.
          </span>
        </>
      ) : (
        <>
          <Clock className="w-4 h-4 shrink-0" />
          <span>{pendingCount} Vorgang/Vorgänge warten auf Synchronisation</span>
          <button
            type="button"
            onClick={() => void runSync()}
            className="inline-flex items-center gap-1 bg-white/20 hover:bg-white/30 px-2.5 py-1 min-h-[32px] rounded-lg transition"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Jetzt senden
          </button>
        </>
      )}

      {totalQueued > 0 && (
        <button
          type="button"
          onClick={() => void openDetails()}
          className="inline-flex items-center gap-1 bg-black/25 hover:bg-black/40 px-2.5 py-1 min-h-[32px] rounded-lg transition text-[11px]"
        >
          <Eye className="w-3.5 h-3.5" />
          Details ({totalQueued})
        </button>
      )}

      {showModal && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-sm text-left select-none animate-in fade-in">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 sm:p-6 max-w-xl w-full shadow-2xl space-y-4 max-h-[92dvh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-amber-400" />
                <h3 className="font-extrabold text-base text-white">Offline-Warteschlange (Outbox)</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="w-10 h-10 flex items-center justify-center text-slate-400 hover:text-white rounded-xl bg-slate-800"
                aria-label="Schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-400">
              Vorgänge werden streng chronologisch gespeichert und automatisch nachgesendet, sobald Verbindung und Sitzung aktiv sind.
            </p>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1 min-h-0">
              {outboxItems.length === 0 ? (
                <div className="py-8 text-center text-slate-500 text-xs font-bold">
                  Keine offenen Offline-Vorgänge vorhanden.
                </div>
              ) : (
                outboxItems.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 bg-slate-950 border border-slate-800 rounded-2xl flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${
                            item.status === 'FAILED'
                              ? 'bg-red-950 text-red-300 border border-red-800'
                              : item.status === 'PAUSED_AUTH'
                              ? 'bg-blue-950 text-blue-300 border border-blue-800'
                              : 'bg-amber-950 text-amber-300 border border-amber-800'
                          }`}
                        >
                          {item.type}{' '}
                          {item.status === 'FAILED'
                            ? '(Fehlgeschlagen)'
                            : item.status === 'PAUSED_AUTH'
                            ? '(Anmeldung nötig)'
                            : '(Wartend)'}
                        </span>
                        <span className="font-mono text-slate-400 text-[11px] truncate">{item.endpoint}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 flex items-center gap-3">
                        <span>Versuche: {item.attempts}</span>
                        <span>{new Date(item.createdAt).toLocaleTimeString('de-DE')} Uhr</span>
                      </div>
                      {item.lastError && (
                        <div className="text-[10px] text-red-400 font-mono break-words">{item.lastError}</div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item.id)}
                      className="w-10 h-10 flex items-center justify-center bg-slate-900 hover:bg-red-900/50 text-slate-400 hover:text-red-300 rounded-xl transition shrink-0"
                      title="Diesen Vorgang verwerfen"
                      aria-label="Vorgang verwerfen"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => void runSync(true)}
                disabled={isSyncing || outboxItems.length === 0}
                className="px-4 py-2.5 min-h-[44px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow flex items-center gap-1.5"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>Alle jetzt senden</span>
              </button>

              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2.5 min-h-[44px] bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold"
              >
                Schließen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
