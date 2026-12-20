'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { Search, X, Plus, Check, Keyboard } from 'lucide-react';
import { formatCents } from '@/lib/utils';
import { getEffectiveProductPrice } from '@/lib/pricing';
import { isProductActiveNow } from '@/lib/time-window';
import { triggerHapticFeedback } from '@/lib/socket-client';
import type { ProductCategoryDTO, ProductDTO } from '@/types/domain';

interface PosSearchModalProps {
  isOpen: boolean;
  categories: ProductCategoryDTO[];
  productCartCounts: Record<string, number>;
  totalCartCount: number;
  onSelectProduct: (product: ProductDTO) => void;
  onClose: () => void;
}

export function PosSearchModal({
  isOpen,
  categories,
  productCartCounts,
  totalCartCount,
  onSelectProduct,
  onClose,
}: PosSearchModalProps) {
  const [query, setQuery] = useState('');
  const [useVirtualKeyboard, setUseVirtualKeyboard] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    // Auf großen Touchscreens (>=1024px) virtuelle Tastatur optional voraktivieren; auf Smartphones native OS-Tastatur
    setUseVirtualKeyboard(typeof window !== 'undefined' && window.innerWidth >= 1024);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const allProducts = useMemo(() => {
    const list: Array<{ product: ProductDTO; categoryName: string }> = [];
    categories.forEach((cat) => {
      (cat.products || []).forEach((product) => {
        list.push({ product, categoryName: cat.name });
      });
    });
    return list;
  }, [categories]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allProducts.filter(({ product, categoryName }) => {
      if (product.hasTimeWindows && !isProductActiveNow(product)) return false;
      if (!q) return true;
      return (
        product.name.toLowerCase().includes(q) ||
        categoryName.toLowerCase().includes(q) ||
        Boolean(product.variants?.some((v) => v.name.toLowerCase().includes(q)))
      );
    });
  }, [allProducts, query]);

  if (!isOpen) return null;

  const pressKey = (ch: string) => {
    triggerHapticFeedback();
    setQuery((prev) => prev + ch);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 animate-in fade-in">
      <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-5xl max-h-[92dvh] h-[92dvh] sm:h-[85dvh] shadow-2xl flex flex-col overflow-hidden text-white">
        {/* Header */}
        <div className="p-3 sm:p-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="bg-emerald-600 text-white p-2 rounded-xl shrink-0">
              <Search className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black truncate">Artikelsuche</h3>
              <p className="text-xs text-slate-400 truncate">Artikel antippen zum Hinzufügen</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setUseVirtualKeyboard((v) => !v)}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 h-10 rounded-xl border text-xs font-bold transition ${
                useVirtualKeyboard
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
              title="Bildschirmtastatur ein-/ausblenden"
            >
              <Keyboard className="w-4 h-4" />
              <span>Tastatur</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded-xl text-slate-300"
              aria-label="Schließen"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
          {/* Search + List */}
          <div className="flex-1 flex flex-col overflow-hidden p-3 sm:p-4 min-h-0 lg:border-r border-slate-800">
            <div className="relative mb-2.5 shrink-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                autoFocus={!useVirtualKeyboard}
                inputMode={useVirtualKeyboard ? 'none' : 'search'}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Artikel oder Kategorie suchen …"
                className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-2xl pl-10 pr-11 py-2.5 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 font-bold"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white rounded-xl"
                  aria-label="Suche leeren"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="text-xs font-bold text-slate-400 mb-2 flex items-center justify-between shrink-0">
              <span>{matches.length} Artikel</span>
              {totalCartCount > 0 && <span className="text-emerald-400">Warenkorb: {totalCartCount}</span>}
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-0.5 min-h-0">
              {matches.length === 0 ? (
                <div className="text-center py-10 text-slate-500 text-sm">
                  Keine Artikel für &ldquo;{query}&rdquo; gefunden.
                </div>
              ) : (
                matches.map(({ product, categoryName }) => {
                  const isOut = product.isSoldOut;
                  const { effectivePriceCents } = getEffectiveProductPrice(product);
                  const inCart = productCartCounts[product.id] || 0;
                  const depCents =
                    typeof product.depositCents === 'number'
                      ? product.depositCents
                      : Math.round((product.deposit || 0) * 100);

                  return (
                    <button
                      key={product.id}
                      disabled={isOut}
                      type="button"
                      onClick={() => onSelectProduct(product)}
                      className={`w-full min-h-[56px] p-3 rounded-2xl border text-left flex items-center justify-between gap-2.5 transition select-none touch-manipulation ${
                        isOut
                          ? 'bg-slate-950/60 border-rose-900/40 opacity-40 cursor-not-allowed line-through'
                          : inCart > 0
                          ? 'bg-emerald-950/40 border-emerald-500/80 shadow'
                          : 'bg-slate-950 border-slate-800 hover:border-emerald-500 active:scale-[0.99]'
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="font-extrabold text-sm sm:text-base text-white truncate">{product.name}</div>
                        <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="bg-slate-800 px-1.5 py-0.5 rounded text-slate-300 font-semibold">
                            {categoryName}
                          </span>
                          {depCents > 0 && (
                            <span className="text-amber-400 font-semibold">+{formatCents(depCents)} Pfand</span>
                          )}
                          {isOut && <span className="text-rose-400 font-bold">Ausverkauft</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {inCart > 0 && (
                          <span className="bg-emerald-600 text-white font-black font-mono text-xs px-2 py-0.5 rounded-lg">
                            {inCart}×
                          </span>
                        )}
                        <span className="font-mono font-black text-emerald-400 text-sm sm:text-base">
                          {formatCents(effectivePriceCents)}
                        </span>
                        <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-200">
                          <Plus className="w-4 h-4" />
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Virtuelle Touch-Tastatur nur wenn aktiv (primär Tablets >=md/lg) */}
          {useVirtualKeyboard && (
            <div className="w-full lg:w-[440px] p-3 sm:p-4 bg-slate-950 border-t lg:border-t-0 flex flex-col justify-between shrink-0 gap-2">
              <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">Touch-Tastatur</div>
              <div className="flex flex-col gap-1.5 flex-1 justify-center">
                <div className="grid grid-cols-10 gap-1">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => pressKey(k)}
                      className="min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-white font-black text-sm border border-slate-700 touch-manipulation"
                    >
                      {k}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-11 gap-1">
                  {['Q', 'W', 'E', 'R', 'T', 'Z', 'U', 'I', 'O', 'P', 'Ü'].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => pressKey(k)}
                      className="min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-white font-black text-sm border border-slate-700 touch-manipulation"
                    >
                      {k}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-11 gap-1">
                  {['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'Ö', 'Ä'].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => pressKey(k)}
                      className="min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-white font-black text-sm border border-slate-700 touch-manipulation"
                    >
                      {k}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1">
                  <div className="grid grid-cols-7 gap-1 flex-1">
                    {['Y', 'X', 'C', 'V', 'B', 'N', 'M'].map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => pressKey(k)}
                        className="min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-white font-black text-sm border border-slate-700 touch-manipulation"
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHapticFeedback();
                      setQuery((prev) => prev.slice(0, -1));
                    }}
                    className="w-16 min-h-[44px] rounded-xl bg-rose-900/70 hover:bg-rose-800 active:scale-95 text-rose-100 font-bold border border-rose-700 touch-manipulation"
                    aria-label="Zurück"
                  >
                    ⌫
                  </button>
                </div>
                <div className="flex gap-1.5 mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHapticFeedback();
                      setQuery('');
                    }}
                    className="px-3 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs border border-slate-700"
                  >
                    Leeren
                  </button>
                  <button
                    type="button"
                    onClick={() => pressKey(' ')}
                    className="flex-1 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs border border-slate-700"
                  >
                    Leerzeichen
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center gap-1"
                  >
                    <Check className="w-4 h-4" />
                    <span>Fertig</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default PosSearchModal;
