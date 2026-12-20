'use client';

import React, { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSocket } from '@/components/providers/socket-provider';
import { triggerHapticFeedback, isAudioMuted, setAudioMuted } from '@/lib/socket-client';
import { formatCents } from '@/lib/utils';
import {
  ArrowLeft,
  Plus,
  Minus,
  Send,
  MessageSquarePlus,
  X,
  RefreshCw,
  PauseCircle,
  PlayCircle,
  ShieldAlert,
  Sparkles,
  Trash2,
  ChevronUp,
  ChevronDown,
  ShoppingBag,
  CreditCard,
  History,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { COURSES, type DiningTableDTO, type ProductCategoryDTO, type ProductDTO } from '@/types/domain';
import { calculateMinBirthdate } from '@/lib/compliance';
import { getEffectiveProductPrice } from '@/lib/pricing';
import { WaiterOrderHistoryModal } from '@/components/waiter/waiter-order-history-modal';
import { ProductOptionsModal, type ProductOptionsSelection } from '@/components/shared/product-options-modal';
import { AllergenInfoModal } from '@/components/shared/allergen-info-modal';
import { playConfirm } from '@/lib/audio-feedback';
import { sendWithOutboxFallback } from '@/lib/offline/outbox';
import { useToast } from '@/components/ui/toast';
import { isProductActiveNow } from '@/lib/time-window';
import StationGate from '@/components/auth/station-gate';

const parseWordsList = (raw: unknown): string[] => {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      return raw
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean);
    }
  }
  return [];
};

interface WordGroup {
  id: string;
  name: string;
  words: unknown;
}

interface CartItem {
  id: string;
  productId: string;
  name: string;
  unitPriceCents: number;
  depositCents: number;
  quantity: number;
  variantName?: string;
  selectedOptions: string[];
  customizationText?: string;
  courseNumber: number;
  isHold: boolean;
}

