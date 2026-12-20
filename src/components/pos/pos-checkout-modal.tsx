'use client';

import React, { useEffect } from 'react';
import { Banknote, CreditCard, Ticket, Check, X, ChevronUp, ChevronDown } from 'lucide-react';
import { formatCents } from '@/lib/utils';
import { triggerHapticFeedback } from '@/lib/socket-client';
import { ChangeCalculator } from '@/components/ui/change-calculator';
import { hasAnyCardPaymentConfigured, getActiveCardPaymentMethod } from '@/lib/payment/methods';
import type { EventConfigDTO } from '@/types/domain';

export interface PosCartItem {
  id: string;
  productId: string;
  name: string;
  unitPriceCents: number;
  depositCents: number;
  quantity: number;
  variantName?: string;
  selectedOptions: string[];
  customizationText?: string;
}

export type PosOutputMode = 'COUNTER_DIRECT' | 'COUNTER_VOUCHER' | 'COUNTER_DUAL';

interface PosCheckoutModalProps {
  isOpen: boolean;
  stationName: string;
  config: EventConfigDTO | null;
  cart: PosCartItem[];
  selectedCartItemIds: string[];
  setSelectedCartItemIds: React.Dispatch<React.SetStateAction<string[]>>;
  givenCents: number;
  setGivenCents: (cents: number) => void;
  tipCents: number;
  setTipCents: (cents: number) => void;
  outputMode: PosOutputMode;
  isProcessing: boolean;
  onCheckout: (mode: PosOutputMode, method: string) => void;
  onClose: () => void;
}

