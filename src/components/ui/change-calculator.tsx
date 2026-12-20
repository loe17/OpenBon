'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Coins, Banknote, X, Calculator, Sparkles } from 'lucide-react';
import { formatCents } from '@/lib/utils';
import { triggerHapticFeedback } from '@/lib/socket-client';

interface ChangeCalculatorProps {
  /** Cent-hart (primär) */
  amountDueCents?: number;
  givenCents?: number;
  onGivenCentsChange?: (cents: number) => void;
  /** @deprecated Legacy Euro */
  amountDue?: number;
  givenAmount?: number;
  onGivenChange?: (amountEuro: number) => void;
  className?: string;
  defaultExpanded?: boolean;
  hideSummary?: boolean;
  layout?: 'vertical' | 'side-by-side';
}

function toCents(v: number | undefined): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  return Math.round(v);
}
function euroToCents(euro: number | undefined): number {
  if (typeof euro !== 'number' || !Number.isFinite(euro)) return 0;
  return Math.round((euro + Number.EPSILON) * 100);
}

/**
 * Erzeugt bis zu 4 intuitive 1-Tap-Vorschläge für bar gegebene Beträge:
 * Passend + nächste runde 5 € / 10 € / 20 € / 50 € / 100 € Stufe.
 */
function buildQuickSuggestions(dueCents: number): { cents: number; label: string; isExact?: boolean }[] {
  if (dueCents <= 0) return [];
  const list: { cents: number; label: string; isExact?: boolean }[] = [
    { cents: dueCents, label: `Passend`, isExact: true },
  ];
  const seen = new Set<number>([dueCents]);

  const candidates: number[] = [];
  const next5 = Math.ceil(dueCents / 500) * 500;
  const next10 = Math.ceil(dueCents / 1000) * 1000;
  const next20 = Math.ceil(dueCents / 2000) * 2000;
  const next50 = Math.ceil(dueCents / 5000) * 5000;
  const next100 = Math.ceil(dueCents / 10000) * 10000;

  for (const c of [next5, next10, next20, next50, next100]) {
    if (c > dueCents && !seen.has(c)) {
      seen.add(c);
      candidates.push(c);
    }
  }

  for (const c of candidates.slice(0, 3)) {
    list.push({ cents: c, label: `${(c / 100).toFixed(0)} €` });
  }
  return list;
}

