'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  ShoppingCart,
  Plus,
  Minus,
  CheckCircle2,
  Sparkles,
  CreditCard,
  RotateCcw,
  ChevronRight,
  Loader2,
  Trash2,
  Smartphone,
  ShieldAlert,
  Info,
  Search,
  X,
  Clock,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import { useSocket } from '@/components/providers/socket-provider';
import { getEffectiveProductPrice } from '@/lib/pricing';
import { isProductActiveNow } from '@/lib/time-window';
import { formatCents, generateIdempotencyKey } from '@/lib/utils';
import { getActiveCardPaymentMethod, hasAnyCardPaymentConfigured } from '@/lib/payment/methods';
import { sendWithOutboxFallback, removeOutboxItem } from '@/lib/offline/outbox';
import { useToast } from '@/components/ui/toast';
import { ProductOptionsModal, type ProductOptionsSelection } from '@/components/shared/product-options-modal';
import { AllergenInfoModal } from '@/components/shared/allergen-info-modal';
import PinModal from '@/components/auth/pin-modal';
import type { EventConfigDTO, ProductCategoryDTO, ProductDTO } from '@/types/domain';

interface KioskCartItem {
  id: string;
  product: ProductDTO;
  quantity: number;
  unitPriceCents: number;
  depositCents: number;
  variantName?: string;
  selectedOptions: string[];
  customizationText?: string;
}

const IDLE_WARNING_SEC = 45;
const IDLE_RESET_SEC = 60;
const SUCCESS_AUTO_RESET_SEC = 12;

/**
 * SB-Bestellterminal (Kiosk) — optimiert für 15"–27" Touchscreens
 * sowohl im Hochformat (1080×1920 Stele mit rollstuhlgerechter unterer Bedienzone)
 * als auch im Querformat (1920×1080 Thekenterminal).
 */
