'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Lock, Delete, X, AlertCircle, Check } from 'lucide-react';
import { triggerHapticFeedback } from '@/lib/socket-client';
import { resumePausedAuthOutboxItems } from '@/lib/offline/outbox';

interface PinModalProps {
  isOpen: boolean;
  onClose?: () => void;
  onCancel?: () => void;
  onSuccess: () => void;
  title?: string;
  description?: string;
  stationType?: 'ADMIN' | 'POS' | 'KITCHEN' | 'WAITER';
}

export default function PinModal({
  isOpen,
  onClose,
  onCancel,
  onSuccess,
  title = 'PIN-Eingabe erforderlich',
  description = 'Bitte Stations-PIN eingeben (4–12 Ziffern) und mit OK bestätigen.',
  stationType = 'ADMIN',
}: PinModalProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const [checking, setChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleClose = useCallback(() => {
    setPin('');
    setError(false);
    setErrorMsg(null);
    if (onClose) onClose();
    if (onCancel) onCancel();
  }, [onClose, onCancel]);

  const verifyPin = useCallback(
    async (pinToVerify: string) => {
      if (checking || pinToVerify.length < 4) return;
      setChecking(true);
      setErrorMsg(null);
      try {
        const deviceId = typeof window !== 'undefined' ? localStorage.getItem('openbon_device_id') : undefined;
        const res = await fetch('/api/auth/pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'VERIFY', pin: pinToVerify, stationType, deviceId }),
        });
        const data = await res.json();
        if (data.success) {
          setPin('');
          setError(false);
          // Sicherheitsfix: admin_pin_verified NUR für ADMIN-Station setzen!
          if (typeof sessionStorage !== 'undefined' && stationType === 'ADMIN') {
            sessionStorage.setItem('admin_pin_verified', 'true');
          }
          // Geparkte Offline-Vorgänge (401 -> PAUSED_AUTH) nach Neuanmeldung automatisch nachsenden
          void resumePausedAuthOutboxItems().catch(() => {});
          onSuccess();
        } else {
          setError(true);
          setErrorMsg(data.error || 'Falscher PIN');
          triggerHapticFeedback();
          setTimeout(() => setPin(''), 650);
        }
      } catch {
        setError(true);
        setErrorMsg('Verbindungsfehler bei PIN-Prüfung');
      } finally {
        setChecking(false);
      }
    },
    [checking, stationType, onSuccess]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (checking) return;
      triggerHapticFeedback();
      setError(false);
      setErrorMsg(null);
      setPin((prev) => (prev.length < 12 ? prev + digit : prev));
    },
    [checking]
  );

  const handleDelete = useCallback(() => {
    if (checking) return;
    triggerHapticFeedback();
    setPin((prev) => prev.slice(0, -1));
    setError(false);
  }, [checking]);

  const handleClear = useCallback(() => {
    if (checking) return;
    triggerHapticFeedback();
    setPin('');
    setError(false);
    setErrorMsg(null);
  }, [checking]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      } else if (e.key >= '0' && e.key <= '9') {
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleDelete();
      } else if (e.key === 'Enter' && pin.length >= 4) {
        void verifyPin(pin);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, pin, handleClose, handleDigit, handleDelete, verifyPin]);

  if (!isOpen) return null;

  const dotCount = Math.max(6, pin.length);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-150">
      <div className="w-full max-w-sm max-h-[92dvh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-3xl p-4 sm:p-6 shadow-2xl text-white flex flex-col items-center">
        {/* Header */}
        <div className="w-full flex justify-between items-center mb-3">
          <div className="w-10 h-10 rounded-2xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
            <Lock className="w-5 h-5" />
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-10 h-10 flex items-center justify-center text-slate-400 hover:text-white rounded-xl bg-slate-800 transition"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <h3 className="font-extrabold text-lg sm:text-xl text-center mb-1">{title}</h3>
        <p className="text-xs text-slate-400 text-center mb-4 max-w-xs">{description}</p>

        {/* Dynamische PIN-Punkte (unterstützt 4–12 Ziffern!) */}
        <div className="flex items-center justify-center flex-wrap gap-2.5 mb-4 min-h-[28px]">
          {Array.from({ length: dotCount }).map((_, idx) => {
            const isFilled = pin.length > idx;
            return (
              <div
                key={idx}
                className={`w-4 h-4 rounded-full border-2 transition-all duration-150 ${
                  error
                    ? 'border-rose-500 bg-rose-500/40 animate-shake'
                    : isFilled
                    ? 'border-blue-500 bg-blue-500 scale-110 shadow-md shadow-blue-500/50'
                    : 'border-slate-600 bg-slate-800'
                }`}
              />
            );
          })}
        </div>

        {error && (
          <div className="flex items-center gap-1.5 text-rose-400 text-xs font-bold mb-3 animate-in fade-in text-center">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg || 'Falscher PIN! Bitte erneut versuchen.'}</span>
          </div>
        )}

        {/* Ziffernblock (kompakt genug für 5" Querformat, >=48px Touch-Höhe) */}
        <div className="grid grid-cols-3 gap-2 sm:gap-2.5 w-full mb-2.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={checking}
              onClick={() => handleDigit(digit)}
              className="h-12 sm:h-14 rounded-2xl bg-slate-800 hover:bg-slate-700 active:bg-blue-600 active:scale-95 text-xl font-bold text-white transition flex items-center justify-center border border-slate-700 shadow touch-manipulation disabled:opacity-50"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            disabled={checking}
            onClick={handleClear}
            className="h-12 sm:h-14 rounded-2xl bg-slate-800/60 hover:bg-slate-700 active:scale-95 text-xs font-bold text-slate-400 uppercase tracking-wider transition flex items-center justify-center border border-slate-700/60 touch-manipulation disabled:opacity-50"
          >
            C
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={() => handleDigit('0')}
            className="h-12 sm:h-14 rounded-2xl bg-slate-800 hover:bg-slate-700 active:bg-blue-600 active:scale-95 text-xl font-bold text-white transition flex items-center justify-center border border-slate-700 shadow touch-manipulation disabled:opacity-50"
          >
            0
          </button>
          <button
            type="button"
            disabled={checking || pin.length === 0}
            onClick={handleDelete}
            className="h-12 sm:h-14 rounded-2xl bg-slate-800/60 hover:bg-slate-700 active:scale-95 text-slate-300 transition flex items-center justify-center border border-slate-700/60 touch-manipulation disabled:opacity-30"
            aria-label="Letzte Ziffer löschen"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        {/* Expliziter Bestätigen-Button (funktioniert für 4-, 6- und bis zu 12-stellige PINs!) */}
        <button
          type="button"
          disabled={checking || pin.length < 4}
          onClick={() => void verifyPin(pin)}
          className="w-full h-12 sm:h-14 rounded-2xl bg-blue-600 hover:bg-blue-500 active:scale-[0.98] disabled:opacity-40 text-white font-black text-sm sm:text-base flex items-center justify-center gap-2 shadow-lg transition touch-manipulation"
        >
          <Check className="w-5 h-5 stroke-[3]" />
          <span>{checking ? 'Prüfe PIN …' : 'Entsperren (OK)'}</span>
        </button>
      </div>
    </div>
  );
}