export function ChangeCalculator({
  amountDueCents,
  givenCents,
  onGivenCentsChange,
  amountDue,
  givenAmount,
  onGivenChange,
  className = '',
  hideSummary = false,
  layout = 'vertical',
}: ChangeCalculatorProps) {
  const [keypadBuffer, setKeypadBuffer] = useState('');

  const dueCents = typeof amountDueCents === 'number' ? toCents(amountDueCents) : euroToCents(amountDue);
  const givCents = typeof givenCents === 'number' ? toCents(givenCents) : euroToCents(givenAmount);

  useEffect(() => {
    if (givCents === 0 && keypadBuffer !== '') {
      setKeypadBuffer('');
    }
  }, [givCents, keypadBuffer]);

  const changeCents = Math.max(0, givCents - dueCents);
  const isSufficient = givCents >= dueCents;
  const quickSuggestions = useMemo(() => buildQuickSuggestions(dueCents), [dueCents]);

  const emit = (cents: number) => {
    const safe = Math.max(0, Math.round(cents));
    if (onGivenCentsChange) onGivenCentsChange(safe);
    if (onGivenChange) onGivenChange(safe / 100);
  };

  const handleKeypadPress = (key: string) => {
    triggerHapticFeedback();
    let nextBuffer = keypadBuffer;

    if (key === 'C') {
      setKeypadBuffer('');
      emit(0);
      return;
    }

    if (key === ',' || key === '.') {
      if (!nextBuffer.includes('.')) {
        nextBuffer = nextBuffer === '' ? '0.' : `${nextBuffer}.`;
      }
    } else {
      if (nextBuffer === '0') {
        nextBuffer = key;
      } else {
        const parts = nextBuffer.split('.');
        if (parts.length === 2 && parts[1].length >= 2) return;
        nextBuffer = `${nextBuffer}${key}`;
      }
    }

    setKeypadBuffer(nextBuffer);
    const num = parseFloat(nextBuffer);
    if (!isNaN(num)) {
      emit(Math.round((num + Number.EPSILON) * 100));
    }
  };

  const handleSetDirectCents = (cents: number) => {
    triggerHapticFeedback();
    setKeypadBuffer((cents / 100).toFixed(2));
    emit(cents);
  };

  const handleAddCents = (cents: number) => {
    triggerHapticFeedback();
    const next = givCents + cents;
    setKeypadBuffer((next / 100).toFixed(2));
    emit(next);
  };

  const handleClear = () => {
    triggerHapticFeedback();
    setKeypadBuffer('');
    emit(0);
  };

  // Aufsteigend sortiert (intuitiv 5€ -> 200€)
  const banknotesCents = [
    { value: 500, label: '5 €', color: 'bg-emerald-950/70 border-emerald-600 text-emerald-200 hover:bg-emerald-900' },
    { value: 1000, label: '10 €', color: 'bg-rose-950/70 border-rose-600 text-rose-200 hover:bg-rose-900' },
    { value: 2000, label: '20 €', color: 'bg-blue-950/70 border-blue-600 text-blue-200 hover:bg-blue-900' },
    { value: 5000, label: '50 €', color: 'bg-amber-950/70 border-amber-600 text-amber-200 hover:bg-amber-900' },
    { value: 10000, label: '100 €', color: 'bg-teal-950/70 border-teal-600 text-teal-200 hover:bg-teal-900' },
    { value: 20000, label: '200 €', color: 'bg-yellow-950/70 border-yellow-600 text-yellow-200 hover:bg-yellow-900' },
  ] as const;

  // Praxisrelevante Münzen als >=44px 4-Spalten-Raster (Cent-genaue Beträge per Ziffernblock)
  const coinsCents = [
    { value: 200, label: '2 €', style: 'coin-btn coin-2euro font-black' },
    { value: 100, label: '1 €', style: 'coin-btn coin-1euro font-black' },
    { value: 50, label: '50 ct', style: 'coin-btn bg-amber-300 border-2 border-amber-600 font-black' },
    { value: 20, label: '20 ct', style: 'coin-btn bg-amber-300 border-2 border-amber-600 font-black' },
    { value: 10, label: '10 ct', style: 'coin-btn bg-amber-300 border-2 border-amber-600 font-black' },
    { value: 5, label: '5 ct', style: 'coin-btn bg-orange-300 border-2 border-orange-600 font-black' },
    { value: 2, label: '2 ct', style: 'coin-btn bg-orange-300 border-2 border-orange-600 font-black' },
    { value: 1, label: '1 ct', style: 'coin-btn bg-orange-300 border-2 border-orange-600 font-black' },
  ] as const;

  const renderKeypad = () => (
    <div className="grid grid-cols-3 gap-1.5">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
        <button
          key={digit}
          type="button"
          onClick={() => handleKeypadPress(digit)}
          className="min-h-[46px] rounded-xl font-mono font-black text-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white transition active:scale-95 shadow flex items-center justify-center touch-manipulation"
        >
          {digit}
        </button>
      ))}
      <button
        type="button"
        onClick={() => handleKeypadPress('C')}
        className="min-h-[46px] rounded-xl font-mono font-black text-base bg-rose-950 hover:bg-rose-900 border border-rose-700 text-rose-300 transition active:scale-95 shadow flex items-center justify-center touch-manipulation"
        title="Eingabe löschen"
      >
        C
      </button>
      <button
        type="button"
        onClick={() => handleKeypadPress('0')}
        className="min-h-[46px] rounded-xl font-mono font-black text-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white transition active:scale-95 shadow flex items-center justify-center touch-manipulation"
      >
        0
      </button>
      <button
        type="button"
        onClick={() => handleKeypadPress(',')}
        className="min-h-[46px] rounded-xl font-mono font-black text-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white transition active:scale-95 shadow flex items-center justify-center touch-manipulation"
      >
        ,
      </button>
    </div>
  );

  return (
    <div className={`space-y-2.5 ${className}`}>
      {!hideSummary && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-400">
            <span className="flex items-center gap-1.5 text-white">
              <Calculator className="w-4 h-4 text-emerald-400" />
              <span>Rückgeldrechner</span>
            </span>
            {givCents > 0 && (
              <button
                type="button"
                onClick={handleClear}
                className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1 font-bold py-1 px-2 rounded-lg"
              >
                <X className="w-3.5 h-3.5" />
                <span>Leeren</span>
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800">
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs text-slate-400 font-bold">Gegeben:</span>
              <span className="text-lg sm:text-2xl font-black font-mono text-amber-300">
                {formatCents(givCents)}
              </span>
            </div>

            <div className="flex items-baseline gap-1.5 text-right">
              <span className="text-xs text-slate-400 font-bold">Rückgeld:</span>
              <span
                className={`text-lg sm:text-2xl font-black font-mono ${
                  isSufficient ? 'text-emerald-400' : 'text-slate-500'
                }`}
              >
                {formatCents(changeCents)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Smart 1-Tap Schnellvorschläge (Passend, nächster 5er/10er/20er/50er) */}
      {quickSuggestions.length > 0 && (
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-emerald-400" />
            <span>Schnellwahl (1-Tap setzen)</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {quickSuggestions.map((s) => {
              const active = givCents === s.cents;
              return (
                <button
                  key={s.cents}
                  type="button"
                  onClick={() => handleSetDirectCents(s.cents)}
                  className={`min-h-[44px] px-2.5 py-1.5 rounded-xl border font-black font-mono text-xs sm:text-sm transition active:scale-95 touch-manipulation ${
                    active
                      ? 'bg-emerald-600 border-emerald-400 text-white shadow'
                      : s.isExact
                      ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300 hover:bg-emerald-900'
                      : 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                  }`}
                >
                  {s.isExact ? `Passend (${formatCents(s.cents)})` : s.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {layout === 'side-by-side' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
          <div className="space-y-2.5">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                <Banknote className="w-3 h-3 text-blue-400" />
                <span>Scheine (+ Addieren)</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {banknotesCents.map((note) => (
                  <button
                    key={note.value}
                    type="button"
                    onClick={() => handleAddCents(note.value)}
                    className={`min-h-[44px] rounded-xl border-2 font-black font-mono text-xs sm:text-sm transition active:scale-95 flex items-center justify-center shadow-sm touch-manipulation ${note.color}`}
                    title={`+ ${note.label}`}
                  >
                    <span>+{note.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                <Coins className="w-3 h-3 text-amber-400" />
                <span>Münzen (+ Addieren)</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {coinsCents.map((coin) => (
                  <button
                    key={coin.value}
                    type="button"
                    onClick={() => handleAddCents(coin.value)}
                    className={`min-h-[44px] rounded-xl flex items-center justify-center font-black font-mono text-xs shadow-sm transition active:scale-95 touch-manipulation ${coin.style}`}
                    title={`+ ${coin.label}`}
                  >
                    <span>{coin.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
              <Calculator className="w-3 h-3 text-emerald-400" />
              <span>Betrag eingeben</span>
            </div>
            {renderKeypad()}
          </div>
        </div>
      ) : (
        <>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
              <Banknote className="w-3 h-3 text-blue-400" />
              <span>Scheine (+ Addieren)</span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {banknotesCents.map((note) => (
                <button
                  key={note.value}
                  type="button"
                  onClick={() => handleAddCents(note.value)}
                  className={`min-h-[44px] rounded-xl border-2 font-black font-mono text-xs sm:text-sm transition active:scale-95 flex items-center justify-center shadow-sm touch-manipulation ${note.color}`}
                  title={`+ ${note.label}`}
                >
                  <span>+{note.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
              <Coins className="w-3 h-3 text-amber-400" />
              <span>Münzen (+ Addieren)</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {coinsCents.map((coin) => (
                <button
                  key={coin.value}
                  type="button"
                  onClick={() => handleAddCents(coin.value)}
                  className={`min-h-[44px] rounded-xl flex items-center justify-center font-black font-mono text-xs sm:text-sm shadow-sm transition active:scale-95 touch-manipulation ${coin.style}`}
                  title={`+ ${coin.label}`}
                >
                  <span>{coin.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div>{renderKeypad()}</div>
        </>
      )}
    </div>
  );
}

export default ChangeCalculator;