export default function KioskPage() {
  const router = useRouter();
  const { error, warning } = useToast();
  const { socket } = useSocket();

  const [config, setConfig] = useState<EventConfigDTO | null>(null);
  const [categories, setCategories] = useState<ProductCategoryDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [kioskSearch, setKioskSearch] = useState('');
  const [cart, setCart] = useState<KioskCartItem[]>([]);
  const [step, setStep] = useState<'WELCOME' | 'SELECT' | 'PAYMENT' | 'SUCCESS'>('WELCOME');
  const [orderResult, setOrderResult] = useState<{ tokenNumber: string; orderNumber: number } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  // Portrait vs. Landscape Detection für 15"–27" Stelen & Theken
  const [isPortrait, setIsPortrait] = useState(false);
  const [showPortraitCartSheet, setShowPortraitCartSheet] = useState(false);

  // Modals
  const [productWithOptions, setProductWithOptions] = useState<ProductDTO | null>(null);
  const [allergenProduct, setAllergenProduct] = useState<ProductDTO | null>(null);
  const [showAdminExitPin, setShowAdminExitPin] = useState(false);

  // Zahlungssitzung
  const [paymentSessionId, setPaymentSessionId] = useState<string | null>(null);
  const [terminalWaiting, setTerminalWaiting] = useState(false);
  const [countdown, setCountdown] = useState(120);

  // Echter Inaktivitäts-Timer (60s Idle mit 15s Warn-Overlay) & 12s Success-Auto-Reset
  const lastActivityRef = useRef<number>(Date.now());
  const [idleWarningRemaining, setIdleWarningRemaining] = useState<number | null>(null);
  const [successCountdown, setSuccessCountdown] = useState<number>(SUCCESS_AUTO_RESET_SEC);

  // 5-Sekunden-Long-Press auf Logo für geschützten Admin-Exit
  const adminPressTimerRef = useRef<NodeJS.Timeout | null>(null);

  const resetToWelcome = useCallback(() => {
    setCart([]);
    setKioskSearch('');
    setSelectedCategory('ALL');
    setOrderResult(null);
    setTerminalWaiting(false);
    setPaymentSessionId(null);
    setShowPortraitCartSheet(false);
    setIdleWarningRemaining(null);
    setStep('WELCOME');
  }, []);

  const touchActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
    setIdleWarningRemaining(null);
  }, []);

  useEffect(() => {
    const updateOrientation = () => {
      setIsPortrait(window.innerHeight > window.innerWidth);
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    return () => window.removeEventListener('resize', updateOrientation);
  }, []);

  useEffect(() => {
    async function load() {
      try {
        const [cfgRes, catRes, prodRes] = await Promise.all([
          fetch('/api/config/public', { cache: 'no-store' }),
          fetch('/api/categories'),
          fetch('/api/products'),
        ]);
        if (cfgRes.ok) {
          const cfg = await cfgRes.json();
          if (cfg && !cfg.error) setConfig(cfg);
        }
        if (catRes.ok && prodRes.ok) {
          const catData = await catRes.json();
          const prodData = await prodRes.json();
          if (Array.isArray(catData)) setCategories(catData);
          if (Array.isArray(prodData)) {
            setProducts(
              prodData.map((p: any) => ({
                ...p,
                priceCents: typeof p.priceCents === 'number' ? p.priceCents : Math.round((p.price ?? 0) * 100),
                depositCents: typeof p.depositCents === 'number' ? p.depositCents : Math.round((p.deposit ?? 0) * 100),
                happyHourPriceCents:
                  p.happyHourPriceCents != null
                    ? p.happyHourPriceCents
                    : p.happyHourPrice != null
                    ? Math.round(p.happyHourPrice * 100)
                    : null,
              }))
            );
          }
        }
      } catch (err) {
        console.error('Kiosk Load Error:', err);
      }
    }
    void load();
  }, []);

  // Echter 60s Idle-Reset-Timer (aktiv in SELECT, pausiert in WELCOME/PAYMENT/SUCCESS)
  useEffect(() => {
    if (step !== 'SELECT') {
      setIdleWarningRemaining(null);
      return;
    }
    const tick = setInterval(() => {
      const idleSec = Math.floor((Date.now() - lastActivityRef.current) / 1000);
      if (idleSec >= IDLE_RESET_SEC) {
        resetToWelcome();
      } else if (idleSec >= IDLE_WARNING_SEC) {
        setIdleWarningRemaining(IDLE_RESET_SEC - idleSec);
      } else {
        setIdleWarningRemaining(null);
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [step, resetToWelcome]);

  // 12s Auto-Reset nach erfolgreicher Bestellnummer
  useEffect(() => {
    if (step !== 'SUCCESS') return;
    setSuccessCountdown(SUCCESS_AUTO_RESET_SEC);
    const tick = setInterval(() => {
      setSuccessCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(tick);
          resetToWelcome();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(tick);
  }, [step, resetToWelcome]);

  const addLineToCart = (
    product: ProductDTO,
    unitPriceCents: number,
    depositCents: number,
    quantity: number,
    variantName?: string,
    selectedOptions: string[] = [],
    customizationText?: string
  ) => {
    touchActivity();
    const lineId = `${product.id}_${variantName || 'def'}_${selectedOptions.slice().sort().join('|')}`;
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
          customizationText,
        },
      ];
    });
  };

  const handleProductTap = (product: ProductDTO) => {
    touchActivity();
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

  const updateQuantity = (lineId: string, delta: number) => {
    touchActivity();
    setCart((prev) =>
      prev.map((i) => (i.id === lineId ? { ...i, quantity: i.quantity + delta } : i)).filter((i) => i.quantity > 0)
    );
  };

  const totalGrossCents = useMemo(
    () => cart.reduce((sum, item) => sum + (item.unitPriceCents + item.depositCents) * item.quantity, 0),
    [cart]
  );
  const totalDepositCents = useMemo(
    () => cart.reduce((sum, item) => sum + item.depositCents * item.quantity, 0),
    [cart]
  );
  const totalItems = useMemo(() => cart.reduce((sum, i) => sum + i.quantity, 0), [cart]);

  const productCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart) map[item.product.id] = (map[item.product.id] || 0) + item.quantity;
    return map;
  }, [cart]);

  const activeCardMethod = getActiveCardPaymentMethod(config);
  const cardConfigured = hasAnyCardPaymentConfigured(config);

  const executeKioskPayment = useCallback(
    async (method: string) => {
      setIsProcessing(true);
      touchActivity();
      try {
        const kioskIdempotencyKey = generateIdempotencyKey('kiosk');
        const result = await sendWithOutboxFallback('ORDER', '/api/orders/checkout', {
          orderType: 'KIOSK',
          source: 'KIOSK',
          waiterName: 'SB-Kiosk Terminal',
          idempotencyKey: kioskIdempotencyKey,
          paymentMethod: method,
          givenAmountCents: totalGrossCents,
          printReceipt: true,
          openDrawer: false,
          items: cart.map((i) => ({
            productId: i.product.id,
            quantity: i.quantity,
            variantName: i.variantName || undefined,
            selectedOptions: i.selectedOptions.length > 0 ? i.selectedOptions : undefined,
            customizationText: i.customizationText || undefined,
          })),
        });

        if (!result.success) {
          throw new Error(result.error || 'Bestellung fehlgeschlagen');
        }
        if (result.pending) {
          await removeOutboxItem(kioskIdempotencyKey);
          throw new Error('Kasse ist derzeit nicht erreichbar. Bitte wenden Sie sich an das Personal.');
        }

        const orderData = result.data;
        const tokenStr = `#K-${String(orderData?.tokenNumber || orderData?.orderNumber || 1).padStart(3, '0')}`;
        setOrderResult({ tokenNumber: tokenStr, orderNumber: orderData?.orderNumber || 0 });
        setStep('SUCCESS');
        setCart([]);
        setShowPortraitCartSheet(false);
        setTerminalWaiting(false);
        setPaymentSessionId(null);
      } catch (err) {
        error(err instanceof Error ? err.message : 'Zahlungsvorgang fehlgeschlagen.');
        setTerminalWaiting(false);
      } finally {
        setIsProcessing(false);
      }
    },
    [cart, totalGrossCents, touchActivity, error]
  );

  const startTerminalPayment = useCallback(async () => {
    if (!cardConfigured || !activeCardMethod) {
      warning('Kein Kartenterminal konfiguriert. Bitte wenden Sie sich an das Personal.');
      return;
    }

    setIsProcessing(true);
    setTerminalWaiting(true);
    setCountdown(120);
    try {
      const res = await fetch('/api/payments/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: activeCardMethod,
          amountCents: totalGrossCents,
          orderType: 'KIOSK',
          deviceId: 'kiosk-1',
          waiterName: 'SB-Kiosk',
          title: `SB-Kiosk (${totalItems} Artikel)`,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.status === 'COMPLETED' || data.syncResult?.status === 'SUCCESS') {
          await executeKioskPayment(activeCardMethod);
          return;
        }
        setPaymentSessionId(data.sessionId);
      } else {
        const errData = await res.json().catch(() => ({}));
        error('Kartenterminal nicht bereit: ' + (errData.error || 'Verbindungsfehler'));
        setTerminalWaiting(false);
      }
    } catch (e) {
      error('Verbindungsfehler zum Terminal: ' + (e instanceof Error ? e.message : String(e)));
      setTerminalWaiting(false);
    } finally {
      setIsProcessing(false);
    }
  }, [activeCardMethod, cardConfigured, totalGrossCents, totalItems, executeKioskPayment, error, warning]);

  const cancelTerminalPayment = async () => {
    if (paymentSessionId) {
      try {
        await fetch(`/api/payments/session/${paymentSessionId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'CANCEL', reason: 'Am Kiosk abgebrochen' }),
        });
      } catch {}
    }
    setTerminalWaiting(false);
    setPaymentSessionId(null);
    setStep('SELECT');
    touchActivity();
  };

  useEffect(() => {
    if (!socket || !paymentSessionId) return;
    const handleCompleted = (data: { sessionId: string }) => {
      if (data.sessionId === paymentSessionId) {
        void executeKioskPayment(activeCardMethod || 'CARD_TERMINAL');
      }
    };
    const handleCancelled = (data: { sessionId: string }) => {
      if (data.sessionId === paymentSessionId) {
        setTerminalWaiting(false);
        setPaymentSessionId(null);
        error('Zahlung am Terminal abgebrochen.');
      }
    };
    socket.on('payment:completed', handleCompleted);
    socket.on('payment:cancelled', handleCancelled);
    return () => {
      socket.off('payment:completed', handleCompleted);
      socket.off('payment:cancelled', handleCancelled);
    };
  }, [socket, paymentSessionId, activeCardMethod, executeKioskPayment, error]);

  useEffect(() => {
    if (!terminalWaiting) return;
    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setTerminalWaiting(false);
          setPaymentSessionId(null);
          error('Zeitüberschreitung: Zahlung nicht rechtzeitig autorisiert.');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [terminalWaiting, error]);

  const visibleProducts = useMemo(() => {
    const q = kioskSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (p.hasTimeWindows && !isProductActiveNow(p)) return false;
      if (selectedCategory !== 'ALL' && p.categoryId !== selectedCategory) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, selectedCategory, kioskSearch]);

  // 5-Sekunden-Long-Press auf Logo öffnet Admin-PIN-Exit
  const startAdminLogoPress = () => {
    if (adminPressTimerRef.current) clearTimeout(adminPressTimerRef.current);
    adminPressTimerRef.current = setTimeout(() => {
      setShowAdminExitPin(true);
    }, 5000);
  };
  const cancelAdminLogoPress = () => {
    if (adminPressTimerRef.current) {
      clearTimeout(adminPressTimerRef.current);
      adminPressTimerRef.current = null;
    }
  };

  /* ======================= WILLKOMMENS- / ATTRAKTIONS-SCREEN ======================= */
  if (step === 'WELCOME') {
    return (
      <div
        onClick={() => {
          touchActivity();
          setStep('SELECT');
        }}
        className="h-[100dvh] bg-slate-950 text-white flex flex-col items-center justify-between p-8 sm:p-12 select-none cursor-pointer relative overflow-hidden"
      >
        <div
          onMouseDown={(e) => {
            e.stopPropagation();
            startAdminLogoPress();
          }}
          onMouseUp={cancelAdminLogoPress}
          onMouseLeave={cancelAdminLogoPress}
          onTouchStart={(e) => {
            e.stopPropagation();
            startAdminLogoPress();
          }}
          onTouchEnd={cancelAdminLogoPress}
          className="flex items-center gap-3 self-start"
        >
          <div className="w-14 h-14 bg-blue-600 rounded-2xl flex items-center justify-center font-black text-2xl shadow-lg">
            OB
          </div>
          <div>
            <div className="font-black text-xl tracking-tight">{config?.name || 'OpenBon'}</div>
            <div className="text-xs text-slate-400 font-semibold">SB-Bestellterminal</div>
          </div>
        </div>

        <div className="text-center max-w-2xl space-y-6 my-auto">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-blue-600/20 border border-blue-500/40 text-blue-300 font-black text-sm uppercase tracking-widest">
            <Sparkles className="w-4 h-4" />
            <span>Selbstbedienung · Kartenzahlung</span>
          </div>
          <h1 className="text-5xl sm:text-7xl font-black tracking-tight leading-tight">
            Hier bestellen &amp; direkt abholen
          </h1>
          <p className="text-lg sm:text-2xl text-slate-400 font-medium">
            Einfach Speisen &amp; Getränke antippen, kontaktlos bezahlen und Abholnummer mitnehmen.
          </p>
        </div>

        <div className="w-full max-w-xl pb-4">
          <button
            type="button"
            className="w-full min-h-[84px] px-8 py-6 rounded-3xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-2xl sm:text-3xl shadow-2xl flex items-center justify-center gap-4 animate-pulse"
          >
            <span>Tippen zum Bestellen</span>
            <ArrowRight className="w-8 h-8" />
          </button>
        </div>

        <PinModal
          isOpen={showAdminExitPin}
          title="Kiosk verlassen (Admin-PIN)"
          stationType="ADMIN"
          onClose={() => setShowAdminExitPin(false)}
          onSuccess={() => {
            setShowAdminExitPin(false);
            router.push('/admin/dashboard');
          }}
        />
      </div>
    );
  }

  return (
    <div
      onClick={touchActivity}
      className="h-[100dvh] bg-slate-950 text-slate-100 flex flex-col font-sans select-none overflow-hidden"
    >
      {/* Kiosk Header (5s Long-Press auf OB-Logo = geschützter Admin-Exit) */}
      <header className="bg-slate-900 border-b border-slate-800 px-5 sm:px-8 py-4 flex items-center justify-between gap-4 shadow-lg shrink-0">
        <div
          onMouseDown={startAdminLogoPress}
          onMouseUp={cancelAdminLogoPress}
          onMouseLeave={cancelAdminLogoPress}
          onTouchStart={startAdminLogoPress}
          onTouchEnd={cancelAdminLogoPress}
          className="flex items-center gap-3.5 min-w-0"
        >
          <div className="w-12 h-12 sm:w-14 sm:h-14 bg-blue-600 rounded-2xl flex items-center justify-center shadow-lg font-black text-xl sm:text-2xl shrink-0">
            OB
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white truncate">
              {config?.name || 'OpenBon'} · Selbstbedienung
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-slate-400 truncate">
              Artikel antippen · Bezahlung mit Karte
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={resetToWelcome}
          className="flex items-center gap-2 px-5 min-h-[56px] bg-rose-950/70 hover:bg-rose-600 text-rose-200 hover:text-white border border-rose-700 rounded-2xl font-black text-sm sm:text-base transition active:scale-95 shrink-0 touch-manipulation"
        >
          <Trash2 className="w-5 h-5" />
          <span>Neu starten</span>
        </button>
      </header>

      {/* Hauptbereich */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* ERFOLGS-SCREEN mit automatischem 12s Reset */}
        {step === 'SUCCESS' && orderResult && (
          <div className="flex-1 flex flex-col items-center justify-center p-8 overflow-y-auto">
            <div className="bg-slate-900 border border-slate-700 rounded-3xl p-8 sm:p-12 max-w-xl w-full text-center shadow-2xl space-y-6">
              <div className="w-24 h-24 bg-emerald-500/20 text-emerald-400 rounded-full flex items-center justify-center mx-auto border-2 border-emerald-500/40">
                <CheckCircle2 className="w-14 h-14" />
              </div>
              <div>
                <h2 className="text-3xl sm:text-4xl font-black text-white mb-2">Vielen Dank!</h2>
                <p className="text-slate-300 text-base sm:text-lg">
                  Ihr Abholbon wird jetzt gedruckt. Bitte merken Sie sich Ihre Nummer:
                </p>
              </div>
              <div className="bg-slate-950 border-2 border-emerald-500/50 p-6 rounded-3xl">
                <span className="text-sm text-slate-400 uppercase tracking-widest font-bold block mb-1">
                  Ihre Abholnummer
                </span>
                <div className="text-6xl sm:text-7xl font-mono font-black text-emerald-400 tracking-wider">
                  {orderResult.tokenNumber}
                </div>
              </div>
              <button
                type="button"
                onClick={resetToWelcome}
                className="w-full min-h-[68px] bg-blue-600 hover:bg-blue-500 text-white font-black text-xl rounded-2xl shadow-xl transition active:scale-95"
              >
                Fertig ({successCountdown}s)
              </button>
            </div>
          </div>
        )}

        {/* BEZAHL-SCREEN (OHNE öffentlichen Zahlungs-Bypass!) */}
        {step === 'PAYMENT' && (
          <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-8 overflow-y-auto">
            <div className="bg-slate-900 border border-slate-700 rounded-3xl p-8 sm:p-10 max-w-xl w-full text-center shadow-2xl space-y-6">
              <div className="w-24 h-24 bg-blue-600/20 text-blue-400 rounded-3xl flex items-center justify-center mx-auto border border-blue-500/40 relative">
                <Smartphone className="w-12 h-12" />
                <div className="absolute -bottom-2 -right-2 w-9 h-9 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow">
                  <CreditCard className="w-5 h-5" />
                </div>
              </div>

              <div>
                <h2 className="text-3xl font-black text-white mb-2">Kartenzahlung</h2>
                <p className="text-slate-300 text-base">
                  Bitte halten Sie Ihre <strong>Girocard, Kreditkarte oder Smartphone</strong> an das Kartenterminal.
                </p>
              </div>

              <div className="bg-slate-950 border border-slate-800 p-6 rounded-2xl">
                <span className="text-xs text-slate-400 uppercase tracking-widest font-bold block mb-1">
                  Zu zahlender Betrag
                </span>
                <span className="text-5xl font-mono font-black text-emerald-400">
                  {formatCents(totalGrossCents)}
                </span>
              </div>

              {!cardConfigured ? (
                <div className="p-4 rounded-2xl bg-amber-950/60 border border-amber-700 text-amber-200 text-sm font-bold flex items-center gap-3 text-left">
                  <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0" />
                  <span>
                    An diesem Terminal ist aktuell kein Kartenleser eingerichtet. Bitte wenden Sie sich an das Personal.
                  </span>
                </div>
              ) : terminalWaiting ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-center gap-3 text-blue-300 font-bold text-base bg-blue-950/50 border border-blue-800 rounded-2xl py-4 px-4">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Warte auf Zahlung am Terminal … ({countdown}s)</span>
                  </div>
                  <div className="w-full bg-slate-800 h-2.5 rounded-full overflow-hidden">
                    <div
                      className="bg-blue-500 h-full transition-all duration-1000 ease-linear"
                      style={{ width: `${Math.max(0, Math.min(100, (countdown / 120) * 100))}%` }}
                    />
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void startTerminalPayment()}
                  disabled={isProcessing}
                  className="w-full min-h-[64px] bg-blue-600 hover:bg-blue-500 text-white font-black text-lg rounded-2xl shadow-lg flex items-center justify-center gap-2.5"
                >
                  <RotateCcw className="w-5 h-5" />
                  <span>Kartenzahlung erneut starten</span>
                </button>
              )}

              {/* NUR im expliziten Schulungsmodus erlaubt – NIEMALS im Echtbetrieb! */}
              {config?.trainingMode === true && (
                <button
                  type="button"
                  onClick={() => void executeKioskPayment(activeCardMethod || 'CARD_TERMINAL')}
                  disabled={isProcessing}
                  className="w-full min-h-[58px] bg-amber-600 hover:bg-amber-500 text-white font-black rounded-2xl text-base flex items-center justify-center gap-2 shadow"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  <span>Schulungs-Testzahlung (Übungsmodus)</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void cancelTerminalPayment()}
                disabled={isProcessing}
                className="w-full min-h-[60px] bg-slate-800 hover:bg-slate-700 text-slate-200 font-black rounded-2xl text-base"
              >
                Abbrechen &amp; zurück zur Auswahl
              </button>
            </div>
          </div>
        )}

        {/* ARTIKELAUSWAHL: Adaptiv für Hochformat (Stele) & Querformat (Theke) */}
        {step === 'SELECT' && (
          <div className={`flex-1 flex min-h-0 overflow-hidden ${isPortrait ? 'flex-col' : 'flex-row'}`}>
            {/* Kategorien: Oben scrollbar im Hochformat | Links als Rail im Querformat */}
            <aside
              className={
                isPortrait
                  ? 'flex-none bg-slate-900 border-b border-slate-800 p-3 flex items-center gap-2 overflow-x-auto no-scrollbar'
                  : 'w-64 xl:w-72 flex-none bg-slate-900 border-r border-slate-800 p-4 flex flex-col gap-2.5 overflow-y-auto'
              }
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('ALL');
                  touchActivity();
                }}
                className={`min-h-[58px] px-5 rounded-2xl font-black text-base flex items-center justify-between gap-2 whitespace-nowrap transition shrink-0 touch-manipulation ${
                  selectedCategory === 'ALL'
                    ? 'bg-blue-600 text-white shadow-lg'
                    : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800'
                }`}
              >
                <span>Alle Artikel</span>
                {!isPortrait && <ChevronRight className="w-5 h-5 opacity-60" />}
              </button>

              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat.id);
                    touchActivity();
                  }}
                  className={`min-h-[58px] px-5 rounded-2xl font-black text-base flex items-center justify-between gap-2 whitespace-nowrap transition shrink-0 touch-manipulation ${
                    selectedCategory === cat.id
                      ? 'bg-blue-600 text-white shadow-lg'
                      : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800'
                  }`}
                >
                  <span>{cat.name}</span>
                  {!isPortrait && <ChevronRight className="w-5 h-5 opacity-60" />}
                </button>
              ))}
            </aside>

            {/* Produkt-Raster */}
            <div className="flex-1 p-5 sm:p-6 overflow-y-auto min-h-0">
              <div className="relative max-w-md mb-5">
                <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={kioskSearch}
                  onChange={(e) => {
                    setKioskSearch(e.target.value);
                    touchActivity();
                  }}
                  placeholder="Artikel suchen …"
                  aria-label="Artikel suchen"
                  className="w-full min-h-[56px] bg-slate-900 border border-slate-700 rounded-2xl pl-12 pr-12 text-lg text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500 font-bold"
                />
                {kioskSearch && (
                  <button
                    type="button"
                    onClick={() => setKioskSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-slate-400 hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                )}
              </div>

              <div
                className={`grid gap-4 ${
                  isPortrait ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'
                }`}
              >
                {visibleProducts.map((product) => {
                  const { effectivePriceCents, isHappyHourActive } = getEffectiveProductPrice(product);
                  const inCart = productCounts[product.id] || 0;
                  const depCents = product.depositCents || 0;

                  return (
                    <div
                      key={product.id}
                      onClick={() => !product.isSoldOut && handleProductTap(product)}
                      className={`bg-slate-900 border-2 rounded-3xl p-5 flex flex-col justify-between text-left transition relative cursor-pointer min-h-[168px] touch-manipulation ${
                        product.isSoldOut
                          ? 'opacity-40 border-rose-900/50 cursor-not-allowed'
                          : inCart > 0
                          ? 'border-emerald-500 ring-2 ring-emerald-500/30 shadow-lg'
                          : 'border-slate-800 hover:border-blue-500 active:scale-[0.98]'
                      }`}
                      style={{
                        borderTopWidth: '6px',
                        borderTopColor: product.isSoldOut ? '#991b1b' : product.buttonColor || '#3b82f6',
                      }}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <h3 className="font-black text-white text-lg sm:text-xl leading-snug break-words">
                            {product.name}
                          </h3>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              touchActivity();
                              setAllergenProduct(product);
                            }}
                            className="w-11 h-11 -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
                            aria-label={`Allergene für ${product.name}`}
                          >
                            <Info className="w-5 h-5" />
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5 mb-2">
                          {isHappyHourActive && (
                            <span className="bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-lg text-xs font-black flex items-center gap-1">
                              <Sparkles className="w-3.5 h-3.5" /> AKTION
                            </span>
                          )}
                          {product.hasAgeRestriction && product.minAge && (
                            <span className="bg-red-500/20 text-red-300 border border-red-500/40 px-2 py-0.5 rounded-lg text-xs font-black flex items-center gap-1">
                              <ShieldAlert className="w-3.5 h-3.5" /> Ab {product.minAge} J.
                            </span>
                          )}
                          {depCents > 0 && (
                            <span className="text-xs text-amber-300 bg-slate-800 px-2 py-0.5 rounded-lg font-bold">
                              +{formatCents(depCents)} Pfand
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
                        <span className="text-2xl font-mono font-black text-emerald-400">
                          {formatCents(effectivePriceCents)}
                        </span>
                        <div className="flex items-center gap-2">
                          {inCart > 0 && (
                            <span className="bg-emerald-600 text-white font-mono font-black text-sm px-3 py-1 rounded-full">
                              {inCart}×
                            </span>
                          )}
                          <div className="w-14 h-14 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md">
                            <Plus className="w-7 h-7" />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* QUERFORMAT: Feste rechte Warenkorb-Spalte */}
            {!isPortrait && (
              <aside className="w-96 xl:w-[420px] flex-none bg-slate-900 border-l border-slate-800 p-6 flex flex-col justify-between shadow-2xl">
                <div className="flex-1 flex flex-col min-h-0">
                  <div className="flex items-center justify-between pb-4 border-b border-slate-800 shrink-0">
                    <h2 className="text-xl font-black text-white flex items-center gap-2">
                      <ShoppingCart className="w-6 h-6 text-blue-400" />
                      <span>Ihre Bestellung ({totalItems})</span>
                    </h2>
                    {cart.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCart([])}
                        className="px-3 min-h-[44px] rounded-xl text-xs text-rose-400 hover:bg-rose-950/60 font-bold"
                      >
                        Leeren
                      </button>
                    )}
                  </div>

                  <div className="flex-1 py-4 space-y-3 overflow-y-auto min-h-0">
                    {cart.length === 0 ? (
                      <div className="text-center py-16 text-slate-500">
                        <ShoppingCart className="w-14 h-14 mx-auto mb-3 opacity-30" />
                        <p className="font-bold text-base">Warenkorb ist leer</p>
                        <p className="text-sm text-slate-500 mt-1">Wählen Sie Artikel links aus</p>
                      </div>
                    ) : (
                      cart.map((item) => (
                        <div
                          key={item.id}
                          className="bg-slate-950 border border-slate-800 p-4 rounded-2xl flex items-center justify-between gap-3"
                        >
                          <div className="flex-1 min-w-0">
                            <h4 className="font-black text-white text-base leading-tight truncate">
                              {item.product.name}
                              {item.variantName && <span className="text-blue-400 text-sm ml-1">({item.variantName})</span>}
                            </h4>
                            {item.selectedOptions.length > 0 && (
                              <div className="text-xs text-amber-300 truncate">+ {item.selectedOptions.join(', ')}</div>
                            )}
                            <div className="font-mono text-sm font-bold text-emerald-400 mt-0.5">
                              {formatCents((item.unitPriceCents + item.depositCents) * item.quantity)}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.id, -1)}
                              className="w-14 h-14 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center touch-manipulation"
                              aria-label="Weniger"
                            >
                              <Minus className="w-5 h-5" />
                            </button>
                            <span className="font-mono font-black text-lg w-7 text-center text-white">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.id, 1)}
                              className="w-14 h-14 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center touch-manipulation"
                              aria-label="Mehr"
                            >
                              <Plus className="w-5 h-5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-800 space-y-4 shrink-0">
                  <div className="flex justify-between items-baseline text-slate-300">
                    <div>
                      <span className="text-sm font-bold block">Gesamtsumme</span>
                      {totalDepositCents > 0 && (
                        <span className="text-xs text-amber-400">inkl. {formatCents(totalDepositCents)} Pfand</span>
                      )}
                    </div>
                    <span className="text-3xl font-mono font-black text-emerald-400">
                      {formatCents(totalGrossCents)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      touchActivity();
                      setStep('PAYMENT');
                      void startTerminalPayment();
                    }}
                    disabled={cart.length === 0}
                    className="w-full min-h-[68px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-30 active:scale-[0.98] text-white font-black text-xl rounded-2xl shadow-xl flex items-center justify-center gap-3 transition"
                  >
                    <CreditCard className="w-7 h-7" />
                    <span>Jetzt Bezahlen ({totalItems})</span>
                  </button>
                </div>
              </aside>
            )}

            {/* HOCHFORMAT (Stele 1080×1920): Rollstuhlgerechte untere Warenkorb- & Bezahlzone */}
            {isPortrait && (
              <div className="flex-none bg-slate-900 border-t-2 border-slate-700 p-4 sm:p-5 shadow-2xl space-y-3 safe-bottom">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setShowPortraitCartSheet((v) => !v)}
                    className="min-h-[64px] px-5 rounded-2xl bg-slate-800 border border-slate-700 text-white font-black text-base flex items-center gap-3 touch-manipulation"
                  >
                    <ShoppingCart className="w-6 h-6 text-blue-400" />
                    <span>Warenkorb ({totalItems})</span>
                  </button>

                  <div className="text-right">
                    <div className="text-xs uppercase font-bold text-slate-400">Gesamt</div>
                    <div className="text-3xl font-mono font-black text-emerald-400">
                      {formatCents(totalGrossCents)}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      touchActivity();
                      setStep('PAYMENT');
                      void startTerminalPayment();
                    }}
                    disabled={cart.length === 0}
                    className="min-h-[64px] px-7 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-30 text-white font-black text-xl flex items-center gap-2.5 shadow-xl touch-manipulation"
                  >
                    <CreditCard className="w-6 h-6" />
                    <span>Bezahlen</span>
                  </button>
                </div>

                {showPortraitCartSheet && cart.length > 0 && (
                  <div className="max-h-[34dvh] overflow-y-auto space-y-2.5 pt-2 border-t border-slate-800">
                    {cart.map((item) => (
                      <div
                        key={item.id}
                        className="bg-slate-950 border border-slate-800 p-3.5 rounded-2xl flex items-center justify-between gap-3"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="font-black text-white text-base truncate">
                            {item.product.name}
                            {item.variantName ? ` (${item.variantName})` : ''}
                          </div>
                          <div className="font-mono text-sm text-emerald-400">
                            {formatCents((item.unitPriceCents + item.depositCents) * item.quantity)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, -1)}
                            className="w-14 h-14 rounded-2xl bg-slate-800 text-white flex items-center justify-center"
                          >
                            <Minus className="w-5 h-5" />
                          </button>
                          <span className="font-mono font-black text-lg w-7 text-center">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, 1)}
                            className="w-14 h-14 rounded-2xl bg-blue-600 text-white flex items-center justify-center"
                          >
                            <Plus className="w-5 h-5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 15-Sekunden Inaktivitäts-Warn-Overlay ("Noch da?") */}
      {idleWarningRemaining !== null && step === 'SELECT' && (
        <div
          onClick={touchActivity}
          className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-md flex items-center justify-center p-6 animate-in fade-in"
        >
          <div className="bg-slate-900 border-2 border-amber-500 rounded-3xl p-8 max-w-md w-full text-center space-y-5 shadow-2xl">
            <Clock className="w-16 h-16 text-amber-400 mx-auto animate-pulse" />
            <h2 className="text-3xl font-black text-white">Sind Sie noch da?</h2>
            <p className="text-slate-300 text-base">
              Die Bestellung wird in <strong className="font-mono text-amber-400 text-xl">{idleWarningRemaining}s</strong> automatisch zurückgesetzt.
            </p>
            <button
              type="button"
              onClick={touchActivity}
              className="w-full min-h-[64px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xl shadow-xl"
            >
              Ja, weiter bestellen
            </button>
          </div>
        </div>
      )}

      <ProductOptionsModal
        isOpen={Boolean(productWithOptions)}
        product={productWithOptions}
        zIndexClass="z-[70]"
        allowNote={false}
        onClose={() => setProductWithOptions(null)}
        onConfirm={handleOptionsConfirm}
      />

      <AllergenInfoModal
        isOpen={Boolean(allergenProduct)}
        product={allergenProduct}
        onClose={() => setAllergenProduct(null)}
      />

      <PinModal
        isOpen={showAdminExitPin}
        title="Kiosk verlassen (Admin-PIN)"
        stationType="ADMIN"
        onClose={() => setShowAdminExitPin(false)}
        onSuccess={() => {
          setShowAdminExitPin(false);
          router.push('/admin/dashboard');
        }}
      />
    </div>
  );
}
