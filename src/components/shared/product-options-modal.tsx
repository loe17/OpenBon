'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { X, Plus, Minus, Check, MessageSquarePlus, Sparkles } from 'lucide-react';
import { formatCents } from '@/lib/utils';
import { getEffectiveProductPrice } from '@/lib/pricing';
import { triggerHapticFeedback } from '@/lib/socket-client';
import type { ProductDTO, ProductVariantDTO } from '@/types/domain';

export interface ProductOptionsSelection {
  product: ProductDTO;
  variant: ProductVariantDTO | null;
  selectedOptions: string[];
  optionPriceDeltaCents: number;
  unitPriceCents: number;
  depositCents: number;
  taxRate: number;
  customizationText: string;
  quantity: number;
}

interface ProductOptionsModalProps {
  isOpen: boolean;
  product: ProductDTO | null;
  /** Standardmäßig z-[60], damit das Modal auch über dem Such-Modal (z-50) liegt. */
  zIndexClass?: string;
  allowNote?: boolean;
  confirmLabel?: string;
  onClose: () => void;
  onConfirm: (selection: ProductOptionsSelection) => void;
}

const NOTE_PREFIXES = ['ohne', 'extra', 'wenig', 'getrennt'] as const;
const QUICK_NOTE_TAGS = ['Zwiebeln', 'Eis', 'Zitrone', 'Ketchup', 'Mayo', 'Senf', 'Scharf', 'Warm'];

