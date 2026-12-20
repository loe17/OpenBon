'use client';

import React, { createContext, useContext, useState, useCallback } from 'react';
import { CheckCircle, AlertTriangle, XCircle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'warning' | 'error' | 'info';

export interface ToastItem {
  id: string;
  title?: string;
  message: string;
  type: ToastType;
  duration?: number;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType, title?: string, duration?: number) => void;
  success: (message: string, title?: string) => void;
  warning: (message: string, title?: string) => void;
  error: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info', title?: string, duration = 4000) => {
      const id = Math.random().toString(36).substring(2, 9);
      const newToast: ToastItem = { id, message, type, title, duration };

      setToasts((prev) => [...prev.slice(-3), newToast]);

      if (duration > 0) {
        setTimeout(() => {
          removeToast(id);
        }, duration);
      }
    },
    [removeToast]
  );

  const success = useCallback((msg: string, title?: string) => showToast(msg, 'success', title), [showToast]);
  const warning = useCallback((msg: string, title?: string) => showToast(msg, 'warning', title), [showToast]);
  const error = useCallback((msg: string, title?: string) => showToast(msg, 'error', title, 6000), [showToast]);
  const info = useCallback((msg: string, title?: string) => showToast(msg, 'info', title), [showToast]);

  return (
    <ToastContext.Provider value={{ showToast, success, warning, error, info }}>
      {children}
      {/* Toast Overlay Container über allen Modals (z-[110]) & responsive ab 360px */}
      <div className="fixed bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:bottom-4 sm:max-w-md z-[110] flex flex-col gap-2 pointer-events-none safe-bottom print:hidden">
        {toasts.map((t) => {
          let bg = 'bg-slate-900 border-slate-700 text-slate-100';
          let icon = <Info className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />;

          if (t.type === 'success') {
            bg = 'bg-emerald-950/95 border-emerald-700 text-emerald-100';
            icon = <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />;
          } else if (t.type === 'warning') {
            bg = 'bg-amber-950/95 border-amber-700 text-amber-100';
            icon = <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />;
          } else if (t.type === 'error') {
            bg = 'bg-rose-950/95 border-rose-700 text-rose-100';
            icon = <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />;
          }

          return (
            <div
              key={t.id}
              role="alert"
              className={`pointer-events-auto flex items-start gap-2.5 p-3.5 rounded-2xl border shadow-2xl backdrop-blur transition-all duration-200 animate-in slide-in-from-bottom-4 ${bg}`}
            >
              {icon}
              <div className="flex-1 min-w-0 text-sm">
                {t.title && <div className="font-bold text-sm sm:text-base mb-0.5">{t.title}</div>}
                <div className="leading-snug break-words">{t.message}</div>
              </div>
              <button
                type="button"
                onClick={() => removeToast(t.id)}
                className="w-9 h-9 -mr-1 -mt-1 flex items-center justify-center rounded-xl hover:bg-white/10 opacity-75 hover:opacity-100 transition shrink-0"
                aria-label="Meldung schließen"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      showToast: (m: string) => console.log(m),
      success: (m: string) => console.log(m),
      warning: (m: string) => console.warn(m),
      error: (m: string) => console.error(m),
      info: (m: string) => console.info(m),
    };
  }
  return ctx;
}