function WaiterOrderContent() {
  const router = useRouter();
  const { success, warning } = useToast();
  const searchParams = useSearchParams();
  const tableId = searchParams.get('tableId');
  const waiterFromUrl = searchParams.get('waiterName');
  const { socket } = useSocket();

  const [table, setTable] = useState<DiningTableDTO | null>(null);
  const [categories, setCategories] = useState<ProductCategoryDTO[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('openbon_cached_categories');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed)) return parsed;
        }
      } catch {}
    }
    return [];
  });
  const [selectedCatId, setSelectedCatId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('openbon_cached_categories');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed[0]?.id) return parsed[0].id;
        }
      } catch {}
    }
    return '';
  });

  const [selectedProductInfo, setSelectedProductInfo] = useState<ProductDTO | null>(null);
  const [productWithOptions, setProductWithOptions] = useState<ProductDTO | null>(null);
  const [enableAgeAlerts, setEnableAgeAlerts] = useState(true);
  const [enableCourses, setEnableCourses] = useState(false);

  const minBirth16 = calculateMinBirthdate(16);
  const minBirth18 = calculateMinBirthdate(18);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartExpanded, setCartExpanded] = useState(false);
  const [wordGroups, setWordGroups] = useState<WordGroup[]>([]);
  const [customizingItem, setCustomizingItem] = useState<CartItem | null>(null);
  const [selectedPrefix, setSelectedPrefix] = useState<string>('');
  const [customText, setCustomText] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [waiterName, setWaiterName] = useState('Bedienung');
  const [activeCourse, setActiveCourse] = useState<number>(1);
  const [holdNext, setHoldNext] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);

  const fetchCategories = () => {
    fetch('/api/categories')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) {
          setCategories(data);
          try {
            localStorage.setItem('openbon_cached_categories', JSON.stringify(data));
          } catch {}
          setSelectedCatId((prev) => (prev && data.some((c: any) => c.id === prev) ? prev : data[0].id));
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    const loadConfig = () => {
      fetch('/api/config/public', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((cfg) => {
          if (cfg && !cfg.error) {
            setEnableCourses(Boolean(cfg.enableCourses));
            setEnableAgeAlerts(Boolean(cfg.enableAgeVerificationAlerts ?? true));
          }
        })
        .catch(() => {});
    };
    loadConfig();

    const handleFocus = () => loadConfig();
    window.addEventListener('focus', handleFocus);

    if (socket) {
      const handleConfigUpdate = (updated: any) => {
        if (updated && typeof updated === 'object') {
          if ('enableCourses' in updated) setEnableCourses(Boolean(updated.enableCourses));
          if ('enableAgeVerificationAlerts' in updated) {
            setEnableAgeAlerts(Boolean(updated.enableAgeVerificationAlerts ?? true));
          }
        }
      };
      const handleWaiterSettled = (data: any) => {
        const saved = localStorage.getItem('pos_waiter_name')?.trim();
        if (
          saved &&
          data?.waiterName &&
          (saved.toLowerCase() === data.waiterName.toLowerCase() ||
            data.waiterName.toLowerCase().startsWith(saved.toLowerCase()))
        ) {
          localStorage.removeItem('pos_waiter_name');
          router.push('/waiter');
        }
      };

      socket.on('inventory:updated', fetchCategories);
      socket.on('product:updated', fetchCategories);
      socket.on('config:updated', handleConfigUpdate);
      socket.on('waiter:settled', handleWaiterSettled);

      return () => {
        window.removeEventListener('focus', handleFocus);
        socket.off('inventory:updated', fetchCategories);
        socket.off('product:updated', fetchCategories);
        socket.off('config:updated', handleConfigUpdate);
        socket.off('waiter:settled', handleWaiterSettled);
      };
    }

    return () => {
      window.removeEventListener('focus', handleFocus);
    };
  }, [socket, router]);

  useEffect(() => {
    setSoundMuted(isAudioMuted());
    setWaiterName(waiterFromUrl || localStorage.getItem('pos_waiter_name') || 'Bedienung');
    fetchCategories();

    fetch('/api/word-groups')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data)) {
          const seen = new Set<string>();
          const unique: WordGroup[] = [];
          for (const g of data) {
            const key = String(g.name || '').toLowerCase().trim();
            if (key && !seen.has(key)) {
              seen.add(key);
              unique.push(g);
            }
          }
          setWordGroups(unique);
        }
      })
      .catch(() => {});

    if (tableId) {
      fetch('/api/tables')
        .then((r) => (r.ok ? r.json() : []))
        .then((tables: DiningTableDTO[]) => {
          if (Array.isArray(tables)) {
            const found = tables.find((t) => t.id === tableId);
            if (found) setTable(found);
          }
        })
        .catch(() => {});
    }

    if (searchParams.get('repeat') === '1') {
      try {
        const raw = sessionStorage.getItem('openbon_repeat_cart');
        if (raw) {
          const lines = JSON.parse(raw) as Array<{
            productId: string;
            productName: string;
            quantity: number;
            unitPrice?: number;
            unitPriceCents?: number;
            deposit?: number;
            depositCents?: number;
            variantName: string | null;
            selectedOptions: unknown[];
            customizationText: string | null;
          }>;
          setCart(
            lines.map((l) => ({
              id: `${l.productId}_${l.variantName ?? 'default'}_rep`,
              productId: l.productId,
              name: l.productName,
              unitPriceCents:
                typeof l.unitPriceCents === 'number' ? l.unitPriceCents : Math.round((l.unitPrice || 0) * 100),
              depositCents:
                typeof l.depositCents === 'number' ? l.depositCents : Math.round((l.deposit || 0) * 100),
              quantity: l.quantity,
              variantName: l.variantName ?? undefined,
              selectedOptions: (l.selectedOptions ?? []).map((n: unknown) =>
                typeof n === 'string'
                  ? n
                  : typeof n === 'object' && n && 'name' in n
                  ? `${(n as any).quantity > 1 ? `${(n as any).quantity}x ` : ''}${(n as any).name}`
                  : ''
              ).filter(Boolean),
              customizationText: l.customizationText ?? undefined,
              courseNumber: 1,
              isHold: false,
            }))
          );
          setNotice('Letzte Runde übernommen – bitte prüfen und absenden.');
          sessionStorage.removeItem('openbon_repeat_cart');
        }
      } catch {}
    }
  }, [tableId, waiterFromUrl, searchParams]);

  const addLineToCart = (
    product: ProductDTO,
    unitPriceCents: number,
    depositCents: number,
    quantity: number,
    variantName?: string,
    selectedOptions: string[] = [],
    customizationText = ''
  ) => {
    if (product.isSoldOut) {
      setNotice(`Artikel "${product.name}" ist derzeit ausverkauft.`);
      return;
    }

    triggerHapticFeedback();
    const optionsKey = selectedOptions.slice().sort().join('|');
    const noteKey = customizationText.trim().toLowerCase();
    const lineId = `${product.id}_${variantName || 'def'}_${optionsKey}_${noteKey}_g${activeCourse}${holdNext ? '_h' : ''}`;

    setCart((prev) => {
      const existing = prev.find((i) => i.id === lineId);
      if (existing) {
        return prev.map((i) => (i.id === lineId ? { ...i, quantity: i.quantity + quantity } : i));
      }
      return [
        ...prev,
        {
          id: lineId,
          productId: product.id,
          name: product.name,
          unitPriceCents,
          depositCents,
          quantity,
          variantName,
          selectedOptions,
          customizationText: customizationText.trim() || undefined,
          courseNumber: activeCourse,
          isHold: holdNext,
        },
      ];
    });
  };

  const handleProductClick = (product: ProductDTO) => {
    if (product.isSoldOut) {
      setNotice(`Artikel "${product.name}" ist ausverkauft.`);
      return;
    }
    const hasChoices =
      (product.variants && product.variants.length > 0) || (product.options && product.options.length > 0);
    if (hasChoices) {
      setProductWithOptions(product);
      return;
    }
    const { effectivePriceCents } = getEffectiveProductPrice(product);
    const depCents =
      typeof product.depositCents === 'number' ? product.depositCents : Math.round((product.deposit || 0) * 100);
    addLineToCart(product, effectivePriceCents, depCents, 1);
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

  const updateQuantity = (lineId: string, delta: number) => {
    triggerHapticFeedback();
    setCart((prev) =>
      prev
        .map((item) => (item.id === lineId ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0)
    );
  };

  const cycleLineCourse = (lineId: string) => {
    triggerHapticFeedback();
    setCart((prev) =>
      prev.map((item) => (item.id === lineId ? { ...item, courseNumber: (item.courseNumber % 3) + 1 } : item))
    );
  };

  const toggleLineHold = (lineId: string) => {
    triggerHapticFeedback();
    setCart((prev) => prev.map((item) => (item.id === lineId ? { ...item, isHold: !item.isHold } : item)));
  };

  const openCustomizer = (item: CartItem) => {
    triggerHapticFeedback();
    setCustomizingItem(item);
    setSelectedPrefix('');
    setCustomText(item.customizationText || '');
  };

  const handlePrefixTap = (prefix: string) => {
    triggerHapticFeedback();
    setSelectedPrefix((prev) => (prev === prefix ? '' : prefix));
  };

  const handleIngredientTap = (ing: string) => {
    triggerHapticFeedback();
    const token = selectedPrefix ? `${selectedPrefix} ${ing}` : ing;
    setCustomText((prev) => (prev.trim() ? `${prev.trim()}, ${token}` : token));
    setSelectedPrefix('');
  };

  const saveCustomization = () => {
    if (!customizingItem) return;
    triggerHapticFeedback();
    setCart((prev) =>
      prev.map((item) =>
        item.id === customizingItem.id ? { ...item, customizationText: customText.trim() || undefined } : item
      )
    );
    setCustomizingItem(null);
  };

  const submitOrder = async (shouldPayNow = false) => {
    if (!tableId || cart.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    triggerHapticFeedback();

    try {
      const deviceId = localStorage.getItem('openbon_device_id') || localStorage.getItem('pos_device_id');
      const payload = {
        tableId,
        waiterName,
        deviceId,
        items: cart.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          variantName: item.variantName || undefined,
          selectedOptions: item.selectedOptions.length > 0 ? item.selectedOptions : undefined,
          customizationText: item.customizationText || undefined,
          courseNumber: item.courseNumber,
          isHold: item.isHold,
        })),
      };

      const result = await sendWithOutboxFallback('ORDER', '/api/orders', payload);

      if (result.success) {
        playConfirm();
        if (result.pending) {
          warning('Offline gespeichert – Bestellung wird automatisch übertragen.');
        } else {
          success(shouldPayNow ? 'Bestellung gebucht – weiter zum Kassieren.' : 'Bestellung an Küche/Schänke gesendet!');
        }

        if (shouldPayNow) {
          router.push(`/waiter/payment?tableId=${tableId}&waiterName=${encodeURIComponent(waiterName)}`);
        } else {
          router.push('/waiter');
        }
      } else {
        setNotice(result.error || 'Fehler beim Übermitteln der Bestellung.');
      }
    } catch {
      setNotice('Netzwerkfehler beim Absenden der Bestellung.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentCategory = categories.find((c) => c.id === selectedCatId);
  const displayedProducts = useMemo(
    () => (currentCategory?.products || []).filter((p) => !p.hasTimeWindows || isProductActiveNow(p)),
    [currentCategory]
  );

  const totalCents = useMemo(
    () => cart.reduce((sum, item) => sum + (item.unitPriceCents + item.depositCents) * item.quantity, 0),
    [cart]
  );
  const totalItemCount = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);

  const productCartCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of cart) {
      counts[item.productId] = (counts[item.productId] || 0) + item.quantity;
    }
    return counts;
  }, [cart]);

  // Sauberer Long-Press für Allergen-Info (ohne versehentliche Adds beim Scrollen)
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const longPressTriggeredRef = useRef(false);

  const startLongPress = (product: ProductDTO) => {
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      triggerHapticFeedback();
      setSelectedProductInfo(product);
    }, 650);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const renderCartItemsList = () =>
    cart.length === 0 ? (
      <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-center text-xs sm:text-sm text-slate-400 p-4">
        <ShoppingBag className="w-8 h-8 text-slate-700 mb-2" />
        <span>Tippe auf Artikel, um sie hinzuzufügen.</span>
      </div>
    ) : (
      <div className="space-y-2.5">
        {cart.map((item) => (
          <div key={item.id} className="p-3 bg-slate-900 border border-slate-800 rounded-2xl space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className="font-black text-sm sm:text-base text-white leading-snug break-words">
                  {item.name}
                  {item.variantName && <span className="ml-1.5 text-xs text-blue-400 font-bold">({item.variantName})</span>}
                </div>
                {item.selectedOptions.length > 0 && (
                  <div className="text-xs text-emerald-400 font-bold mt-0.5">+ {item.selectedOptions.join(', ')}</div>
                )}
                <div className="text-sm font-mono font-black text-amber-300 mt-0.5">
                  {formatCents((item.unitPriceCents + item.depositCents) * item.quantity)}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => updateQuantity(item.id, -1)}
                  className="w-11 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 flex items-center justify-center border border-slate-700 active:scale-95 touch-manipulation"
                  aria-label="Menge verringern"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-7 text-center font-black text-base font-mono text-white">{item.quantity}</span>
                <button
                  type="button"
                  onClick={() => updateQuantity(item.id, 1)}
                  className="w-11 h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center active:scale-95 touch-manipulation"
                  aria-label="Menge erhöhen"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-slate-800/70 text-xs">
              <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                {enableCourses && (
                  <>
                    <button
                      type="button"
                      onClick={() => cycleLineCourse(item.id)}
                      className="px-2 py-1 min-h-[32px] rounded-lg bg-violet-950/70 border border-violet-700 text-violet-200 font-bold text-[11px]"
                    >
                      Gang {item.courseNumber}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleLineHold(item.id)}
                      className={`px-2 py-1 min-h-[32px] rounded-lg border font-bold text-[11px] ${
                        item.isHold
                          ? 'bg-amber-600 border-amber-400 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-400'
                      }`}
                    >
                      {item.isHold ? 'HOLD' : 'Sofort'}
                    </button>
                  </>
                )}
                {item.customizationText ? (
                  <span className="text-amber-300 font-semibold italic truncate max-w-[160px]">
                    „{item.customizationText}“
                  </span>
                ) : !enableCourses ? (
                  <span className="text-slate-500">Kein Wunsch</span>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => openCustomizer(item)}
                className="text-blue-300 hover:text-blue-200 font-bold flex items-center gap-1 bg-blue-950/70 px-2.5 min-h-[34px] rounded-xl border border-blue-800 shrink-0 text-xs"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>{item.customizationText ? 'Ändern' : '+ Wunsch'}</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    );

  const renderActionButtons = (stacked = false) => (
    <div className={stacked ? 'flex flex-col gap-2' : 'grid grid-cols-12 gap-2'}>
      {/* Primär: Bestellen (sendet & zurück zum Tischplan) */}
      <button
        type="button"
        disabled={cart.length === 0 || isSubmitting}
        onClick={() => void submitOrder(false)}
        className={`${stacked ? 'w-full' : 'col-span-7'} min-h-[52px] px-3 rounded-2xl font-black text-sm sm:text-base flex items-center justify-center gap-2 shadow-lg transition active:scale-[0.98] touch-manipulation ${
          cart.length > 0 && !isSubmitting
            ? 'bg-blue-600 hover:bg-blue-500 text-white'
            : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
        }`}
      >
        <Send className="w-4 h-4 shrink-0" />
        <span className="truncate">{isSubmitting ? 'Sendet …' : `Bestellen (${formatCents(totalCents)})`}</span>
      </button>

      {/* Sekundär: Bestellen & sofort Kassieren */}
      <button
        type="button"
        disabled={cart.length === 0 || isSubmitting}
        onClick={() => void submitOrder(true)}
        className={`${stacked ? 'w-full' : 'col-span-5'} min-h-[48px] px-3 rounded-2xl font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-lg transition active:scale-[0.98] touch-manipulation ${
          cart.length > 0 && !isSubmitting
            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
            : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
        }`}
      >
        <CreditCard className="w-4 h-4 shrink-0" />
        <span className="truncate">{stacked ? 'Bestellen & Kassieren' : '& Kassieren'}</span>
      </button>
    </div>
  );

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden bg-slate-950 text-white max-w-full safe-top">
      {/* Top Header (56px Daumen-Leiste) */}
      <div className="h-14 px-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-1.5 shadow shrink-0">
        <button
          type="button"
          onClick={() => router.push('/waiter')}
          className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-200 flex items-center justify-center transition active:scale-95 shrink-0"
          title="Zurück zum Tischplan"
          aria-label="Zurück"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="flex-1 h-11 px-3 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between gap-2 min-w-0 overflow-hidden">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-extrabold text-sm text-white truncate">
              {table ? table.label : 'Tisch lädt …'}
            </span>
            {table?.section && (
              <span className="hidden sm:inline text-[10px] text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded font-bold shrink-0">
                {table.section}
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-400 font-medium truncate shrink-0">
            <span className="text-slate-200 font-bold">{waiterName}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowHistoryModal(true)}
          className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-800 text-blue-400 flex items-center justify-center transition active:scale-95 shrink-0"
          title="Bestellverlauf"
          aria-label="Bestellverlauf"
        >
          <History className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => {
            const next = !soundMuted;
            setSoundMuted(next);
            setAudioMuted(next);
            if (!next) setTimeout(() => playConfirm(), 50);
          }}
          className={`w-11 h-11 rounded-xl border flex items-center justify-center transition active:scale-95 shrink-0 ${
            soundMuted ? 'waiter-mute-btn' : 'bg-slate-900 border-slate-800 text-slate-300'
          }`}
          title={soundMuted ? 'Ton stummgeschaltet' : 'Ton aktiv'}
          aria-label="Ton umschalten"
        >
          {soundMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>
      </div>

      {/* Jugendschutz-Leiste (bricht sauber auf 360px um) */}
      {enableAgeAlerts && (
        <div className="bg-slate-900/95 border-b border-red-500/20 px-3 py-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono text-slate-300 shrink-0">
          <span className="bg-red-500/20 text-red-300 border border-red-500/30 px-1.5 py-0.5 rounded font-black text-[10px] inline-flex items-center gap-1">
            <ShieldAlert className="w-3 h-3" /> JUGENDSCHUTZ
          </span>
          <span>
            16+: <strong className="text-amber-400">≤{minBirth16.formattedDate}</strong>
          </span>
          <span>
            18+: <strong className="text-red-400">≤{minBirth18.formattedDate}</strong>
          </span>
        </div>
      )}

      {/* Kategorien-Leiste */}
      <div className="bg-slate-900 px-2.5 py-2 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => {
              triggerHapticFeedback();
              setSelectedCatId(cat.id);
            }}
            className={`pos-touch-btn min-h-[42px] px-3.5 rounded-xl text-xs sm:text-sm font-black whitespace-nowrap transition border shrink-0 ${
              selectedCatId === cat.id
                ? 'bg-blue-600 text-white border-blue-400 shadow'
                : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
            }`}
          >
            {cat.name}
          </button>
        ))}
      </div>

      {/* Gänge-Steuerung */}
      {enableCourses && (
        <div className="bg-slate-900 px-2.5 py-1.5 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {COURSES.map((c) => (
            <button
              key={c.number}
              type="button"
              onClick={() => {
                triggerHapticFeedback();
                setActiveCourse(c.number);
              }}
              className={`min-h-[36px] px-2.5 rounded-xl text-xs font-bold whitespace-nowrap border transition ${
                activeCourse === c.number
                  ? 'bg-violet-600 text-white border-violet-400'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
            >
              {c.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              triggerHapticFeedback();
              setHoldNext((v) => !v);
            }}
            className={`min-h-[36px] px-3 rounded-xl text-xs font-bold whitespace-nowrap border transition flex items-center gap-1 ml-auto shrink-0 ${
              holdNext ? 'bg-amber-600 text-white border-amber-400' : 'bg-slate-800 text-slate-400 border-slate-700'
            }`}
          >
            {holdNext ? <PauseCircle className="w-3.5 h-3.5" /> : <PlayCircle className="w-3.5 h-3.5" />}
            <span>{holdNext ? 'HOLD' : 'Sofort'}</span>
          </button>
        </div>
      )}

      {notice && (
        <div className="px-3 py-2 bg-amber-950 border-b border-amber-800 text-amber-200 text-xs font-bold flex items-center justify-between gap-2 shrink-0">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="p-1 shrink-0" aria-label="Schließen">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Split ab lg (10"-13" Tablets): Artikel links + Warenkorb rechts | Mobil: Artikel + Drawer unten */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Artikel-Raster */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-2 sm:p-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {displayedProducts.map((product) => {
                const isOut = product.isSoldOut;
                const { effectivePriceCents, isHappyHourActive } = getEffectiveProductPrice(product);
                const depCents =
                  typeof product.depositCents === 'number'
                    ? product.depositCents
                    : Math.round((product.deposit || 0) * 100);
                const inCartCount = productCartCounts[product.id] || 0;

                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={isOut}
                    onMouseDown={() => startLongPress(product)}
                    onMouseUp={cancelLongPress}
                    onMouseLeave={cancelLongPress}
                    onTouchStart={() => startLongPress(product)}
                    onTouchMove={cancelLongPress}
                    onTouchEnd={cancelLongPress}
                    onClick={() => {
                      if (longPressTriggeredRef.current) {
                        longPressTriggeredRef.current = false;
                        return;
                      }
                      handleProductClick(product);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setSelectedProductInfo(product);
                    }}
                    className={`pos-touch-btn relative flex flex-col justify-between p-2.5 sm:p-3 rounded-2xl border-2 text-left transition min-h-[88px] sm:min-h-[96px] select-none ${
                      isOut
                        ? 'bg-slate-950/60 border-rose-900/40 opacity-40 cursor-not-allowed line-through'
                        : inCartCount > 0
                        ? 'bg-slate-900 border-blue-500 shadow-md ring-1 ring-blue-500/40'
                        : 'bg-slate-900 border-slate-700 hover:border-blue-500'
                    }`}
                    style={{
                      borderLeftColor: isOut ? '#991b1b' : product.buttonColor || '#3b82f6',
                      borderLeftWidth: '5px',
                    }}
                  >
                    <div className="flex items-start justify-between gap-1 w-full">
                      <h3 className="font-extrabold text-xs sm:text-sm text-white leading-snug break-words line-clamp-2">
                        {product.name}
                      </h3>
                      <div className="flex flex-col items-end gap-0.5 shrink-0">
                        {isHappyHourActive && (
                          <span className="bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[9px] font-black px-1 py-0.5 rounded flex items-center gap-0.5">
                            <Sparkles className="w-2.5 h-2.5" /> HH
                          </span>
                        )}
                        {product.hasAgeRestriction && product.minAge && (
                          <span className="bg-red-500/20 text-red-300 border border-red-500/30 text-[9px] font-black px-1 py-0.5 rounded">
                            {product.minAge}+
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Preis & Pfand direkt sichtbar auf jeder Kachel */}
                    <div className="flex items-end justify-between gap-1 w-full mt-2">
                      <div className="min-w-0">
                        <span className="font-mono font-extrabold text-sm sm:text-base text-emerald-400 block leading-none">
                          {formatCents(effectivePriceCents)}
                        </span>
                        {depCents > 0 && (
                          <span className="text-[10px] font-bold text-amber-400 block mt-0.5">
                            +{formatCents(depCents)} Pfand
                          </span>
                        )}
                      </div>
                      {inCartCount > 0 && (
                        <span className="bg-blue-600 text-white font-black font-mono text-xs px-2 py-0.5 rounded-full shrink-0">
                          {inCartCount}×
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mobiler Einklapp-Drawer (<lg) */}
          <div className="lg:hidden">
            {cartExpanded && (
              <div
                className="fixed inset-0 bg-black/65 backdrop-blur-sm z-30"
                onClick={() => setCartExpanded(false)}
              />
            )}

            <div
              className={`bg-slate-900 border-t-2 border-slate-700 shadow-2xl flex flex-col safe-bottom ${
                cartExpanded ? 'fixed inset-x-0 bottom-0 z-40 max-h-[82dvh]' : 'relative z-20 shrink-0'
              }`}
            >
              <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 select-none shrink-0">
                <button
                  type="button"
                  onClick={() => setCartExpanded((p) => !p)}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left min-h-[42px]"
                >
                  <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400 shrink-0">
                    <ShoppingBag className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-black text-white block leading-tight">
                      Bestellung ({totalItemCount} Pos.)
                    </span>
                    <span className="text-sm font-mono font-black text-emerald-400 block">
                      {formatCents(totalCents)}
                    </span>
                  </div>
                </button>

                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCart([]);
                      success('Bestellliste geleert');
                    }}
                    className="w-11 h-11 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-400 flex items-center justify-center shrink-0"
                    aria-label="Bestellung leeren"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setCartExpanded((p) => !p)}
                  className="w-11 h-11 rounded-xl bg-slate-800 border border-slate-700 text-blue-400 flex items-center justify-center shrink-0"
                  aria-label={cartExpanded ? 'Warenkorb einklappen' : 'Warenkorb ausklappen'}
                >
                  {cartExpanded ? <ChevronDown className="w-6 h-6" /> : <ChevronUp className="w-6 h-6" />}
                </button>
              </div>

              {cartExpanded && (
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 bg-slate-950/90">
                  {renderCartItemsList()}
                </div>
              )}

              <div className="p-2.5 bg-slate-900 border-t border-slate-800 shrink-0">{renderActionButtons()}</div>
            </div>
          </div>
        </div>

        {/* Tablet/Desktop Split-Warenkorb ab lg (1024px–1366px) */}
        <aside className="hidden lg:flex w-[320px] xl:w-[360px] flex-none bg-slate-900 border-l border-slate-800 flex-col overflow-hidden shadow-xl">
          <div className="p-3.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div>
              <div className="font-black text-sm text-white">Tischbestellung ({totalItemCount})</div>
              <div className="font-mono font-black text-lg text-emerald-400">{formatCents(totalCents)}</div>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  success('Bestellliste geleert');
                }}
                className="min-h-[40px] px-3 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-400 text-xs font-bold flex items-center gap-1"
              >
                <Trash2 className="w-4 h-4" />
                <span>Leeren</span>
              </button>
            )}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-3 bg-slate-950/60">{renderCartItemsList()}</div>
          <div className="p-3 border-t border-slate-800 bg-slate-900 shrink-0">{renderActionButtons(true)}</div>
        </aside>
      </div>

      {/* Gemeinsames Varianten/Optionen-Modal inkl. Mengenstepper */}
      <ProductOptionsModal
        isOpen={Boolean(productWithOptions)}
        product={productWithOptions}
        zIndexClass="z-[60]"
        onClose={() => setProductWithOptions(null)}
        onConfirm={handleOptionsConfirm}
      />

      {/* Sonderwunsch-Modal mit aktivem Präfix-Highlight */}
      {customizingItem && (
        <div className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center sm:p-4 bg-black/85 backdrop-blur-sm animate-in fade-in">
          <div className="bg-slate-900 border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-3xl p-5 w-full max-w-lg max-h-[92dvh] flex flex-col shadow-2xl space-y-4 safe-bottom">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800 shrink-0">
              <div>
                <span className="text-xs text-blue-400 font-bold uppercase">Sonderwunsch</span>
                <h3 className="text-lg font-black text-white">{customizingItem.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                className="w-10 h-10 flex items-center justify-center text-slate-300 rounded-xl bg-slate-800"
                aria-label="Schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1 min-h-0">
              {wordGroups.map((group) => {
                const words = parseWordsList(group.words);
                const isPrefixGroup =
                  group.name.toLowerCase().includes('zusatz') ||
                  group.name.toLowerCase().includes('präfix') ||
                  words.some((w) => ['ohne', 'extra', 'wenig', 'viel'].includes(w.toLowerCase()));

                return (
                  <div key={group.id} className="space-y-1.5">
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
                      {group.name}
                      {isPrefixGroup && selectedPrefix && (
                        <span className="ml-2 text-blue-400 normal-case">Aktiv: „{selectedPrefix}“</span>
                      )}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {words.map((w, idx) => {
                        const isPrefixActive = isPrefixGroup && selectedPrefix === w;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => (isPrefixGroup ? handlePrefixTap(w) : handleIngredientTap(w))}
                            className={`pos-touch-btn min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                              isPrefixActive
                                ? 'bg-blue-600 border-blue-400 text-white shadow'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                            }`}
                          >
                            {!isPrefixGroup && selectedPrefix ? `${selectedPrefix} ${w}` : w}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              <div>
                <label className="text-xs font-bold text-slate-400 block mb-1">Freitext / Sonderanweisung:</label>
                <input
                  type="text"
                  placeholder="z. B. ohne Zwiebeln, extra kross …"
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
                />
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-2 border-t border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                className="flex-1 min-h-[48px] bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold uppercase"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={saveCustomization}
                className="flex-1 min-h-[48px] bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black uppercase shadow"
              >
                Übernehmen
              </button>
            </div>
          </div>
        </div>
      )}

      <AllergenInfoModal
        isOpen={Boolean(selectedProductInfo)}
        product={selectedProductInfo}
        onClose={() => setSelectedProductInfo(null)}
      />

      <WaiterOrderHistoryModal
        isOpen={showHistoryModal}
        onClose={() => setShowHistoryModal(false)}
        waiterName={waiterName}
        tableId={table?.id || tableId || undefined}
        tableLabel={table ? table.label : tableId ? `Tisch ${tableId}` : undefined}
      />
    </div>
  );
}

function WaiterOrderPageInner() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400">
          <RefreshCw className="w-6 h-6 animate-spin mr-2" />
          <span>Lade Bestellmaske …</span>
        </div>
      }
    >
      <WaiterOrderContent />
    </Suspense>
  );
}

export default function WaiterOrderPage() {
  return (
    <StationGate station="WAITER" label="Bestellung aufnehmen" allow={['WAITER']}>
      <WaiterOrderPageInner />
    </StationGate>
  );
}
