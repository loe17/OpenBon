'use client';

import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useSocket } from '@/components/providers/socket-provider';
import { formatCents, generateIdempotencyKey } from '@/lib/utils';
import { triggerHapticFeedback } from '@/lib/socket-client';
import { buildReceiptUrl } from '@/lib/digital-receipt-url';
import {
  Plus,
  Minus,
  Trash2,
  Banknote,
  Receipt,
  Printer,
  Ban,
  QrCode,
  Package,
  Store,
  X,
  History,
  WifiOff,
  Search,
  ShoppingBag,
  Sparkles,
  Zap,
  DoorOpen,
} from 'lucide-react';
import { getEffectiveProductPrice } from '@/lib/pricing';
import { sendWithOutboxFallback } from '@/lib/offline/outbox';
import { useToast } from '@/components/ui/toast';
import { isProductActiveNow } from '@/lib/time-window';
import { WaiterOrderHistoryModal } from '@/components/waiter/waiter-order-history-modal';
import { ProductOptionsModal, type ProductOptionsSelection } from '@/components/shared/product-options-modal';
import { AllergenInfoModal } from '@/components/shared/allergen-info-modal';
import { EbonQrModal } from '@/components/shared/ebon-qr-modal';
import { PosSearchModal } from '@/components/pos/pos-search-modal';
import { PosCheckoutModal, type PosCartItem, type PosOutputMode } from '@/components/pos/pos-checkout-modal';
import StationGate from '@/components/auth/station-gate';
import type { ProductDTO, ProductCategoryDTO, EventConfigDTO } from '@/types/domain';