export function PosCheckoutModal({
  isOpen,
  stationName,
  config,
  cart,
  selectedCartItemIds,
  setSelectedCartItemIds,
  givenCents,
  setGivenCents,
  tipCents,
  setTipCents,
  outputMode,
  isProcessing,
  onCheckout,
  onClose,
}: PosCheckoutModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const payableItems = cart.filter((item) =>
    selectedCartItemIds.length > 0 ? selectedCartItemIds.includes(item.id) : true
  );
  const totalCartCents = cart.reduce((s, i) => s + (i.unitPriceCents + i.depositCents) * i.quantity, 0);
  const payableSubtotalCents = payableItems.reduce((s, i) => s + (i.unitPriceCents + i.depositCents) * i.quantity, 0);
  const grandTotalCents = payableSubtotalCents + tipCents;
  const isPartial = payableItems.length < cart.length;
  const cardAvailable = hasAnyCardPaymentConfigured(config);

  const adjustTip = (deltaCents: number, roundStep?: number) => {
    triggerHapticFeedback();
    const current = payableSubtotalCents + tipCents;
    if (roundStep && deltaCents > 0) {
      let next = Math.ceil((current + 1) / roundStep) * roundStep;
      if (next <= current) next = current + roundStep;
      setTipCents(Math.max(0, next - payableSubtotalCents));
    } else {
      const next = Math.max(payableSubtotalCents, current + deltaCents);
      setTipCents(Math.max(0, next - payableSubtotalCents));
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-3 animate-in fade-in">
      <div className="bg-slate-900 border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-3xl w-full max-w-5xl max-h-[94dvh] shadow-2xl flex flex-col overflow-hidden text-white safe-bottom">
        {/* Header mit Trinkgeld-Steuerung & synchronem Gesamtbetrag */}
        <div className="p-3 sm:p-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between flex-wrap gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="bg-emerald-600 text-white p-2.5 rounded-xl shrink-0">
              <Banknote className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black leading-tight truncate">Kassieren</h3>
              <p className="text-xs text-slate-400 truncate">
                {isPartial ? `Teilzahlung (${payableItems.length}/${cart.length})` : 'Gesamtzahlung'} · {stationName}
              </p>
            </div>
          </div>

          {/* Trinkgeld 4-Pfeile (>=44px touch-friendly) */}
          <div className="flex items-center gap-2 bg-slate-900 px-2.5 py-1.5 rounded-2xl border border-slate-800">
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={() => adjustTip(100, 100)}
                aria-label="Auf nächsten Euro aufrunden"
                className="w-11 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center text-emerald-400 touch-manipulation"
              >
                <ChevronUp className="w-5 h-5" />
              </button>
              <span className="text-[10px] font-mono font-bold text-slate-400">1 €</span>
              <button
                type="button"
                onClick={() => adjustTip(-100)}
                disabled={tipCents <= 0}
                aria-label="1 Euro weniger"
                className="w-11 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center text-slate-300 disabled:opacity-30 touch-manipulation"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            </div>

            <div className="text-center px-1.5 min-w-[104px]">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Zu zahlen</span>
              <span className="text-xl sm:text-3xl font-black text-emerald-400 font-mono leading-tight">
                {formatCents(grandTotalCents)}
              </span>
              {tipCents > 0 && (
                <div className="text-[11px] font-bold text-amber-400 mt-0.5">+ {formatCents(tipCents)} Trinkgeld</div>
              )}
            </div>

            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={() => adjustTip(50, 50)}
                aria-label="Auf nächste 50 Cent aufrunden"
                className="w-11 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center text-blue-400 touch-manipulation"
              >
                <ChevronUp className="w-5 h-5" />
              </button>
              <span className="text-[10px] font-mono font-bold text-slate-400">50 ct</span>
              <button
                type="button"
                onClick={() => adjustTip(-50)}
                disabled={tipCents <= 0}
                aria-label="50 Cent weniger"
                className="w-11 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center text-slate-300 disabled:opacity-30 touch-manipulation"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded-xl text-slate-300 shrink-0"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body: Scrollbar auf Mobilgeräten, 2-Spalten ab md */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden min-h-0">
          {/* Links: Zahlungsarten & Rückgeldrechner */}
          <div className="flex-1 p-3.5 sm:p-5 lg:overflow-y-auto border-b lg:border-b-0 lg:border-r border-slate-800 space-y-3">
            <div className={`grid gap-2 ${cardAvailable ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3'}`}>
              <button
                type="button"
                disabled={isProcessing || payableItems.length === 0}
                onClick={() => onCheckout(outputMode, 'CASH')}
                className="min-h-[52px] rounded-xl font-black text-xs sm:text-sm bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white shadow flex items-center justify-center gap-1.5 transition active:scale-95 touch-manipulation"
              >
                <Banknote className="w-4 h-4 shrink-0" />
                <span>Barzahlung</span>
              </button>

              {cardAvailable && (
                <button
                  type="button"
                  disabled={isProcessing || payableItems.length === 0}
                  onClick={() => {
                    const activeCard = getActiveCardPaymentMethod(config);
                    if (activeCard) onCheckout(outputMode, activeCard);
                  }}
                  className="min-h-[52px] rounded-xl font-black text-xs sm:text-sm bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white shadow flex items-center justify-center gap-1.5 transition active:scale-95 touch-manipulation"
                >
                  <CreditCard className="w-4 h-4 shrink-0" />
                  <span>Karte</span>
                </button>
              )}

              <button
                type="button"
                disabled={isProcessing || payableItems.length === 0}
                onClick={() => onCheckout('COUNTER_VOUCHER', 'CASH')}
                className="min-h-[52px] rounded-xl font-black text-xs sm:text-sm bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white shadow flex items-center justify-center gap-1.5 transition active:scale-95 touch-manipulation"
              >
                <Ticket className="w-4 h-4 shrink-0" />
                <span>Wertmarke</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="min-h-[52px] rounded-xl font-black text-xs sm:text-sm bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center justify-center gap-1.5 transition active:scale-95 touch-manipulation"
              >
                <X className="w-4 h-4 shrink-0" />
                <span>Abbrechen</span>
              </button>
            </div>

            <ChangeCalculator
              layout="side-by-side"
              amountDueCents={grandTotalCents}
              givenCents={givenCents}
              onGivenCentsChange={setGivenCents}
            />
          </div>

          {/* Rechts: Teilzahlung & synchroner Gesamt-Abschluss */}
          <div className="w-full lg:w-[330px] bg-slate-950 p-3.5 sm:p-5 flex flex-col justify-between lg:overflow-hidden shrink-0">
            <div className="flex-1 flex flex-col min-h-0">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800 mb-2">
                <h4 className="text-xs font-black uppercase text-slate-400 tracking-wider">
                  Artikel ({payableItems.reduce((s, i) => s + i.quantity, 0)}/{cart.reduce((s, i) => s + i.quantity, 0)})
                </h4>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedCartItemIds(cart.map((i) => i.id))}
                    className="text-blue-400 hover:text-blue-300 font-bold underline px-1 py-1"
                  >
                    Alle
                  </button>
                  <span className="text-slate-600">|</span>
                  <button
                    type="button"
                    onClick={() => setSelectedCartItemIds([])}
                    className="text-slate-400 hover:text-slate-300 font-bold underline px-1 py-1"
                  >
                    Keine
                  </button>
                </div>
              </div>

              <div className="max-h-[200px] lg:max-h-none lg:flex-1 overflow-y-auto space-y-1.5 pr-0.5">
                {cart.map((item) => {
                  const isSelected = selectedCartItemIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      data-testid="checkout-item-row"
                      onClick={() => {
                        triggerHapticFeedback();
                        setSelectedCartItemIds((prev) =>
                          prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
                        );
                      }}
                      className={`min-h-[48px] p-2.5 rounded-xl border cursor-pointer select-none transition flex items-center justify-between gap-2 text-xs ${
                        isSelected
                          ? 'bg-slate-900 border-emerald-500/80 text-white shadow-sm'
                          : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}}
                          className="w-5 h-5 rounded accent-emerald-500 pointer-events-none shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-extrabold text-xs text-white truncate">
                            {item.quantity}× {item.name}
                          </div>
                          {(item.variantName || item.selectedOptions.length > 0) && (
                            <div className="text-[10px] text-emerald-400 truncate">
                              {[item.variantName, ...item.selectedOptions].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-emerald-400 whitespace-nowrap">
                        {formatCents((item.unitPriceCents + item.depositCents) * item.quantity)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-800 space-y-2.5 mt-3">
              {isPartial && (
                <div className="bg-amber-950/60 border border-amber-800/80 text-amber-300 p-2.5 rounded-xl text-[11px] font-bold">
                  Teilzahlung: Rest ({formatCents(totalCartCents - payableSubtotalCents)}) bleibt im Korb.
                </div>
              )}

              <div className="flex justify-between items-baseline">
                <span className="text-xs text-slate-400 font-bold">
                  Zu zahlen{tipCents > 0 ? ' (inkl. Trinkgeld)' : ''}:
                </span>
                <span className="text-2xl font-black text-emerald-400 font-mono">{formatCents(grandTotalCents)}</span>
              </div>

              <button
                type="button"
                disabled={isProcessing || payableItems.length === 0}
                onClick={() => onCheckout(outputMode, 'CASH')}
                className="pos-touch-btn w-full min-h-[54px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-base flex items-center justify-center gap-2 shadow-xl transition"
              >
                <Check className="w-5 h-5 stroke-[3]" />
                <span>{isProcessing ? 'Wird gebucht …' : 'Jetzt Bar kassieren'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default PosCheckoutModal;
