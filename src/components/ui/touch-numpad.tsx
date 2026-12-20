'use client';

import React, { useState, useEffect } from 'react';
import { X, Delete, Check, Calculator } from 'lucide-react';
import { triggerHapticFeedback } from '@/lib/socket-client';

interface TouchNumpadModalProps {
  isOpen: boolean;
  title?: string;
  initialValue?: string;
  isCurrency?: boolean;
  onConfirm: (value: string) => void;
  onClose: () => void;
}

export function TouchNumpadModal({
  isOpen,
  title = 'Zahl eingeben',
  initialValue = '',
  isCurrency = false,
  onConfirm,
  onClose,
}: TouchNumpadModalProps) {
  const [val, setVal] = useState('');

  useEffect(() => {
    if (isOpen) {
      const clean = initialValue === '0' || initialValue === '0,00' ? '' : initialValue;
      setVal(clean);
    }
  }, [isOpen, initialValue]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleDigit = (d: string) => {
    triggerHapticFeedback();
    setVal((prev) => (prev === '0' ? d : prev + d));
  };

  const handleComma = () => {
    triggerHapticFeedback();
    setVal((prev) => {
      if (!prev) return '0,';
      if (prev.includes(',') || prev.includes('.')) return prev;
      return prev + ',';
    });
  };

  const handleBackspace = () => {
    triggerHapticFeedback();
    setVal((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    triggerHapticFeedback();
    setVal('');
  };

  const handleAddAmount = (addCents: number) => {
    triggerHapticFeedback();
    const currentNum = parseFloat((val || '0').replace(',', '.')) || 0;
    const nextNum = Math.max(0, currentNum + addCents / 100);
    setVal(nextNum.toFixed(2).replace('.', ','));
  };

  const handleDone = () => {
    triggerHapticFeedback();
    onConfirm(val);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-3 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150 select-none">
      <div className="w-full max-w-sm max-h-[92dvh] overflow-y-auto bg-slate-900 border-2 border-slate-700 rounded-3xl p-4 sm:p-5 shadow-2xl text-white flex flex-col items-center">
        {/* Header */}
        <div className="w-full flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-2 bg-blue-600/20 text-blue-400 border border-blue-500/30 rounded-xl shrink-0">
              <Calculator className="w-4 h-4" />
            </div>
            <span className="font-bold text-sm text-slate-200 truncate">{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center text-slate-400 hover:text-white rounded-xl bg-slate-800 transition shrink-0"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Display */}
        <div className="w-full my-3 p-3 bg-slate-950 border-2 border-slate-800 rounded-2xl flex items-center justify-between">
          <span className="text-xs text-slate-500 font-bold uppercase tracking-wider">Wert:</span>
          <span className="font-mono text-2xl sm:text-3xl font-black text-white tracking-tight">
            {val || <span className="text-slate-600">0,00</span>}
            {isCurrency && <span className="text-emerald-400 text-xl ml-1.5">€</span>}
          </span>
        </div>

        {/* Currency Quick Buttons */}
        {isCurrency && (
          <div className="grid grid-cols-4 gap-1.5 w-full mb-3">
            {[
              { label: '+5 €', cents: 500 },
              { label: '+10 €', cents: 1000 },
              { label: '+20 €', cents: 2000 },
              { label: '+50 €', cents: 5000 },
            ].map((btn, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleAddAmount(btn.cents)}
                className="min-h-[42px] bg-slate-800 hover:bg-slate-700 active:bg-blue-600 text-xs font-bold text-slate-200 rounded-xl border border-slate-700 transition touch-manipulation"
              >
                {btn.label}
              </button>
            ))}
          </div>
        )}

        {/* Numeric Buttons Grid */}
        <div className="grid grid-cols-3 gap-2 w-full mb-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigit(digit)}
              className="h-12 sm:h-14 bg-slate-800 hover:bg-slate-700 active:bg-blue-600 active:scale-95 text-xl font-bold text-white rounded-2xl border border-slate-700/80 shadow transition flex items-center justify-center touch-manipulation"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={handleClear}
            className="h-12 sm:h-14 bg-slate-800/60 hover:bg-slate-700 text-rose-400 font-bold text-sm rounded-2xl border border-slate-700/60 transition flex items-center justify-center touch-manipulation"
            title="Eingabe leeren"
          >
            C
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="h-12 sm:h-14 bg-slate-800 hover:bg-slate-700 active:bg-blue-600 active:scale-95 text-xl font-bold text-white rounded-2xl border border-slate-700/80 shadow transition flex items-center justify-center touch-manipulation"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleComma}
            className="h-12 sm:h-14 bg-slate-800 hover:bg-slate-700 active:bg-blue-600 active:scale-95 text-xl font-bold text-white rounded-2xl border border-slate-700/80 shadow transition flex items-center justify-center touch-manipulation"
          >
            ,
          </button>
        </div>

        {/* Bottom Actions */}
        <div className="grid grid-cols-3 gap-2 w-full">
          <button
            type="button"
            onClick={handleBackspace}
            className="h-14 bg-slate-800 hover:bg-slate-700 active:scale-95 rounded-2xl text-slate-200 font-bold border border-slate-600/80 flex items-center justify-center transition touch-manipulation shadow"
            title="Letztes Zeichen löschen"
            aria-label="Zurück"
          >
            <Delete className="w-5 h-5 text-slate-300" />
          </button>
          <button
            type="button"
            onClick={handleDone}
            className="col-span-2 h-14 bg-blue-600 hover:bg-blue-500 active:scale-95 rounded-2xl text-white font-black text-base flex items-center justify-center gap-2 shadow-lg transition touch-manipulation"
          >
            <Check className="w-5 h-5 stroke-[3]" />
            <span>Übernehmen</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface TouchNumberInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  value: string;
  onChangeValue: (val: string) => void;
  title?: string;
  isCurrency?: boolean;
}

export function TouchNumberInput({
  value,
  onChangeValue,
  title = 'Wert eingeben',
  isCurrency = false,
  className = '',
  placeholder = '0,00',
  autoFocus,
  ...props
}: TouchNumberInputProps) {
  const [showNumpad, setShowNumpad] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.replace(/[^0-9.,]/g, '');
    if (raw.length > 1 && raw.startsWith('0') && !raw.startsWith('0.') && !raw.startsWith('0,')) {
      raw = raw.replace(/^0+/, '');
    }
    onChangeValue(raw);
  };

  return (
    <>
      <div className="relative flex items-center w-full">
        <input
          type="text"
          inputMode="decimal"
          value={value}
          onChange={handleChange}
          onFocus={(e) => {
            e.target.select();
            if (props.onFocus) props.onFocus(e);
          }}
          placeholder={placeholder}
          className={`${className} pr-12`}
          autoFocus={autoFocus}
          {...props}
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setShowNumpad(true)}
          className="absolute right-1.5 w-10 h-10 flex items-center justify-center bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white rounded-xl border border-slate-700 transition"
          title="Touch-Ziffernblock öffnen"
          aria-label="Touch-Ziffernblock öffnen"
        >
          <Calculator className="w-4 h-4" />
        </button>
      </div>

      <TouchNumpadModal
        isOpen={showNumpad}
        title={title}
        initialValue={value}
        isCurrency={isCurrency}
        onConfirm={(nextVal) => onChangeValue(nextVal)}
        onClose={() => setShowNumpad(false)}
      />
    </>
  );
}