export function ProductOptionsModal({
  isOpen,
  product,
  zIndexClass = 'z-[60]',
  allowNote = true,
  confirmLabel = 'In den Warenkorb',
  onClose,
  onConfirm,
}: ProductOptionsModalProps) {
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [optionCounts, setOptionCounts] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const [activePrefix, setActivePrefix] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (!isOpen || !product) return;
    const availableVariants = (product.variants || []).filter((v) => !v.isSoldOut);
    setSelectedVariantId(availableVariants.length > 0 ? availableVariants[0].id : null);

    const initialCounts: Record<string, number> = {};
    for (const opt of product.options || []) {
      const def = Number(opt.defaultQuantity ?? 0);
      if (def > 0) initialCounts[opt.id] = def;
    }
    setOptionCounts(initialCounts);
    setNote('');
    setActivePrefix(null);
    setQuantity(1);
  }, [isOpen, product]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const effectiveBase = useMemo(() => {
    if (!product) return { priceCents: 0, isHappyHour: false };
    const hh = getEffectiveProductPrice(product);
    return {
      priceCents: hh.effectivePriceCents,
      isHappyHour: hh.isHappyHourActive,
    };
  }, [product]);

  if (!isOpen || !product) return null;

  const variants = product.variants || [];
  const options = product.options || [];
  const selectedVariant = variants.find((v) => v.id === selectedVariantId) || null;

  const variantDeltaCents = selectedVariant
    ? typeof selectedVariant.priceDeltaCents === 'number'
      ? selectedVariant.priceDeltaCents
      : Math.round((selectedVariant.priceDelta || 0) * 100)
    : 0;

  let optionPriceDeltaCents = 0;
  const formattedSelectedOptions: string[] = [];
  for (const opt of options) {
    const count = optionCounts[opt.id] || 0;
    if (count > 0) {
      const delta =
        typeof opt.priceDeltaCents === 'number' ? opt.priceDeltaCents : Math.round((opt.priceDelta || 0) * 100);
      optionPriceDeltaCents += delta * count;
      formattedSelectedOptions.push(count > 1 ? `${count}x ${opt.name}` : opt.name);
    }
  }

  const unitPriceCents = Math.max(0, effectiveBase.priceCents + variantDeltaCents + optionPriceDeltaCents);
  const baseDepositCents =
    typeof product.depositCents === 'number' ? product.depositCents : Math.round((product.deposit || 0) * 100);
  const depositCents =
    selectedVariant && typeof selectedVariant.depositCents === 'number'
      ? selectedVariant.depositCents
      : baseDepositCents;
  const taxRate = selectedVariant?.taxRate ?? product.taxRate ?? 19;
  const lineTotalCents = (unitPriceCents + depositCents) * quantity;

  const handleToggleOption = (optId: string, maxQty: number) => {
    triggerHapticFeedback();
    setOptionCounts((prev) => {
      const curr = prev[optId] || 0;
      if (maxQty <= 1) {
        return { ...prev, [optId]: curr > 0 ? 0 : 1 };
      }
      return { ...prev, [optId]: Math.min(maxQty, curr + 1) };
    });
  };

  const handleAdjustOption = (optId: string, delta: number, maxQty: number) => {
    triggerHapticFeedback();
    setOptionCounts((prev) => {
      const curr = prev[optId] || 0;
      const next = Math.max(0, Math.min(maxQty, curr + delta));
      return { ...prev, [optId]: next };
    });
  };

  const handleAddQuickTag = (tag: string) => {
    triggerHapticFeedback();
    const token = activePrefix ? `${activePrefix} ${tag}` : tag;
    setNote((prev) => {
      const trimmed = prev.trim();
      return trimmed ? `${trimmed}, ${token}` : token;
    });
    setActivePrefix(null);
  };

  const handleSubmit = () => {
    triggerHapticFeedback();
    onConfirm({
      product,
      variant: selectedVariant,
      selectedOptions: formattedSelectedOptions,
      optionPriceDeltaCents,
      unitPriceCents,
      depositCents,
      taxRate,
      customizationText: note.trim(),
      quantity,
    });
    onClose();
  };

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150`}
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] bg-slate-900 border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden text-white safe-bottom">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-black text-white leading-tight">{product.name}</h3>
              {effectiveBase.isHappyHour && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-bold">
                  <Sparkles className="w-3 h-3" /> Happy Hour
                </span>
              )}
            </div>
            <div className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
              <span className="font-mono font-bold text-emerald-400">{formatCents(unitPriceCents)}</span>
              {depositCents > 0 && (
                <span className="text-amber-400 font-semibold">+ {formatCents(depositCents)} Pfand</span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 min-h-0">
          {/* Varianten */}
          {variants.length > 0 && (
            <div>
              <div className="text-xs font-black uppercase tracking-wider text-slate-400 mb-2">
                Variante / Größe wählen
              </div>
              <div className="flex flex-wrap gap-2">
                {variants.map((v) => {
                  const active = selectedVariantId === v.id;
                  const vDelta =
                    typeof v.priceDeltaCents === 'number' ? v.priceDeltaCents : Math.round((v.priceDelta || 0) * 100);
                  const vPrice = Math.max(0, effectiveBase.priceCents + vDelta);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={v.isSoldOut}
                      onClick={() => {
                        triggerHapticFeedback();
                        setSelectedVariantId(v.id);
                      }}
                      className={`min-h-[48px] px-4 py-2 rounded-2xl border text-left transition active:scale-95 touch-manipulation flex flex-col justify-center ${
                        v.isSoldOut
                          ? 'opacity-40 cursor-not-allowed bg-slate-950 border-slate-800 line-through'
                          : active
                          ? 'bg-blue-600 border-blue-400 text-white shadow-md'
                          : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      <span className="font-bold text-sm leading-tight">{v.name}</span>
                      <span className={`font-mono text-xs ${active ? 'text-blue-100' : 'text-emerald-400'}`}>
                        {formatCents(vPrice)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Optionen / Extras */}
          {options.length > 0 && (
            <div>
              <div className="text-xs font-black uppercase tracking-wider text-slate-400 mb-2">
                Extras &amp; Optionen
              </div>
              <div className="space-y-2">
                {options.map((opt) => {
                  const count = optionCounts[opt.id] || 0;
                  const maxQty = Math.max(1, Number(opt.maxQuantity ?? 1));
                  const delta =
                    typeof opt.priceDeltaCents === 'number'
                      ? opt.priceDeltaCents
                      : Math.round((opt.priceDelta || 0) * 100);

                  if (maxQty === 1) {
                    const active = count > 0;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleToggleOption(opt.id, 1)}
                        className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-2 transition active:scale-[0.99] touch-manipulation ${
                          active
                            ? 'bg-emerald-600 border-emerald-400 text-white shadow'
                            : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        <span className="font-bold text-sm">{opt.name}</span>
                        <div className="flex items-center gap-2">
                          {delta !== 0 && (
                            <span className={`font-mono text-xs font-bold ${active ? 'text-emerald-100' : 'text-slate-400'}`}>
                              {delta > 0 ? `+${formatCents(delta)}` : formatCents(delta)}
                            </span>
                          )}
                          <span
                            className={`w-6 h-6 rounded-lg flex items-center justify-center border ${
                              active ? 'bg-white/20 border-white/40' : 'bg-slate-900 border-slate-600'
                            }`}
                          >
                            {active && <Check className="w-4 h-4 stroke-[3]" />}
                          </span>
                        </div>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={opt.id}
                      className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 ${
                        count > 0 ? 'bg-slate-800 border-emerald-500/60' : 'bg-slate-950/60 border-slate-800'
                      }`}
                    >
                      <div className="min-w-0 pl-1">
                        <div className="font-bold text-sm text-white truncate">{opt.name}</div>
                        <div className="text-xs font-mono text-slate-400">
                          {delta !== 0 ? `${delta > 0 ? '+' : ''}${formatCents(delta)} / Stk` : 'Kostenlos'} (max. {maxQty})
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={count <= 0}
                          onClick={() => handleAdjustOption(opt.id, -1, maxQty)}
                          className="w-11 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center disabled:opacity-40 touch-manipulation"
                          aria-label={`${opt.name} verringern`}
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="w-8 text-center font-mono font-black text-base">{count}</span>
                        <button
                          type="button"
                          disabled={count >= maxQty}
                          onClick={() => handleAdjustOption(opt.id, 1, maxQty)}
                          className="w-11 h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center disabled:opacity-40 touch-manipulation"
                          aria-label={`${opt.name} erhöhen`}
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sonderwunsch */}
          {allowNote && (
            <div className="space-y-2">
              <div className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <MessageSquarePlus className="w-3.5 h-3.5 text-blue-400" />
                <span>Sonderwunsch / Notiz</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {NOTE_PREFIXES.map((prefix) => {
                  const isActive = activePrefix === prefix;
                  return (
                    <button
                      key={prefix}
                      type="button"
                      onClick={() => {
                        triggerHapticFeedback();
                        setActivePrefix(isActive ? null : prefix);
                      }}
                      className={`min-h-[38px] px-3 py-1 rounded-xl text-xs font-black uppercase tracking-wider border transition touch-manipulation ${
                        isActive
                          ? 'bg-blue-600 border-blue-400 text-white shadow'
                          : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {prefix}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_NOTE_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleAddQuickTag(tag)}
                    className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-300 transition touch-manipulation"
                  >
                    {activePrefix ? `${activePrefix} ${tag}` : tag}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="z. B. ohne Zwiebeln, extra heiß …"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          )}
        </div>

        {/* Footer: Mengenstepper − 1 + & Bestätigen */}
        <div className="p-4 border-t border-slate-800 bg-slate-950 flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-2xl p-1">
            <button
              type="button"
              onClick={() => {
                triggerHapticFeedback();
                setQuantity((q) => Math.max(1, q - 1));
              }}
              className="w-11 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-white touch-manipulation"
              aria-label="Menge verringern"
            >
              <Minus className="w-5 h-5" />
            </button>
            <span className="w-9 text-center font-mono font-black text-lg">{quantity}</span>
            <button
              type="button"
              onClick={() => {
                triggerHapticFeedback();
                setQuantity((q) => Math.min(99, q + 1));
              }}
              className="w-11 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-white touch-manipulation"
              aria-label="Menge erhöhen"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            className="flex-1 min-h-[52px] px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white font-black text-sm sm:text-base flex items-center justify-between gap-2 shadow-lg transition touch-manipulation"
          >
            <span>{confirmLabel}</span>
            <span className="font-mono bg-black/20 px-2.5 py-1 rounded-xl text-sm">
              {formatCents(lineTotalCents)}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default ProductOptionsModal;
