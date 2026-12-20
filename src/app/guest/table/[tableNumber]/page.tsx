'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import {
  ShoppingCart,
  Plus,
  Minus,
  CheckCircle2,
  AlertCircle,
  Filter,
  Sparkles,
  ShieldAlert,
  Loader2,
  X,
  FileText,
  ExternalLink,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { EU_ALLERGENS, filterProductsByExcludedAllergens } from '@/lib/compliance';
import { getEffectiveProductPrice } from '@/lib/pricing';
import { isProductActiveNow } from '@/lib/time-window';
import { formatCents } from '@/lib/utils';
import { useToast } from '@/components/ui/toast';
import { ProductOptionsModal, type ProductOptionsSelection } from '@/components/shared/product-options-modal';
import { AllergenInfoModal } from '@/components/shared/allergen-info-modal';
import type { ProductCategoryDTO, ProductDTO } from '@/types/domain';

interface GuestCartItem {
  id: string;
  product: ProductDTO;
  quantity: number;
  unitPriceCents: number;
  depositCents: number;
  variantName?: string;
  selectedOptions: string[];
  note?: string;
}

export default function GuestTableOrderPage() {
  const { error } = useToast();
  const params = useParams();
  const searchParams = useSearchParams();
  const tableNumber = params.tableNumber as string;
  const qrToken = searchParams.get('token') || '';

  const [eventName, setEventName] = useState('OpenBon');
  const [categories, setCategories] = useState<ProductCategoryDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedAllergens, setSelectedAllergens] = useState<string[]>([]);
  const [showAllergenFilter, setShowAllergenFilter] = useState(false);
  const [cart, setCart] = useState<GuestCartItem[]>([]);
  const [guestNote, setGuestNote] = useState('');
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState<{ orderNumber: number; itemCount: number } | null>(null);
  const [selectedProductInfo, setSelectedProductInfo] = useState<ProductDTO | null>(null);
  const [productWithOptions, setProductWithOptions] = useState<ProductDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [menuFile, setMenuFile] = useState<{ url: string; filename: string } | null>(null);

  useEffect(() => {
    async function loadData() {
      try {
        const [cfgRes, catRes, prodRes, menuRes] = await Promise.all([
          fetch('/api/config/public').catch(() => null),
          fetch('/api/categories'),
          fetch('/api/products'),
          fetch('/api/bridge/menu-upload').catch(() => null),
        ]);
        if (cfgRes && cfgRes.ok) {
          const cfg = await cfgRes.json();
          if (cfg?.name) setEventName(cfg.name);
        }
        if (catRes.ok && prodRes.ok) {
          const catData = await catRes.json();
          const prodData = await prodRes.json();
          if (Array.isArray(catData)) setCategories(catData);
          if (Array.isArray(prodData)) {
            const normalized: ProductDTO[] = prodData.map((p: any) => ({
              ...p,
              priceCents: typeof p.priceCents === 'number' ? p.priceCents : Math.round((p.price ?? 0) * 100),
              depositCents: typeof p.depositCents === 'number' ? p.depositCents : Math.round((p.deposit ?? 0) * 100),
              happyHourPriceCents:
                p.happyHourPriceCents != null
                  ? p.happyHourPriceCents
                  : p.happyHourPrice != null
                  ? Math.round(p.happyHourPrice * 100)
                  : null,
              variants: (p.variants || []).map((v: any) => ({
                ...v,
                priceDeltaCents:
                  typeof v.priceDeltaCents === 'number' ? v.priceDeltaCents : Math.round((v.priceDelta ?? 0) * 100),
              })),
              options: (p.options || []).map((o: any) => ({
                ...o,
                priceDeltaCents:
                  typeof o.priceDeltaCents === 'number' ? o.priceDeltaCents : Math.round((o.priceDelta ?? 0) * 100),
              })),
            }));
            setProducts(normalized);
          }
        }
        if (menuRes && menuRes.ok) {
          const menuData = await menuRes.json();
          if (menuData?.exists && menuData?.url) setMenuFile(menuData);
        }
      } catch (err) {
        console.error('Fehler beim Laden:', err);
      } finally {
        setLoading(false);
      }
    }
    void loadData();
  }, []);

  const filteredProducts = useMemo(() => {
    const activeByTime = products.filter((p) => !p.hasTimeWindows || isProductActiveNow(p));
    const byCat =
      selectedCategory === 'ALL' ? activeByTime : activeByTime.filter((p) => p.categoryId === selectedCategory);
    return filterProductsByExcludedAllergens(byCat, selectedAllergens);
  }, [products, selectedCategory, selectedAllergens]);

  const productCartCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of cart) {
      counts[item.product.id] = (counts[item.product.id] || 0) + item.quantity;
    }
    return counts;
  }, [cart]);

  const addLineToCart = (
    product: ProductDTO,
    unitPriceCents: number,
    depositCents: number,
    quantity: number,
    variantName?: string,
    selectedOptions: string[] = [],
    note?: string
  ) => {
    const lineId = `${product.id}_${variantName || 'def'}_${selectedOptions.slice().sort().join('|')}_${(note || '').trim()}`;
    setCart((prev) => {
      const existing = prev.find((i) => i.id === lineId);
      if (existing) {
        return prev.map((i) => (i.id === lineId ? { ...i, quantity: i.quantity + quantity } : i));
      }
      return [
        ...prev,
        {
          id: lineId,
          product,
          quantity,
          unitPriceCents,
          depositCents,
          variantName,
          selectedOptions,
          note: note?.trim() || undefined,
        },
      ];
    });
  };

  const handleProductAdd = (product: ProductDTO) => {
    if (product.isSoldOut) return;
    const hasChoices =
      (product.variants && product.variants.length > 0) || (product.options && product.options.length > 0);
    if (hasChoices) {
      setProductWithOptions(product);
      return;
    }
    const { effectivePriceCents } = getEffectiveProductPrice(product);
    addLineToCart(product, effectivePriceCents, product.depositCents || 0, 1);
  };

  const handleOptionsConfirm = (sel: ProductOptionsSelection) => {
    addLineToCart(
      sel.product,
      sel.unitPriceCents,
      sel.depositCents,
      sel.quantity,
      sel.variant?.name,
      sel.selectedOptions,
      sel.customizationText
    );
  };

  const updateQuantity = (id: string, delta: number) => {
    setCart((prev) =>
      prev.map((it) => (it.id === id ? { ...it, quantity: it.quantity + delta } : it)).filter((it) => it.quantity > 0)
    );
  };

  const totalGrossCents = cart.reduce(
    (sum, item) => sum + (item.unitPriceCents + item.depositCents) * item.quantity,
    0
  );
  const totalItems = cart.reduce((sum, i) => sum + i.quantity, 0);

  const submitOrder = async () => {
    if (cart.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/guest/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tableNumber,
          qrToken,
          guestNote,
          items: cart.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
            variantName: item.variantName || null,
            selectedOptions: item.selectedOptions.length > 0 ? item.selectedOptions : undefined,
            customizationText: item.note || null,
          })),
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setOrderSuccess({ orderNumber: data.orderNumber, itemCount: data.itemCount });
        setCart([]);
        setGuestNote('');
        setIsCartOpen(false);
      } else {
        const errData = await res.json().catch(() => ({}));
        error(errData.error || 'Fehler bei der Bestellung');
      }
    } catch {
      error('Verbindungsfehler beim Absenden der Bestellung');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-slate-950 flex flex-col items-center justify-center text-slate-300 p-6">
        <Loader2 className="w-10 h-10 animate-spin text-blue-500 mb-3" />
        <p className="font-semibold text-base">Speisekarte wird geladen …</p>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-slate-950 text-slate-100 pb-28 font-sans antialiased">
      {/* Funktionierender Sticky-Header (ohne Staff-Navbar!) */}
      <header className="sticky top-0 z-40 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-3.5 sm:px-5 py-3 flex items-center justify-between gap-2 shadow-md safe-top">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="bg-blue-600/20 text-blue-300 font-black px-2.5 py-0.5 rounded-full text-xs border border-blue-500/40 shrink-0">
              Tisch {tableNumber}
            </span>
            <h1 className="font-extrabold text-base sm:text-lg tracking-tight text-white truncate">
              {eventName}
            </h1>
          </div>
          <p className="text-[11px] text-slate-400">OpenBon · Direkt vom Tisch bestellen</p>
        </div>

        <button
          type="button"
          onClick={() => setIsCartOpen(true)}
          className="relative min-w-[44px] min-h-[44px] px-3 bg-blue-600 hover:bg-blue-500 rounded-xl text-white shadow-lg transition active:scale-95 flex items-center justify-center gap-1.5 shrink-0"
          aria-label="Warenkorb öffnen"
        >
          <ShoppingCart className="w-5 h-5" />
          {totalItems > 0 && (
            <span className="bg-emerald-500 text-slate-950 text-xs font-black px-1.5 py-0.5 rounded-full">
              {totalItems}
            </span>
          )}
        </button>
      </header>

      <div className="max-w-4xl mx-auto px-3.5 sm:px-5 pt-3 space-y-3">
        {/* PDF-Speisekarte Banner */}
        {menuFile && (
          <div className="p-3 bg-indigo-950/40 border border-indigo-500/30 rounded-2xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 bg-indigo-600/20 text-indigo-400 rounded-xl shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">Speisekarte &amp; Aushang</div>
                <div className="text-[11px] text-indigo-300 truncate">Originalkarte als PDF ansehen</div>
              </div>
            </div>
            <a
              href={menuFile.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 min-h-[40px] bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shrink-0"
            >
              <span>Öffnen</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {/* Kategorien-Leiste + Einklappbarer 14-EU-Allergen-Filter */}
        <div className="flex items-center gap-2">
          <div className="flex-1 flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`min-h-[42px] px-3.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition shrink-0 ${
                selectedCategory === 'ALL'
                  ? 'bg-blue-600 text-white shadow'
                  : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800'
              }`}
            >
              Alle
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`min-h-[42px] px-3.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition shrink-0 ${
                  selectedCategory === cat.id
                    ? 'bg-blue-600 text-white shadow'
                    : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowAllergenFilter((v) => !v)}
            className={`min-h-[42px] px-3 rounded-xl text-xs font-bold border flex items-center gap-1.5 shrink-0 transition ${
              selectedAllergens.length > 0 || showAllergenFilter
                ? 'bg-amber-600 border-amber-400 text-white'
                : 'bg-slate-900 border-slate-800 text-slate-300'
            }`}
          >
            <Filter className="w-4 h-4" />
            <span className="hidden sm:inline">Allergene</span>
            {selectedAllergens.length > 0 && (
              <span className="bg-black/25 px-1.5 py-0.5 rounded-full text-[10px]">{selectedAllergens.length}</span>
            )}
            {showAllergenFilter ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Einklappbarer 14-EU-Allergen-Filter */}
        {showAllergenFilter && (
          <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-2xl space-y-2 animate-in fade-in">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-300">
                Artikel ausblenden, die folgende Allergene enthalten:
              </span>
              {selectedAllergens.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedAllergens([])}
                  className="text-xs text-blue-400 hover:underline font-bold shrink-0"
                >
                  Zurücksetzen
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {EU_ALLERGENS.map((al) => {
                const active = selectedAllergens.includes(al.code);
                return (
                  <button
                    key={al.code}
                    type="button"
                    onClick={() =>
                      setSelectedAllergens((prev) =>
                        active ? prev.filter((c) => c !== al.code) : [...prev, al.code]
                      )
                    }
                    className={`min-h-[36px] text-xs px-2.5 py-1 rounded-xl font-semibold border transition flex items-center gap-1 ${
                      active
                        ? 'bg-rose-600 text-white border-rose-400 font-bold'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {active && <X className="w-3 h-3" />}
                    <span>Ohne {al.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Produkt Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-6">
          {filteredProducts.map((product) => {
            const { effectivePriceCents, isHappyHourActive } = getEffectiveProductPrice(product);
            const inCart = productCartCounts[product.id] || 0;
            const hasChoices =
              (product.variants && product.variants.length > 0) || (product.options && product.options.length > 0);

            return (
              <div
                key={product.id}
                className={`bg-slate-900 border rounded-2xl p-4 flex flex-col justify-between transition shadow-sm ${
                  inCart > 0 ? 'border-emerald-500/80 ring-1 ring-emerald-500/30' : 'border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h3 className="font-bold text-white text-base leading-tight break-words">{product.name}</h3>
                      {inCart > 0 && (
                        <span className="bg-emerald-600 text-white font-mono font-black text-xs px-2 py-0.5 rounded-full shrink-0">
                          {inCart}×
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedProductInfo(product)}
                      className="w-9 h-9 -mr-1 -mt-1 flex items-center justify-center text-slate-400 hover:text-white rounded-xl shrink-0"
                      title="Allergene & Details"
                      aria-label={`Allergene für ${product.name}`}
                    >
                      <AlertCircle className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5 my-2">
                    {isHappyHourActive && (
                      <span className="bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-black px-2 py-0.5 rounded-md flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> HAPPY HOUR
                      </span>
                    )}
                    {product.hasAgeRestriction && product.minAge && (
                      <span className="bg-red-500/20 text-red-300 border border-red-500/30 text-[10px] font-black px-2 py-0.5 rounded-md flex items-center gap-1">
                        <ShieldAlert className="w-3 h-3" /> Ab {product.minAge} J.
                      </span>
                    )}
                    {(product.depositCents || 0) > 0 && (
                      <span className="bg-slate-800 text-amber-300 text-[10px] font-semibold px-2 py-0.5 rounded-md">
                        +{formatCents(product.depositCents)} Pfand
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 mt-2 pt-3 border-t border-slate-800/70">
                  <div className="font-mono">
                    <span className="text-lg font-extrabold text-emerald-400">
                      {formatCents(effectivePriceCents)}
                    </span>
                    {isHappyHourActive && product.priceCents > effectivePriceCents && (
                      <span className="text-xs text-slate-500 line-through ml-2">
                        {formatCents(product.priceCents)}
                      </span>
                    )}
                  </div>

                  {product.isSoldOut ? (
                    <span className="text-xs font-bold text-red-400 bg-red-950/40 border border-red-800/40 px-3 py-2 rounded-xl">
                      Ausverkauft
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleProductAdd(product)}
                      className="min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-500 active:scale-95 text-white font-bold text-sm rounded-xl shadow flex items-center gap-1.5 transition touch-manipulation"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{hasChoices ? 'Auswählen' : 'Hinzufügen'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Floating Warenkorb-Leiste */}
      {totalItems > 0 && !isCartOpen && (
        <div className="fixed bottom-3 left-3.5 right-3.5 z-40 max-w-md mx-auto safe-bottom">
          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            className="w-full min-h-[56px] py-3.5 px-5 bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white rounded-2xl shadow-2xl flex items-center justify-between font-black text-base transition"
          >
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5" />
              <span>Warenkorb ({totalItems})</span>
            </div>
            <span className="font-mono">{formatCents(totalGrossCents)}</span>
          </button>
        </div>
      )}

      {/* Warenkorb Drawer */}
      {isCartOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end">
          <div className="flex-1" onClick={() => setIsCartOpen(false)} />
          <div className="bg-slate-900 border-l border-slate-800 w-full max-w-md h-full flex flex-col p-4 sm:p-5 shadow-2xl safe-top safe-bottom">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 shrink-0">
              <h2 className="text-lg font-black text-white flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-blue-400" />
                <span>Tisch {tableNumber}</span>
              </h2>
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-800 text-slate-300"
                aria-label="Schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-3 space-y-2.5 min-h-0">
              {cart.length === 0 ? (
                <p className="text-slate-500 text-center py-8 text-sm">Ihr Warenkorb ist leer.</p>
              ) : (
                cart.map((item) => (
                  <div
                    key={item.id}
                    className="bg-slate-950 border border-slate-800 p-3 rounded-2xl flex items-center justify-between gap-2"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-white text-sm leading-tight truncate">
                        {item.product.name}
                        {item.variantName && <span className="text-blue-400 text-xs ml-1">({item.variantName})</span>}
                      </div>
                      {(item.selectedOptions.length > 0 || item.note) && (
                        <div className="text-[11px] text-amber-300 truncate">
                          {[...item.selectedOptions, item.note].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      <div className="font-mono text-xs text-slate-400">
                        {formatCents((item.unitPriceCents + item.depositCents) * item.quantity)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateQuantity(item.id, -1)}
                        className="w-10 h-10 rounded-xl bg-slate-800 text-white flex items-center justify-center"
                        aria-label="Weniger"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="font-mono font-bold text-sm w-6 text-center text-white">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateQuantity(item.id, 1)}
                        className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center"
                        aria-label="Mehr"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}

              {cart.length > 0 && (
                <div className="pt-2">
                  <label className="text-xs text-slate-400 font-bold block mb-1">
                    Anmerkung an Küche/Bar (optional):
                  </label>
                  <input
                    type="text"
                    value={guestNote}
                    onChange={(e) => setGuestNote(e.target.value)}
                    placeholder="z. B. Bitte alles zusammen bringen …"
                    className="w-full min-h-[44px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white placeholder-slate-500"
                  />
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-800 space-y-3 shrink-0">
              <div className="flex justify-between items-baseline text-slate-300 text-sm">
                <span>Gesamtbetrag (inkl. Pfand):</span>
                <span className="text-2xl font-mono font-black text-emerald-400">{formatCents(totalGrossCents)}</span>
              </div>
              <p className="text-[11px] text-slate-400 text-center">
                Bezahlung erfolgt wie gewohnt direkt bei Ihrer Bedienung am Tisch.
              </p>
              <button
                type="button"
                onClick={() => void submitOrder()}
                disabled={cart.length === 0 || isSubmitting}
                className="w-full min-h-[54px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-black text-base rounded-2xl shadow-xl flex items-center justify-center gap-2 active:scale-[0.98] transition"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Wird gesendet …</span>
                  </>
                ) : (
                  <span>Jetzt verbindlich bestellen</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bestellbestätigung */}
      {orderSuccess && (
        <div className="fixed inset-0 z-[65] bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 p-6 rounded-3xl max-w-sm w-full text-center shadow-2xl">
            <div className="w-16 h-16 bg-emerald-500/20 text-emerald-400 rounded-full flex items-center justify-center mx-auto mb-4 border border-emerald-500/40">
              <CheckCircle2 className="w-10 h-10" />
            </div>
            <h2 className="text-2xl font-black text-white mb-1">Bestellung übermittelt!</h2>
            <p className="text-slate-400 text-sm mb-4">
              Ihre Bestellung geht direkt an Küche und Ausschank. Abgerechnet wird später bei Ihrer Bedienung.
            </p>
            <div className="bg-slate-950 border border-slate-800 p-4 rounded-2xl mb-5">
              <span className="text-xs text-slate-400 uppercase tracking-widest font-bold">Bestellnummer</span>
              <div className="text-4xl font-mono font-black text-emerald-400 mt-1">#{orderSuccess.orderNumber}</div>
              <span className="text-xs text-slate-400 mt-1 block">
                {orderSuccess.itemCount} Position(en) · Tisch {tableNumber}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOrderSuccess(null)}
              className="w-full min-h-[48px] bg-blue-600 hover:bg-blue-500 text-white font-black rounded-2xl shadow-lg"
            >
              Weitere Artikel ansehen
            </button>
          </div>
        </div>
      )}

      <ProductOptionsModal
        isOpen={Boolean(productWithOptions)}
        product={productWithOptions}
        zIndexClass="z-[60]"
        onClose={() => setProductWithOptions(null)}
        onConfirm={handleOptionsConfirm}
      />

      <AllergenInfoModal
        isOpen={Boolean(selectedProductInfo)}
        product={selectedProductInfo}
        onClose={() => setSelectedProductInfo(null)}
      />
    </div>
  );
}