function PosCounterContent() {
  const { success, error, warning } = useToast();
  const { socket } = useSocket();

  const [config, setConfig] = useState<EventConfigDTO | null>(null);
  const [categories, setCategories] = useState<ProductCategoryDTO[]>([]);
  const [selectedCatId, setSelectedCatId] = useState<string>('');
  const [cart, setCart] = useState<PosCartItem[]>([]);
  const [givenCents, setGivenCents] = useState<number>(0);
  const [tipCents, setTipCents] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState(false);

  // Modals & Drawers
  const [showMobileCart, setShowMobileCart] = useState(false);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showStationModal, setShowStationModal] = useState(false);
  const [showEBonModal, setShowEBonModal] = useState(false);
  const [productWithOptions, setProductWithOptions] = useState<ProductDTO | null>(null);
  const [selectedProductInfo, setSelectedProductInfo] = useState<ProductDTO | null>(null);
  const [completedPayment, setCompletedPayment] = useState<any | null>(null);
  const [posReceiptPrinted, setPosReceiptPrinted] = useState(false);
  const [lowStockWarning, setLowStockWarning] = useState<string | null>(null);

  // Station Settings
  const [stationName, setStationName] = useState<string>('Bonkasse 1');
  const [editStationName, setEditStationName] = useState('Bonkasse 1');
  const [editDrawerConnected, setEditDrawerConnected] = useState(true);
  const [hasDrawerAvailable, setHasDrawerAvailable] = useState(false);
  const [allPrinters, setAllPrinters] = useState<any[]>([]);
  const [posPrinterId, setPosPrinterId] = useState<string>('');
  const [editPosPrinterId, setEditPosPrinterId] = useState<string>('');
  const [printReceipt, setPrintReceipt] = useState(false);
  const [posOutputMode, setPosOutputMode] = useState<PosOutputMode>('COUNTER_DIRECT');
  const [selectedCartItemIds, setSelectedCartItemIds] = useState<string[]>([]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('openbon:pos_low_stock', { detail: lowStockWarning }));
  }, [lowStockWarning]);

  useEffect(() => {
    const handleOpenStationModal = () => {
      setEditStationName(stationName);
      setEditDrawerConnected(localStorage.getItem('pos_drawer_connected') !== '0');
      setEditPosPrinterId(posPrinterId);
      setShowStationModal(true);
    };
    window.addEventListener('openbon:open_station_modal', handleOpenStationModal);
    return () => window.removeEventListener('openbon:open_station_modal', handleOpenStationModal);
  }, [stationName, posPrinterId]);

  useEffect(() => {
    const savedName = localStorage.getItem('openbon_pos_name') || 'Bonkasse 1';
    const savedPrinter = localStorage.getItem('openbon_pos_printer_id') || '';
    setStationName(savedName);
    setEditStationName(savedName);
    setPosPrinterId(savedPrinter);
    setEditPosPrinterId(savedPrinter);
    setEditDrawerConnected(localStorage.getItem('pos_drawer_connected') !== '0');
  }, []);

  useEffect(() => {
    const loadConfig = () => {
      fetch('/api/config/public')
        .then((r) => (r.ok ? r.json() : null))
        .then((cfg) => {
          if (cfg && !cfg.error) setConfig(cfg);
        })
        .catch(() => {});
    };

    loadConfig();
    window.addEventListener('focus', loadConfig);
    const configInterval = setInterval(loadConfig, 45000);

    fetch('/api/printers')
      .then((r) => (r.ok ? r.json() : []))
      .then((prns) => {
        if (Array.isArray(prns)) {
          const activePrns = prns.filter((p: any) => p.isActive);
          setAllPrinters(activePrns);
          const savedPrinterId = localStorage.getItem('openbon_pos_printer_id');
          const assignedPrn = savedPrinterId ? activePrns.find((p: any) => p.id === savedPrinterId) : null;
          const anyHasDrawer = activePrns.some((p: any) => p.hasCashDrawer);
          const drawerConnected = localStorage.getItem('pos_drawer_connected') !== '0';
          setHasDrawerAvailable((Boolean(assignedPrn) || anyHasDrawer) && drawerConnected);
        }
      })
      .catch(() => {});

    const loadCategories = () => {
      fetch('/api/categories')
        .then((r) => (r.ok ? r.json() : []))
        .then((d) => {
          if (Array.isArray(d) && d.length > 0) {
            setCategories(d);
            setSelectedCatId((prev) => (prev && d.some((c: any) => c.id === prev) ? prev : d[0].id));
          }
        })
        .catch(() => {});
    };
    loadCategories();

    if (socket) {
      const handleConfigUpdate = (updated: any) => {
        if (updated && typeof updated === 'object') {
          setConfig((prev: any) => ({ ...(prev || {}), ...updated }));
        }
      };
      socket.on('inventory:updated', loadCategories);
      socket.on('product:updated', loadCategories);
      socket.on('config:updated', handleConfigUpdate);
      return () => {
        window.removeEventListener('focus', loadConfig);
        clearInterval(configInterval);
        socket.off('inventory:updated', loadCategories);
        socket.off('product:updated', loadCategories);
        socket.off('config:updated', handleConfigUpdate);
      };
    }

    return () => {
      window.removeEventListener('focus', loadConfig);
      clearInterval(configInterval);
    };
  }, [socket]);

  const totalGrossCents = useMemo(
    () => cart.reduce((sum, item) => sum + (item.unitPriceCents + item.depositCents) * item.quantity, 0),
    [cart]
  );
  const totalDepositCents = useMemo(
    () => cart.reduce((sum, item) => sum + item.depositCents * item.quantity, 0),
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
      warning(`Artikel "${product.name}" ist derzeit ausverkauft.`);
      return;
    }

    triggerHapticFeedback();
    const optionsKey = selectedOptions.slice().sort().join('|');
    const noteKey = customizationText.trim().toLowerCase();
    const lineId = `${product.id}_${variantName || 'def'}_${optionsKey}_${noteKey}`;

    const currentStock = product.stockItem?.currentQuantity ?? product.stockQuantity;
    if (product.trackStock && currentStock <= (product.minStockAlert || 10)) {
      setLowStockWarning(`Geringer Bestand: "${product.name}" (${currentStock} Stk.)`);
    }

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
        },
      ];
    });
  };

  const handleProductClick = (product: ProductDTO) => {
    if (product.isSoldOut) {
      warning(`Artikel "${product.name}" ist ausverkauft.`);
      return;
    }
    const hasChoices =
      (product.options && product.options.length > 0) || (product.variants && product.variants.length > 0);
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

  const updateQty = (lineId: string, delta: number) => {
    triggerHapticFeedback();
    setCart((prev) =>
      prev.map((i) => (i.id === lineId ? { ...i, quantity: i.quantity + delta } : i)).filter((i) => i.quantity > 0)
    );
  };

  // Sauberer Long-Press für Allergen-Details (vermeidet versehentliche Adds beim Scrollen)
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

  const openDrawer = async (isAutomaticCheckout = false) => {
    triggerHapticFeedback();
    if (localStorage.getItem('pos_drawer_connected') === '0') {
      if (!isAutomaticCheckout) warning('Kassenlade ist für diese Station deaktiviert.');
      return;
    }
    try {
      const prnRes = await fetch('/api/printers');
      const prns = await prnRes.json();
      if (!Array.isArray(prns)) return;
      const assignedId = posPrinterId || localStorage.getItem('openbon_pos_printer_id');
      const drawerPrinter =
        (assignedId ? prns.find((p: any) => p.id === assignedId && p.isActive) : null) ||
        prns.find((p: any) => p.isActive && p.hasCashDrawer && !p.isVirtual) ||
        prns.find((p: any) => p.isActive && p.hasCashDrawer);

      if (!drawerPrinter) {
        if (!isAutomaticCheckout) error('Kein Drucker mit Kassenlade konfiguriert.');
        return;
      }

      const res = await fetch('/api/printers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'OPEN_DRAWER', printerId: drawerPrinter.id }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (!isAutomaticCheckout) error(`Kassenlade: ${data.error || 'Drucker nicht erreichbar'}`);
      } else if (!isAutomaticCheckout) {
        success('Kassenlade geöffnet!');
      }
    } catch {
      if (!isAutomaticCheckout) error('Verbindungsfehler beim Öffnen der Kassenlade.');
    }
  };

  const isPosInternetActive = Boolean(config?.enableDigitalReceipt || config?.enableDigitalReceiptQr);
  const isPosEBonAvailable = isPosInternetActive && config?.isInternetOnline !== false;
  const isPosReceiptPrintActive = Boolean(config?.enablePosReceiptPrint) || (!isPosEBonAvailable && isPosInternetActive);

  const handlePrintPaperReceipt = async () => {
    if (!completedPayment?.id) return;
    triggerHapticFeedback();
    setPosReceiptPrinted(true);
    try {
      const res = await fetch(`/api/payments/${completedPayment.id}/receipt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ printerId: posPrinterId || undefined }),
      });
      if (!res.ok) error('Fehler beim Drucken des Papierbons.');
      else success('Papierbon an Drucker gesendet.');
    } catch {
      error('Netzwerkfehler beim Drucken des Papierbons.');
    }
  };

  const handleCheckout = async (
    targetOrderType: PosOutputMode = posOutputMode,
    explicitMethod = 'CASH',
    overrideExactCash = false
  ) => {
    const itemsToCharge = overrideExactCash
      ? cart
      : cart.filter((item) => (selectedCartItemIds.length > 0 ? selectedCartItemIds.includes(item.id) : true));

    if (itemsToCharge.length === 0 || isProcessing) return;
    setIsProcessing(true);
    triggerHapticFeedback();

    try {
      const deviceId = localStorage.getItem('openbon_device_id') || localStorage.getItem('pos_device_id');
      const idempotencyKey = generateIdempotencyKey('pos');
      const chargedSubtotalCents = itemsToCharge.reduce(
        (s, i) => s + (i.unitPriceCents + i.depositCents) * i.quantity,
        0
      );
      const effectiveTipCents = overrideExactCash ? 0 : tipCents;
      const effectiveGivenCents = overrideExactCash
        ? chargedSubtotalCents
        : explicitMethod === 'CASH'
        ? givenCents > 0
          ? givenCents
          : chargedSubtotalCents + effectiveTipCents
        : undefined;

      const result = await sendWithOutboxFallback('ORDER', '/api/orders/checkout', {
        orderType: targetOrderType,
        source: 'POS_CASHIER',
        waiterName: stationName || 'Bonkasse',
        cashierStationName: stationName,
        targetPrinterId: posPrinterId || localStorage.getItem('openbon_pos_printer_id') || undefined,
        deviceId,
        idempotencyKey,
        items: itemsToCharge.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          variantName: item.variantName || undefined,
          selectedOptions: item.selectedOptions.length > 0 ? item.selectedOptions : undefined,
          customizationText: item.customizationText || undefined,
        })),
        paymentMethod: explicitMethod,
        tipAmountCents: effectiveTipCents,
        givenAmountCents: effectiveGivenCents,
        openDrawer: false,
        printReceipt,
      });

      if (!result.success) {
        error(result.error || 'Fehler beim Kassiervorgang.');
        return;
      }

      if (result.pending) {
        warning('Offline gespeichert – Vorgang wird automatisch nachgesendet, sobald Verbindung besteht.');
        const remaining = cart.filter((i) => !itemsToCharge.some((p) => p.id === i.id));
        setCart(remaining);
        setGivenCents(0);
        setTipCents(0);
        if (remaining.length === 0) {
          setShowCheckoutModal(false);
          setShowMobileCart(false);
        }
        return;
      }

      const payData = result.data;
      const changeCents = payData?.changeAmountCents ?? Math.round((payData?.changeAmount || 0) * 100);
      const shouldOfferReceiptChoice =
        !overrideExactCash && (isPosEBonAvailable || isPosReceiptPrintActive || changeCents > 0);

      if (shouldOfferReceiptChoice) {
        let receiptUrl = payData?.digitalReceiptUrl;
        if (!receiptUrl && (payData?.digitalReceiptCode || payData?.invoiceNumber)) {
          const code = payData.digitalReceiptCode || `EBON-${payData.invoiceNumber}`;
          const base = config?.baseUrl || window.location.origin;
          receiptUrl = buildReceiptUrl(base, code);
        }
        setCompletedPayment({ ...payData, digitalReceiptUrl: receiptUrl, changeCents });
        setPosReceiptPrinted(Boolean(printReceipt));
        setShowEBonModal(false);
      }

      if (targetOrderType === 'COUNTER_VOUCHER' || targetOrderType === 'COUNTER_DUAL') {
        success(
          `Gebucht! ${targetOrderType === 'COUNTER_DUAL' ? 'Gutschein + Gegenbon' : 'Wertmarke'} #${
            payData?.tokenNumber ?? ''
          } gedruckt.`
        );
      } else if (overrideExactCash) {
        success(`Bar Passend (${formatCents(chargedSubtotalCents)}) gebucht!`);
      } else {
        success('Zahlung erfolgreich verbucht!');
      }

      const remaining = cart.filter((i) => !itemsToCharge.some((p) => p.id === i.id));
      setCart(remaining);
      setGivenCents(0);
      setTipCents(0);

      if (remaining.length > 0) {
        setSelectedCartItemIds(remaining.map((i) => i.id));
      } else {
        setShowCheckoutModal(false);
        setShowMobileCart(false);
      }

      if (explicitMethod === 'CASH') {
        void openDrawer(true);
      }
    } catch (e) {
      error(`Kassiervorgang fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const currentCategory = categories.find((c) => c.id === selectedCatId);
  const displayedProducts = useMemo(() => {
    return (currentCategory?.products || []).filter((p) => !(p.hasTimeWindows && !isProductActiveNow(p)));
  }, [currentCategory]);

  const renderCartContent = (isDrawer = false) => (
    <div className="flex flex-col h-full min-h-0">
      {/* Cart Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800 shrink-0">
        <div>
          <span className="font-black text-sm text-white">Warenkorb ({totalItemCount})</span>
          {totalDepositCents > 0 && (
            <span className="block text-[11px] text-amber-400 font-semibold">
              inkl. {formatCents(totalDepositCents)} Pfand
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowHistoryModal(true)}
            className="min-h-[38px] px-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1 hover:bg-slate-700 touch-manipulation"
          >
            <History className="w-3.5 h-3.5 text-blue-400" />
            <span>Historie</span>
          </button>
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => setCart([])}
              className="min-h-[38px] px-2.5 rounded-xl border border-rose-800 text-rose-400 font-bold text-xs flex items-center gap-1 hover:bg-rose-950/50 touch-manipulation"
              aria-label="Warenkorb leeren"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Leeren</span>
            </button>
          )}
          {isDrawer && (
            <button
              type="button"
              onClick={() => setShowMobileCart(false)}
              className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-800 text-slate-300"
              aria-label="Warenkorb schließen"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Auf Mobilgeräten im Drawer: Ausgabe-Modus & Papierbon bequem zugänglich */}
      {isDrawer && (
        <div className="py-2.5 border-b border-slate-800 space-y-2 shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800">
            {(
              [
                { id: 'COUNTER_DIRECT', label: 'Direkt' },
                { id: 'COUNTER_VOUCHER', label: 'Wertmarken' },
                { id: 'COUNTER_DUAL', label: 'Dual-Bon' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPosOutputMode(m.id)}
                className={`min-h-[40px] rounded-lg text-xs font-extrabold transition ${
                  posOutputMode === m.id ? 'bg-emerald-600 text-white shadow' : 'text-slate-400'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPrintReceipt((p) => !p)}
              className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold flex items-center justify-between"
            >
              <span className="flex items-center gap-1.5">
                <Printer className="w-4 h-4 text-slate-400" />
                Papierbon
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-black ${
                  printReceipt ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300'
                }`}
              >
                {printReceipt ? 'AKTIV' : 'AUS'}
              </span>
            </button>
            {hasDrawerAvailable && (
              <button
                type="button"
                onClick={() => void openDrawer(false)}
                className="min-h-[42px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold flex items-center gap-1.5"
              >
                <DoorOpen className="w-4 h-4 text-amber-400" />
                <span>Lade</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Positionen */}
      <div className="flex-1 overflow-y-auto min-h-0 divide-y divide-slate-800 pr-0.5">
        {cart.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-8 text-xs text-slate-400">
            <Package className="w-8 h-8 text-slate-700 mb-2" />
            <span>Noch keine Artikel im Warenkorb.</span>
          </div>
        ) : (
          cart.map((item) => (
            <div key={item.id} className="py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-extrabold text-sm text-white truncate">{item.name}</div>
                {(item.variantName || item.selectedOptions.length > 0 || item.customizationText) && (
                  <div className="text-[11px] text-blue-300 truncate">
                    {[item.variantName, ...item.selectedOptions, item.customizationText].filter(Boolean).join(' · ')}
                  </div>
                )}
                <div className="font-mono font-bold text-xs text-amber-400">
                  {formatCents((item.unitPriceCents + item.depositCents) * item.quantity)}
                  {item.depositCents > 0 && (
                    <span className="text-[10px] text-slate-400 ml-1">
                      (inkl. {formatCents(item.depositCents * item.quantity)} Pfand)
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => updateQty(item.id, -1)}
                  className="w-11 h-11 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 flex items-center justify-center active:scale-95 touch-manipulation"
                  aria-label={`${item.name} verringern`}
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-6 text-center font-mono font-black text-sm text-white">{item.quantity}</span>
                <button
                  type="button"
                  onClick={() => updateQty(item.id, 1)}
                  className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center active:scale-95 touch-manipulation"
                  aria-label={`${item.name} erhöhen`}
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="h-[calc(100dvh-48px)] flex flex-col overflow-hidden bg-slate-950 text-white font-sans">
      {/* Main Area: Links Katalog | Rechts Warenkorb erst ab lg (1024px) */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Kategorien + Fixer Such-Button (scrollt niemals weg!) */}
          <div className="flex-none flex items-center gap-2 px-2.5 sm:px-3 pt-2.5 pb-1.5">
            <div className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    triggerHapticFeedback();
                    setSelectedCatId(cat.id);
                  }}
                  className={`pos-touch-btn min-h-[44px] px-3.5 sm:px-4 rounded-xl text-xs sm:text-sm font-extrabold whitespace-nowrap border shrink-0 transition ${
                    selectedCatId === cat.id
                      ? 'bg-emerald-600 text-white border-emerald-500 shadow'
                      : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHapticFeedback();
                setShowSearchModal(true);
              }}
              className="min-h-[44px] px-3 sm:px-3.5 rounded-xl bg-slate-900 border border-slate-700 hover:border-emerald-500 text-slate-300 flex items-center gap-2 shrink-0 touch-manipulation"
              title="Artikel suchen"
              aria-label="Artikel suchen"
            >
              <Search className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="hidden sm:inline text-xs font-bold">Suchen</span>
            </button>
          </div>

          {/* Responsives Artikel-Raster: 2 Spalten (5"), 3 Spalten (7"-8"), 4 Spalten (10"-13") */}
          <div className="flex-1 p-2.5 sm:p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 auto-rows-[minmax(96px,auto)] gap-2 content-start overflow-y-auto min-h-0">
            {displayedProducts.map((prod) => {
              const isOut = prod.isSoldOut;
              const { effectivePriceCents, isHappyHourActive } = getEffectiveProductPrice(prod);
              const depCents =
                typeof prod.depositCents === 'number' ? prod.depositCents : Math.round((prod.deposit || 0) * 100);
              const inCartCount = productCartCounts[prod.id] || 0;

              return (
                <button
                  key={prod.id}
                  type="button"
                  disabled={isOut}
                  onMouseDown={() => startLongPress(prod)}
                  onMouseUp={cancelLongPress}
                  onMouseLeave={cancelLongPress}
                  onTouchStart={() => startLongPress(prod)}
                  onTouchMove={cancelLongPress}
                  onTouchEnd={cancelLongPress}
                  onClick={() => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      return;
                    }
                    handleProductClick(prod);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setSelectedProductInfo(prod);
                  }}
                  className={`pos-touch-btn pos-product-item-btn text-left rounded-2xl bg-slate-900 border p-2.5 sm:p-3 flex flex-col justify-between gap-2 select-none ${
                    isOut
                      ? 'opacity-40 border-rose-900/50 cursor-not-allowed line-through'
                      : inCartCount > 0
                      ? 'border-2 border-emerald-500 ring-1 ring-emerald-500/40'
                      : 'border-slate-700 hover:border-emerald-500'
                  }`}
                  style={{
                    borderLeftColor: isOut ? '#991b1b' : prod.buttonColor || (inCartCount > 0 ? '#10b981' : '#334155'),
                    borderLeftWidth: '5px',
                  }}
                >
                  <div className="flex items-start justify-between gap-1 w-full">
                    <span className="font-extrabold text-sm sm:text-[15px] leading-snug text-slate-100 line-clamp-2 break-words">
                      {prod.name}
                    </span>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {prod.hasAgeRestriction && prod.minAge && (
                        <span className="text-[10px] font-black text-red-300 bg-red-950 border border-red-800 rounded px-1">
                          {prod.minAge}+
                        </span>
                      )}
                      {isHappyHourActive && (
                        <span className="text-[10px] font-black text-amber-300 bg-amber-950 border border-amber-700 rounded px-1 flex items-center">
                          <Sparkles className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-end justify-between gap-1 w-full">
                    <div className="min-w-0">
                      <span className="font-mono font-extrabold text-base sm:text-lg text-emerald-400 block leading-none">
                        {formatCents(effectivePriceCents)}
                      </span>
                      {depCents > 0 && (
                        <span className="text-[10px] font-bold text-amber-400 block mt-0.5">
                          +{formatCents(depCents)} Pfand
                        </span>
                      )}
                    </div>
                    {inCartCount > 0 && (
                      <span className="text-xs font-black bg-emerald-600 text-white rounded-full px-2 py-0.5 shrink-0">
                        {inCartCount}×
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop/10"-13" Split-Warenkorb */}
        <aside className="hidden lg:flex w-[290px] xl:w-[340px] flex-none bg-slate-900 border-l border-slate-800 flex-col p-3 overflow-hidden shadow-xl">
          {renderCartContent(false)}
        </aside>
      </div>

      {/* Überlauffreie Fußleiste für 5" bis 13" */}
      <div className="flex-none bg-slate-900 border-t border-slate-700 px-2 sm:px-3 py-2 select-none shadow-2xl safe-bottom">
        {/* Mobil / <lg (5"–10" Hochformat): Warenkorb-Button + 1-Tap Bar Passend + Kassieren */}
        <div className="flex lg:hidden items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              triggerHapticFeedback();
              setShowMobileCart(true);
            }}
            className="min-h-[50px] px-2.5 sm:px-3 rounded-2xl bg-slate-800 border border-slate-700 text-white font-extrabold text-xs flex items-center gap-1.5 shrink-0 touch-manipulation"
            aria-label={`Warenkorb (${totalItemCount})`}
          >
            <ShoppingBag className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="hidden sm:inline">Korb</span>
            <span className="bg-emerald-600 text-white font-mono text-xs px-1.5 py-0.5 rounded-full">
              {totalItemCount}
            </span>
          </button>

          <button
            type="button"
            disabled={cart.length === 0 || isProcessing}
            onClick={() => void handleCheckout(posOutputMode, 'CASH', true)}
            className="min-h-[50px] px-2.5 sm:px-3 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-black text-xs flex items-center justify-center gap-1 shrink-0 touch-manipulation"
            title="1-Tap Bar Passend sofort abschließen"
          >
            <Zap className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Bar Passend</span>
            <span className="sm:hidden">Passend</span>
          </button>

          <button
            id="pos-checkout-btn"
            data-testid="pos-checkout-btn"
            type="button"
            disabled={cart.length === 0 || isProcessing}
            onClick={() => {
              triggerHapticFeedback();
              setSelectedCartItemIds(cart.map((i) => i.id));
              setGivenCents(0);
              setTipCents(0);
              setShowCheckoutModal(true);
            }}
            className="flex-1 min-w-0 min-h-[50px] px-2.5 sm:px-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-black text-xs sm:text-base flex items-center justify-between gap-1.5 shadow-lg transition touch-manipulation"
          >
            <span className="flex items-center gap-1 min-w-0 truncate">
              <Banknote className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              <span className="truncate">Kassieren</span>
            </span>
            <span className="font-mono bg-black/20 px-1.5 sm:px-2 py-0.5 rounded-lg text-xs sm:text-sm shrink-0">
              {formatCents(totalGrossCents)}
            </span>
          </button>
        </div>

        {/* Desktop / Tablet ab lg (1024px–1366px): Kompakt, niemals abschneidend */}
        <div className="hidden lg:flex items-center gap-2 min-w-0">
          <div className="flex p-1 rounded-xl border border-slate-800 bg-slate-950 gap-0.5 shrink-0">
            {(
              [
                { id: 'COUNTER_DIRECT', label: 'Direkt' },
                { id: 'COUNTER_VOUCHER', label: 'Wertmarken' },
                { id: 'COUNTER_DUAL', label: 'Dual-Bon' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPosOutputMode(m.id)}
                className={`min-h-[44px] px-2.5 xl:px-3 rounded-lg text-xs font-extrabold transition whitespace-nowrap ${
                  posOutputMode === m.id
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHapticFeedback();
              setPrintReceipt((prev) => !prev);
            }}
            className="min-h-[48px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5 hover:bg-slate-700 shrink-0"
          >
            <Printer className="w-4 h-4 text-slate-400" />
            <span className="hidden xl:inline">Papierbon</span>
            <span
              className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded ${
                printReceipt ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300'
              }`}
            >
              {printReceipt ? 'AN' : 'AUS'}
            </span>
          </button>

          {hasDrawerAvailable && (
            <button
              type="button"
              onClick={() => void openDrawer(false)}
              className="min-h-[48px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5 hover:bg-slate-700 shrink-0"
              title="Kassenlade öffnen"
            >
              <DoorOpen className="w-4 h-4 text-amber-400" />
              <span className="hidden xl:inline">Lade</span>
            </button>
          )}

          <div className="flex-1 min-w-[4px]" />

          <div className="flex flex-col items-end leading-none mr-1 shrink-0">
            <span className="text-[11px] text-slate-400 font-bold">Gesamt</span>
            <span className="font-mono font-extrabold text-2xl xl:text-3xl text-emerald-400 leading-tight">
              {formatCents(totalGrossCents)}
            </span>
          </div>

          <button
            type="button"
            disabled={cart.length === 0 || isProcessing}
            onClick={() => void handleCheckout(posOutputMode, 'CASH', true)}
            className="pos-touch-btn min-h-[52px] px-3.5 xl:px-4 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-black text-sm flex items-center gap-1.5 shadow shrink-0"
            title="1-Tap Bar Passend sofort verbuchen"
          >
            <Zap className="w-4 h-4" />
            <span>Bar Passend</span>
          </button>

          <button
            data-testid="pos-checkout-btn-desktop"
            type="button"
            disabled={cart.length === 0 || isProcessing}
            onClick={() => {
              triggerHapticFeedback();
              setSelectedCartItemIds(cart.map((i) => i.id));
              setGivenCents(0);
              setTipCents(0);
              setShowCheckoutModal(true);
            }}
            className={`pos-touch-btn min-h-[52px] px-5 xl:px-7 rounded-2xl font-black text-base flex items-center justify-center gap-2 shadow-xl transition shrink-0 ${
              cart.length > 0 && !isProcessing
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
            }`}
          >
            <Banknote className="w-5 h-5" />
            <span>Kassieren</span>
          </button>
        </div>
      </div>

      {/* Mobiler Warenkorb-Drawer (<lg) */}
      {showMobileCart && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end bg-black/75 backdrop-blur-sm animate-in fade-in">
          <div className="flex-1" onClick={() => setShowMobileCart(false)} />
          <div className="w-full max-w-sm bg-slate-900 border-l border-slate-700 h-full p-4 flex flex-col shadow-2xl safe-top safe-bottom">
            {renderCartContent(true)}
            <div className="pt-3 border-t border-slate-800 mt-2 flex gap-2 shrink-0">
              <button
                type="button"
                disabled={cart.length === 0 || isProcessing}
                onClick={() => {
                  setSelectedCartItemIds(cart.map((i) => i.id));
                  setGivenCents(0);
                  setTipCents(0);
                  setShowMobileCart(false);
                  setShowCheckoutModal(true);
                }}
                className="flex-1 min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-black text-sm flex items-center justify-between px-4"
              >
                <span>Kassieren</span>
                <span className="font-mono">{formatCents(totalGrossCents)}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Checkout Modal */}
      <PosCheckoutModal
        isOpen={showCheckoutModal}
        stationName={stationName}
        config={config}
        cart={cart}
        selectedCartItemIds={selectedCartItemIds}
        setSelectedCartItemIds={setSelectedCartItemIds}
        givenCents={givenCents}
        setGivenCents={setGivenCents}
        tipCents={tipCents}
        setTipCents={setTipCents}
        outputMode={posOutputMode}
        isProcessing={isProcessing}
        onCheckout={(mode, method) => void handleCheckout(mode, method, false)}
        onClose={() => {
          setShowCheckoutModal(false);
          setTipCents(0);
        }}
      />

      {/* Beleg-Auswahl nach Abschluss */}
      {completedPayment && !showEBonModal && (
        <div className="fixed inset-0 z-[55] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-700 p-5 sm:p-6 rounded-3xl max-w-md w-full max-h-[92dvh] overflow-y-auto shadow-2xl text-center space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="text-lg font-black text-white flex items-center gap-2">
                <Receipt className="w-5 h-5 text-emerald-400" />
                <span>Zahlung verbucht</span>
              </h3>
              <button
                type="button"
                onClick={() => setCompletedPayment(null)}
                className="w-10 h-10 flex items-center justify-center text-slate-400 hover:text-white rounded-xl bg-slate-800"
                aria-label="Schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {completedPayment.invoiceNumber && (
              <div className="font-mono text-xs text-slate-400">Beleg-Nr. {completedPayment.invoiceNumber}</div>
            )}

            {(completedPayment.changeCents ?? 0) > 0 && (
              <div className="p-4 bg-amber-950/40 border-2 border-amber-500/60 rounded-2xl">
                <div className="text-xs font-bold text-amber-300 uppercase tracking-widest">Rückgeld herausgeben</div>
                <div className="text-4xl font-black text-amber-400 font-mono mt-1">
                  {formatCents(completedPayment.changeCents)}
                </div>
              </div>
            )}

            {isPosInternetActive && config?.isInternetOnline === false && (
              <div className="flex items-center justify-center gap-2 text-xs text-amber-300 bg-amber-950/50 border border-amber-800 py-2 px-3 rounded-xl">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>eBon offline (kein Internet am Kassenserver)</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5 w-full justify-center pt-1">
              {isPosReceiptPrintActive && (
                <button
                  type="button"
                  disabled={!completedPayment.id}
                  onClick={() => void handlePrintPaperReceipt()}
                  className="pos-touch-btn flex-1 min-w-[110px] min-h-[72px] rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-black flex flex-col items-center justify-center gap-1"
                >
                  <Printer className="w-5 h-5" />
                  <span className="text-xs">{posReceiptPrinted ? 'Erneut drucken' : 'Papierbon'}</span>
                </button>
              )}
              {isPosEBonAvailable && completedPayment.digitalReceiptUrl && (
                <button
                  type="button"
                  onClick={() => setShowEBonModal(true)}
                  className="pos-touch-btn flex-1 min-w-[110px] min-h-[72px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black flex flex-col items-center justify-center gap-1"
                >
                  <QrCode className="w-5 h-5" />
                  <span className="text-xs">Digitaler eBon</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setCompletedPayment(null)}
                className="pos-touch-btn flex-1 min-w-[110px] min-h-[72px] rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-black flex flex-col items-center justify-center gap-1"
              >
                <Ban className="w-5 h-5" />
                <span className="text-xs">Weiter</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shared eBon QR Modal */}
      <EbonQrModal
        isOpen={Boolean(completedPayment && showEBonModal)}
        receiptUrl={completedPayment?.digitalReceiptUrl || null}
        invoiceNumber={completedPayment?.invoiceNumber}
        onClose={() => {
          setShowEBonModal(false);
          setCompletedPayment(null);
        }}
      />

      {/* Shared Search Modal (z-50) */}
      <PosSearchModal
        isOpen={showSearchModal}
        categories={categories}
        productCartCounts={productCartCounts}
        totalCartCount={totalItemCount}
        onSelectProduct={handleProductClick}
        onClose={() => setShowSearchModal(false)}
      />

      {/* Shared Product Options Modal (z-[60] liegt sicher über Such-Modal!) */}
      <ProductOptionsModal
        isOpen={Boolean(productWithOptions)}
        product={productWithOptions}
        zIndexClass="z-[60]"
        onClose={() => setProductWithOptions(null)}
        onConfirm={handleOptionsConfirm}
      />

      {/* Shared Allergen Info Modal */}
      <AllergenInfoModal
        isOpen={Boolean(selectedProductInfo)}
        product={selectedProductInfo}
        onClose={() => setSelectedProductInfo(null)}
      />

      {/* Station Settings Modal */}
      {showStationModal && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 sm:p-6 w-full max-w-sm max-h-[92dvh] overflow-y-auto shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="font-black text-base text-white flex items-center gap-2">
                <Store className="w-4 h-4 text-emerald-400" />
                <span>Bonkasse einrichten</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowStationModal(false)}
                className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-800 text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              value={editStationName}
              onChange={(e) => setEditStationName(e.target.value)}
              placeholder="z. B. Bonkasse 1, Grillkasse"
              className="w-full min-h-[44px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white font-bold"
            />
            <label className="flex items-center justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 cursor-pointer min-h-[48px]">
              <span className="text-xs font-bold text-slate-300">Kassenlade angeschlossen</span>
              <input
                type="checkbox"
                checked={editDrawerConnected}
                onChange={(e) => setEditDrawerConnected(e.target.checked)}
                className="w-5 h-5 accent-emerald-500 shrink-0"
              />
            </label>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 block">Zugeordneter Bondrucker</label>
              <select
                value={editPosPrinterId}
                onChange={(e) => setEditPosPrinterId(e.target.value)}
                className="w-full min-h-[44px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              >
                <option value="">Automatisch (Standarddrucker)</option>
                {allPrinters.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.ipAddress})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowStationModal(false)}
                className="px-4 min-h-[44px] bg-slate-800 text-slate-300 rounded-xl text-xs font-bold"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={() => {
                  const clean = editStationName.trim() || 'Bonkasse 1';
                  setStationName(clean);
                  setPosPrinterId(editPosPrinterId);
                  localStorage.setItem('openbon_pos_name', clean);
                  localStorage.setItem('openbon_pos_printer_id', editPosPrinterId);
                  localStorage.setItem('pos_drawer_connected', editDrawerConnected ? '1' : '0');
                  window.dispatchEvent(new CustomEvent('openbon:pos_station_changed', { detail: clean }));
                  const anyHasDrawer = allPrinters.some((p: any) => p.isActive && p.hasCashDrawer);
                  setHasDrawerAvailable(editDrawerConnected && (Boolean(editPosPrinterId) || anyHasDrawer));
                  setShowStationModal(false);
                }}
                className="px-4 min-h-[44px] bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black"
              >
                Speichern
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bestellhistorie */}
      <WaiterOrderHistoryModal
        isOpen={showHistoryModal}
        onClose={() => setShowHistoryModal(false)}
        waiterName={stationName}
      />
    </div>
  );
}

export default function PosCounterPage() {
  return (
    <StationGate station="POS" label="Bonkasse (Theke)" allow={['POS_CASHIER']}>
      <PosCounterContent />
    </StationGate>
  );
}
