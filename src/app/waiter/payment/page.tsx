'use client';

import React, { useCallback, useEffect, useMemo, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { formatCents, generateIdempotencyKey } from '@/lib/utils';
import { triggerHapticFeedback } from '@/lib/socket-client';
import { useSocket } from '@/components/providers/socket-provider';
import { computeCheckout } from '@/lib/pricing';
import { PAYMENT_METHODS, isPaymentMethodAvailable, getActiveCardPaymentMethod } from '@/lib/payment/methods';
import { playPaymentSuccess, playPaymentFailure } from '@/lib/audio-feedback';
import { ChangeCalculator } from '@/components/ui/change-calculator';
import { EbonQrModal } from '@/components/shared/ebon-qr-modal';
import PaymentService from '@/lib/payment/payment-service';
import type { DiningTableDTO, PaymentMethod, EventConfigDTO } from '@/types/domain';
import { buildReceiptUrl } from '@/lib/digital-receipt-url';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  AlertTriangle,
  Printer,
  RefreshCw,
  Coins,
  CreditCard,
  DoorOpen,
  QrCode,
  ChevronUp,
  ChevronDown,
  WifiOff,
} from 'lucide-react';
import { sendWithOutboxFallback } from '@/lib/offline/outbox';
import { WaiterOrderHistoryModal } from '@/components/waiter/waiter-order-history-modal';
import StationGate from '@/components/auth/station-gate';
import { useToast } from '@/components/ui/toast';

type Stage = 'SPLIT' | 'METHOD' | 'CASH' | 'CARD' | 'DONE';

interface PayableItem {
  orderItemId: string;
  productName: string;
  variantName?: string | null;
  unitPriceCents: number;
  depositCents: number;
  taxRate: number;
  totalUnpaidQty: number;
  selectedQty: number;
}

interface CardCallbackResult {
  orderId: string;
  provider: string;
  status: 'success' | 'failed';
  authCode: string | null;
}

interface PaidSnapshot {
  amountDueWithTipCents: number;
  tipCents: number;
  givenCents: number;
  changeCents: number;
  hasRemainingItems: boolean;
}

function extractPayableItems(orders: any[]): PayableItem[] {
  const result: PayableItem[] = [];
  for (const order of orders) {
    if (!order.items) continue;
    for (const item of order.items) {
      if (item.isCancelled) continue;
      const unpaid = (item.quantity || 0) - (item.paidQuantity || 0);
      if (unpaid > 0) {
        const unitPriceCents =
          typeof item.unitPriceCents === 'number' ? item.unitPriceCents : Math.round(Number(item.unitPrice || 0) * 100);
        const depositCents =
          typeof item.depositCents === 'number' ? item.depositCents : Math.round(Number(item.deposit || 0) * 100);
        result.push({
          orderItemId: item.id,
          productName: item.productName || item.name || 'Artikel',
          variantName: item.variantName || item.variant?.name || null,
          unitPriceCents,
          depositCents,
          taxRate: Number(item.taxRate ?? 19),
          totalUnpaidQty: unpaid,
          // Ergonomie-Fix: Standardmäßig alle offenen Posten vorauswählen (sofort 1-Tap-Vollzahlung!)
          selectedQty: unpaid,
        });
      }
    }
  }
  return result;
}

function WaiterPaymentContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tableId = searchParams.get('tableId');
  const { success: toastSuccess } = useToast();
  const { socket } = useSocket();

  const [stage, setStage] = useState<Stage>('SPLIT');
  const [config, setConfig] = useState<EventConfigDTO | null>(null);
  const [table, setTable] = useState<DiningTableDTO | null>(null);
  const [items, setItems] = useState<PayableItem[]>([]);

  const [returnDeposits, setReturnDeposits] = useState<Record<number, number>>({
    0.5: 0,
    1.0: 0,
    2.0: 0,
    3.0: 0,
    5.0: 0,
  });

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [nonPaidReason, setNonPaidReason] = useState('');
  const [givenCents, setGivenCents] = useState(0);
  const [tipCents, setTipCents] = useState(0);

  const [cardStatus, setCardStatus] = useState<'WAITING' | 'OK' | 'FAILED'>('WAITING');
  const [cardMessage, setCardMessage] = useState('Bitte Karte an das Terminal halten …');
  const [cardAuthCode, setCardAuthCode] = useState<string | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedInvoice, setCompletedInvoice] = useState<string | null>(null);
  const [completedPaymentId, setCompletedPaymentId] = useState<string | null>(null);
  const [receiptPrinted, setReceiptPrinted] = useState(false);
  const [completedDigitalReceiptUrl, setCompletedDigitalReceiptUrl] = useState<string | null>(null);
  const [showEBonModal, setShowEBonModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [lastPaidSnapshot, setLastPaidSnapshot] = useState<PaidSnapshot | null>(null);
  const [waiterName] = useState(() => searchParams.get('waiterName') || 'Bedienung');
  const [requestId, setRequestId] = useState(() => generateIdempotencyKey('pay'));

  const haptic = () => triggerHapticFeedback();

  const updateDepositQty = (unit: number, delta: number) => {
    haptic();
    setReturnDeposits((prev) => ({
      ...prev,
      [unit]: Math.max(0, (prev[unit] || 0) + delta),
    }));
  };

  const totalReturnDepositCents = useMemo(() => {
    return Object.entries(returnDeposits).reduce(
      (sum, [unit, count]) => sum + Math.round(parseFloat(unit) * 100) * count,
      0
    );
  }, [returnDeposits]);

  const fetchTableOrders = useCallback(async () => {
    if (!tableId) return;
    let ordersLoaded = false;

    try {
      const res = await fetch(`/api/orders?tableId=${tableId}`, { cache: 'no-store' });
      if (res.ok) {
        const orders = await res.json();
        if (Array.isArray(orders)) {
          const openOrders = orders.filter(
            (o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && o.status !== 'PAID'
          );
          const payables = extractPayableItems(openOrders);
          setItems(payables);
          ordersLoaded = true;
          try {
            localStorage.setItem('openbon_cached_orders_' + tableId, JSON.stringify(payables));
          } catch {}
        }
      }
    } catch {}

    try {
      const res = await fetch('/api/tables', { cache: 'no-store' });
      if (res.ok) {
        const tables: DiningTableDTO[] = await res.json();
        const found = tables.find((t) => t.id === tableId);
        if (found) {
          setTable(found);
          if (!ordersLoaded && Array.isArray(found.orders)) {
            const openOrders = found.orders.filter(
              (o: any) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && o.status !== 'PAID'
            );
            const payables = extractPayableItems(openOrders);
            if (payables.length > 0) setItems(payables);
          }
        }
      }
    } catch {}
  }, [tableId]);

  useEffect(() => {
    if (!socket) return;
    const handleWaiterSettled = (data: any) => {
      const saved = localStorage.getItem('pos_waiter_name') || localStorage.getItem('openbon_waiter_name');
      if (
        saved &&
        data?.waiterName &&
        (saved.trim().toLowerCase() === data.waiterName.trim().toLowerCase() ||
          data.waiterName.trim().toLowerCase().startsWith(saved.trim().toLowerCase()))
      ) {
        localStorage.removeItem('pos_waiter_name');
        router.push('/waiter');
      }
    };
    const handleConfigUpdate = (updated: any) => {
      if (updated && typeof updated === 'object') {
        setConfig((prev: any) => ({ ...(prev || {}), ...updated }));
      }
    };
    const handleChange = () => {
      if (stage === 'SPLIT') void fetchTableOrders();
    };

    socket.on('waiter:settled', handleWaiterSettled);
    socket.on('config:updated', handleConfigUpdate);
    socket.on('table:updated', handleChange);
    socket.on('order:new', handleChange);
    socket.on('order:voided', handleChange);

    return () => {
      socket.off('waiter:settled', handleWaiterSettled);
      socket.off('config:updated', handleConfigUpdate);
      socket.off('table:updated', handleChange);
      socket.off('order:new', handleChange);
      socket.off('order:voided', handleChange);
    };
  }, [socket, router, fetchTableOrders, stage]);

  useEffect(() => {
    const loadConfig = () => {
      fetch('/api/config/public', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((cfg) => {
          if (cfg && !cfg.error) setConfig(cfg);
        })
        .catch(() => {});
    };
    loadConfig();
    void fetchTableOrders();
  }, [fetchTableOrders]);

  const checkout = useMemo(
    () =>
      computeCheckout({
        lines: items
          .filter((i) => i.selectedQty > 0)
          .map((i) => ({
            unitPriceCents: i.unitPriceCents,
            depositCents: i.depositCents,
            quantity: i.selectedQty,
            taxRate: i.taxRate,
          })),
        returnDepositCents: totalReturnDepositCents,
        tipCents,
        givenCents,
      }),
    [items, totalReturnDepositCents, tipCents, givenCents]
  );

  const baseDueCents = checkout.amountDueCents;
  const dueWithTipCents = checkout.amountDueWithTipCents;
  const hasSelection = items.some((i) => i.selectedQty > 0) || totalReturnDepositCents > 0;
  const isCashSufficient = givenCents >= dueWithTipCents;
  const liveChangeCents = Math.max(0, givenCents - dueWithTipCents);

  const adjustTip = (deltaCents: number, roundStep?: number) => {
    haptic();
    const current = baseDueCents + tipCents;
    if (roundStep && deltaCents > 0) {
      let next = Math.ceil((current + 1) / roundStep) * roundStep;
      if (next <= current) next = current + roundStep;
      setTipCents(Math.max(0, next - baseDueCents));
    } else {
      const next = Math.max(baseDueCents, current + deltaCents);
      setTipCents(Math.max(0, next - baseDueCents));
    }
  };

  const applyValueSplit = (parts: number) => {
    haptic();
    setTipCents(0);
    const openTotalCents = items.reduce(
      (sum, i) => sum + (i.unitPriceCents + i.depositCents) * i.totalUnpaidQty,
      0
    );
    if (openTotalCents <= 0 || parts < 2) return;

    const target = openTotalCents / parts;
    const order = [...items].sort(
      (a, b) => b.unitPriceCents + b.depositCents - (a.unitPriceCents + a.depositCents)
    );

    const selected = new Map<string, number>();
    let acc = 0;

    for (const item of order) {
      const unitValue = item.unitPriceCents + item.depositCents;
      let take = 0;
      while (take < item.totalUnpaidQty) {
        const withUnit = acc + unitValue;
        if (withUnit <= target || target - acc > withUnit - target) {
          acc = withUnit;
          take++;
        } else {
          break;
        }
      }
      if (take > 0) selected.set(item.orderItemId, take);
    }

    if (selected.size === 0 && items.length > 0) {
      const cheapest = [...items].sort(
        (a, b) => a.unitPriceCents + a.depositCents - (b.unitPriceCents + b.depositCents)
      )[0];
      selected.set(cheapest.orderItemId, 1);
    }

    setItems((prev) => prev.map((i) => ({ ...i, selectedQty: selected.get(i.orderItemId) ?? 0 })));
  };

  const toggleSelectAll = (select: boolean) => {
    haptic();
    setTipCents(0);
    setItems((prev) => prev.map((i) => ({ ...i, selectedQty: select ? i.totalUnpaidQty : 0 })));
  };

  const updateItemQty = (orderItemId: string, delta: number) => {
    haptic();
    setTipCents(0);
    setItems((prev) =>
      prev.map((i) =>
        i.orderItemId === orderItemId
          ? { ...i, selectedQty: Math.max(0, Math.min(i.totalUnpaidQty, i.selectedQty + delta)) }
          : i
      )
    );
  };

  const toggleItem = (orderItemId: string) => {
    haptic();
    setTipCents(0);
    setItems((prev) =>
      prev.map((i) => {
        if (i.orderItemId !== orderItemId) return i;
        return { ...i, selectedQty: i.selectedQty > 0 ? 0 : i.totalUnpaidQty };
      })
    );
  };

  const startCardPayment = useCallback(
    async (method: PaymentMethod | 'CARD') => {
      setStage('CARD');
      setCardStatus('WAITING');
      setCardAuthCode(null);
      setCardMessage('Kartenzahlung wird initialisiert …');

      const effectiveMethod = (method === 'CARD' ? getActiveCardPaymentMethod(config) : method) || 'CARD_SUMUP';
      setPaymentMethod(effectiveMethod);

      const amount = checkout.amountDueWithTip;
      const title = table ? `OpenBon Tisch ${table.label}` : 'OpenBon Direktverkauf';

      try {
        const init = await PaymentService.initiate({
          provider: effectiveMethod,
          amount,
          tableId: table?.id,
          title,
          context: {
            requestId,
            amountDue: checkout.amountDue,
            returnDeposit: checkout.returnDeposit,
            selectedItems: items.filter((i) => i.selectedQty > 0),
          },
        });

        if (init.kind === 'sync') {
          const syncResult = init.result as any;
          if (syncResult?.status === 'SUCCESS') {
            setCardStatus('OK');
            setCardAuthCode(syncResult.authCode ?? null);
            setCardMessage('Zahlung autorisiert.');
            playPaymentSuccess();
          } else {
            setCardStatus('FAILED');
            setCardMessage(syncResult?.errorMessage || 'Die Zahlung wurde abgebrochen.');
            playPaymentFailure();
          }
        } else if (init.kind === 'qr' && init.url) {
          setCardMessage('Bitte QR-Code scannen oder am Terminal autorisieren …');
        } else {
          setCardMessage('Kartendienst wird geöffnet. Bitte Zahlung in der App abschließen …');
        }
      } catch (err) {
        setCardStatus('FAILED');
        setCardMessage(err instanceof Error ? err.message : 'Der Kartendienst ist nicht erreichbar.');
        playPaymentFailure();
      }
    },
    [checkout, requestId, table, items, config]
  );

  useEffect(() => {
    if (stage !== 'CARD') return;
    const check = () => {
      try {
        const raw = sessionStorage.getItem('openbon_card_result');
        if (!raw) return;
        const result = JSON.parse(raw) as CardCallbackResult & { verified?: boolean; unverifiedNote?: string };
        sessionStorage.removeItem('openbon_card_result');

        if (result.status === 'success' && result.verified === true) {
          setCardStatus('OK');
          setCardAuthCode(result.authCode);
          setCardMessage('Zahlung autorisiert.');
          playPaymentSuccess();
        } else if (result.status === 'success' && result.verified !== true) {
          setCardStatus('FAILED');
          setCardMessage(
            result.unverifiedNote ||
              'Rückkehr der Karten-App war nicht serverseitig signiert – bitte am Terminal prüfen.'
          );
          playPaymentFailure();
        } else {
          setCardStatus('FAILED');
          setCardMessage('Die Kartenzahlung wurde abgebrochen.');
          playPaymentFailure();
        }
      } catch {}
    };
    check();
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, [stage]);

  const submitPayment = async (opts: { printReceipt: boolean }) => {
    const itemsToPay = items
      .filter((i) => i.selectedQty > 0)
      .map((i) => ({
        orderItemId: i.orderItemId,
        productName: i.productName,
        quantityToPay: i.selectedQty,
        unitPriceCents: i.unitPriceCents,
        depositCents: i.depositCents,
        taxRate: i.taxRate,
      }));

    // P0-Fix: Schnappschuss VOR jedem State-Reset (tipCents / items) sichern!
    const snapshot: PaidSnapshot = {
      amountDueWithTipCents: dueWithTipCents,
      tipCents,
      givenCents: paymentMethod === 'CASH' ? givenCents : dueWithTipCents,
      changeCents: paymentMethod === 'CASH' && givenCents > dueWithTipCents ? givenCents - dueWithTipCents : 0,
      hasRemainingItems: items.some((i) => i.selectedQty < i.totalUnpaidQty),
    };

    setIsProcessing(true);
    setError(null);
    try {
      const res = await sendWithOutboxFallback('PAYMENT', '/api/payments', {
        tableId: tableId || null,
        waiterName: waiterName || localStorage.getItem('pos_waiter_name') || 'Bedienung',
        deviceId: localStorage.getItem('openbon_device_id') || localStorage.getItem('pos_device_id'),
        paymentMethod,
        nonPaidReason: paymentMethod.startsWith('NON_PAID') ? nonPaidReason : null,
        cardAuthCode,
        returnDepositCount: Object.values(returnDeposits).reduce((a, b) => a + b, 0),
        returnDepositAmountCents: totalReturnDepositCents,
        tipAmountCents: tipCents,
        givenAmountCents: paymentMethod === 'CASH' ? (givenCents > 0 ? givenCents : dueWithTipCents) : 0,
        printReceipt: opts.printReceipt,
        requestId,
        idempotencyKey: requestId,
        itemsToPay,
      });

      if (!res.success) {
        setError(res.error || 'Fehler bei der Zahlung');
        playPaymentFailure();
        return;
      }

      if (res.pending || !res.data) {
        if (paymentMethod === 'CASH') {
          haptic();
          playPaymentSuccess();
          setLastPaidSnapshot(snapshot);
          setRequestId(generateIdempotencyKey('pay'));
          setCompletedInvoice('LOKAL GESICHERT (OFFLINE)');
          setCompletedPaymentId(null);
          setReceiptPrinted(false);
          setCompletedDigitalReceiptUrl(null);
          setTipCents(0);
          setGivenCents(0);

          const updatedItems = items
            .map((i) => {
              const paid = itemsToPay.find((p) => p.orderItemId === i.orderItemId);
              if (paid) {
                const remaining = i.totalUnpaidQty - paid.quantityToPay;
                return { ...i, totalUnpaidQty: remaining, selectedQty: remaining };
              }
              return i;
            })
            .filter((i) => i.totalUnpaidQty > 0);
          setItems(updatedItems);
          toastSuccess('Barzahlung lokal gesichert – wird automatisch nachgesendet.');
          setStage('DONE');
          return;
        }

        playPaymentFailure();
        setError(res.error || 'Verbindung unterbrochen – Zahlung wurde lokal geparkt.');
        setRequestId(generateIdempotencyKey('pay'));
        return;
      }

      const data = res.data as {
        id?: string;
        invoiceNumber?: string;
        digitalReceiptUrl?: string;
        digitalReceiptCode?: string;
      };
      haptic();
      if (paymentMethod === 'CASH') playPaymentSuccess();
      setLastPaidSnapshot(snapshot);
      setRequestId(generateIdempotencyKey('pay'));
      setCompletedInvoice(data.invoiceNumber ?? null);
      setCompletedPaymentId(data.id ?? null);
      setReceiptPrinted(opts.printReceipt);

      let receiptUrl = data.digitalReceiptUrl;
      if (!receiptUrl && (data.digitalReceiptCode || data.invoiceNumber)) {
        const code = data.digitalReceiptCode || `EBON-${data.invoiceNumber}`;
        const base = config?.baseUrl || window.location.origin;
        receiptUrl = buildReceiptUrl(base, code);
      }
      setCompletedDigitalReceiptUrl(receiptUrl ?? null);
      setTipCents(0);
      setGivenCents(0);
      setStage('DONE');
    } catch {
      setError('Verbindungsfehler beim Kassieren.');
      playPaymentFailure();
    } finally {
      setIsProcessing(false);
    }
  };

  const isEBonConfigured = Boolean(config?.enableDigitalReceipt || config?.enableDigitalReceiptQr);
  const isEBonAvailable = isEBonConfigured && config?.isInternetOnline !== false;
  const isReceiptPrintActive = Boolean(config?.enableWaiterReceiptPrint) || (!isEBonAvailable && isEBonConfigured);
  const stageIndex = { SPLIT: 1, METHOD: 2, CASH: 3, CARD: 3, DONE: 4 }[stage];

  const goBack = () => {
    haptic();
    if (stage === 'SPLIT') router.push('/waiter');
    else if (stage === 'METHOD') setStage('SPLIT');
    else if (stage === 'CASH' || stage === 'CARD') setStage('METHOD');
  };

  return (
    <div className="h-[100dvh] max-h-[100dvh] flex flex-col overflow-hidden bg-slate-950 text-white safe-top">
      {/* Kompakter 56px Top-Header (lässt auch im 5"-Querformat reichlich Scrollraum!) */}
      <div className="h-14 px-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={goBack}
          disabled={stage === 'DONE'}
          className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-200 flex items-center justify-center transition active:scale-95 disabled:opacity-40 shrink-0"
          title="Zurück"
          aria-label="Zurück"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="flex-1 h-11 px-3 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm font-extrabold text-white truncate">Kassieren</span>
            <div className="hidden sm:flex items-center gap-1">
              {[1, 2, 3, 4].map((s) => (
                <span
                  key={s}
                  className={`h-1.5 rounded-full ${
                    s === stageIndex ? 'w-5 bg-emerald-400' : s < stageIndex ? 'w-2.5 bg-emerald-800' : 'w-2.5 bg-slate-700'
                  }`}
                />
              ))}
            </div>
          </div>
          <div className="text-xs font-black text-amber-300 truncate">
            {table?.label || (tableId ? `Tisch ${tableId}` : 'Direktverkauf')}
          </div>
        </div>
      </div>

      {error && (
        <div className="px-3.5 py-2 bg-rose-950 border-b border-rose-800 text-rose-200 text-xs sm:text-sm font-bold flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ============================ STUFE 1: SPLIT ============================ */}
      {stage === 'SPLIT' && (
        <>
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3 max-w-3xl w-full mx-auto">
            {/* Quick Split Bar mit >=40px Tasten inkl. 1/2, 1/3, 1/4 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-slate-400 uppercase tracking-wider">
                Posten wählen / Teilen
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => toggleSelectAll(true)}
                  className="min-h-[40px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs touch-manipulation"
                >
                  Alles
                </button>
                {[2, 3, 4].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => applyValueSplit(n)}
                    className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-mono font-bold text-xs touch-manipulation"
                  >
                    1/{n}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => toggleSelectAll(false)}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-900 border border-slate-700 hover:border-rose-600 text-slate-400 hover:text-rose-300 font-bold text-xs touch-manipulation"
                >
                  Keine
                </button>
              </div>
            </div>

            {items.length === 0 ? (
              <div className="text-center py-12 text-slate-500 font-bold text-sm">
                Keine offenen Posten auf diesem Tisch.
              </div>
            ) : (
              <div className="space-y-2">
                {items.map((item) => {
                  const active = item.selectedQty > 0;
                  return (
                    <div
                      key={item.orderItemId}
                      className={`p-3 sm:p-3.5 rounded-2xl border transition flex items-center justify-between gap-2 ${
                        active ? 'bg-slate-900 border-emerald-500 shadow' : 'bg-slate-950 border-slate-800 opacity-65'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleItem(item.orderItemId)}
                        className="flex-1 min-w-0 pr-2 text-left"
                      >
                        <div className="font-extrabold text-sm sm:text-base text-white truncate">
                          {item.productName}
                          {item.variantName ? <span className="text-slate-400 font-bold"> · {item.variantName}</span> : null}
                        </div>
                        <div className="text-xs text-slate-400 font-semibold mt-0.5">
                          <span className="font-mono">{formatCents(item.unitPriceCents + item.depositCents)}</span>
                          {item.depositCents > 0 && (
                            <span className="text-blue-400"> (inkl. {formatCents(item.depositCents)} Pfand)</span>
                          )}
                          {' · offen: '}
                          <span className="font-mono text-white">{item.totalUnpaidQty}</span>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateItemQty(item.orderItemId, -1)}
                          className="w-11 h-11 flex items-center justify-center bg-slate-800 border border-slate-700 rounded-xl text-slate-200 font-bold text-xl active:scale-95 touch-manipulation"
                          aria-label="Weniger"
                        >
                          −
                        </button>
                        <span className="w-8 text-center font-black font-mono text-lg text-emerald-400">
                          {item.selectedQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateItemQty(item.orderItemId, 1)}
                          className="w-11 h-11 flex items-center justify-center bg-blue-600 rounded-xl text-white font-bold text-xl active:scale-95 touch-manipulation"
                          aria-label="Mehr"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Rückpfand Matrix (>=44px Buttons) */}
            {config?.hasActiveDeposit && Array.isArray(config?.depositTiers) && config.depositTiers.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-slate-900 border border-blue-900/80 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-black text-blue-300">
                    <Coins className="w-5 h-5 text-blue-400" />
                    <span>Rückpfand (Leergut)</span>
                  </div>
                  <div className="text-base font-mono font-black text-amber-400">
                    {totalReturnDepositCents > 0 ? `−${formatCents(totalReturnDepositCents)}` : '0,00 €'}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {config.depositTiers.map(({ unit, label }: { unit: number; label: string }) => {
                    const count = returnDeposits[unit] || 0;
                    return (
                      <div
                        key={unit}
                        className="p-2.5 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-black text-slate-100">{unit.toFixed(2).replace('.', ',')} €</div>
                          <div className="text-[11px] text-slate-400 truncate">{label}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateDepositQty(unit, -1)}
                            disabled={count === 0}
                            className="w-11 h-11 flex items-center justify-center bg-slate-800 hover:bg-slate-700 disabled:opacity-30 border border-slate-700 rounded-xl text-slate-200 font-bold text-lg touch-manipulation"
                          >
                            −
                          </button>
                          <span className="w-7 text-center font-black font-mono text-sm text-blue-400">{count}×</span>
                          <button
                            type="button"
                            onClick={() => updateDepositQty(unit, 1)}
                            className="w-11 h-11 flex items-center justify-center bg-blue-600 hover:bg-blue-500 rounded-xl text-white font-bold text-lg touch-manipulation"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-slate-800 bg-slate-900 p-3 shadow-2xl safe-bottom">
            <div className="max-w-3xl mx-auto">
              <div className="flex items-center justify-between mb-2 px-1">
                <span className="text-xs font-extrabold text-slate-400 uppercase tracking-wider">Zwischenbetrag</span>
                <span className="font-mono font-extrabold text-2xl sm:text-3xl text-emerald-400 leading-none">
                  {formatCents(baseDueCents)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  haptic();
                  setStage('METHOD');
                }}
                disabled={!hasSelection}
                className="pos-touch-btn w-full min-h-[54px] rounded-2xl font-black text-base bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg disabled:bg-slate-800 disabled:text-slate-500 flex items-center justify-center gap-2 transition active:scale-[0.98]"
              >
                <span>Weiter zur Zahlart ({formatCents(baseDueCents)})</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* =========================== STUFE 2: ZAHLART =========================== */}
      {stage === 'METHOD' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 flex flex-col safe-bottom">
          <div className="my-auto max-w-3xl w-full mx-auto">
            <div className="text-center mb-5">
              <div className="text-xs font-extrabold text-slate-400 uppercase tracking-wider">Zu zahlen</div>
              <div className="font-mono font-black text-emerald-400 text-4xl sm:text-5xl leading-tight mt-1">
                {formatCents(dueWithTipCents)}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {PAYMENT_METHODS.filter((m) => {
                if (m.id.startsWith('CARD_')) return false;
                if (m.id === 'DISCOUNT' || m.id === 'NON_PAID_STAFF') return false;
                return isPaymentMethodAvailable(m.id, config);
              }).map((m) => {
                const Icon = m.icon;
                const subtitle =
                  m.id === 'TOKEN'
                    ? 'Wertmarke / Gutschein einlösen'
                    : m.isCard
                    ? 'Kartenzahlung (Terminal / App)'
                    : m.isNonPaid
                    ? 'Ohne Geldfluss (Protokoll)'
                    : 'Barzahlung mit Rückgeldrechner';

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      haptic();
                      if (m.id === 'CASH') {
                        setPaymentMethod('CASH');
                        setGivenCents(0);
                        setStage('CASH');
                      } else if (m.isCard) {
                        void startCardPayment('CARD');
                      } else {
                        setPaymentMethod(m.id);
                        setStage('CASH');
                      }
                    }}
                    className="pos-touch-btn flex items-center gap-3.5 p-4 sm:p-5 rounded-2xl border text-left shadow-lg min-h-[76px]"
                    style={{ backgroundColor: `${m.color}22`, borderColor: m.color }}
                  >
                    <span
                      className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center shrink-0"
                      style={{ backgroundColor: m.color }}
                    >
                      <Icon className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-black text-base sm:text-lg text-white truncate">{m.label}</span>
                      <span className="block text-xs font-semibold text-slate-300">{subtitle}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ====================== STUFE 3: BARGELD / SONSTIGE ==================== */}
      {stage === 'CASH' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden max-w-2xl w-full mx-auto">
          {/* Kompakte 1-Zeilen-Zusammenfassung (bleibt <64px hoch!) */}
          <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Zu zahlen</span>
              <span className="font-mono font-black text-xl sm:text-2xl text-emerald-400">
                {formatCents(dueWithTipCents)}
              </span>
              {tipCents > 0 && (
                <span className="ml-1.5 text-[11px] font-bold text-amber-400">+{formatCents(tipCents)} TG</span>
              )}
            </div>
            {paymentMethod === 'CASH' && (
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">
                  Gegeben: {formatCents(givenCents)}
                </span>
                <span
                  className={`font-mono font-black text-xl sm:text-2xl ${
                    isCashSufficient && givenCents > 0 ? 'text-amber-400' : 'text-slate-500'
                  }`}
                >
                  Rückgeld: {formatCents(liveChangeCents)}
                </span>
              </div>
            )}
          </div>

          {/* Scrollbarer Bereich: Trinkgeld-Pfeile + Rückgeldrechner (passt perfekt auf 5" Hoch & Quer!) */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
            {/* Kompakte Trinkgeld-Aufrunden-Leiste (>=44px Touch) */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => adjustTip(-100)}
                  disabled={tipCents <= 0}
                  className="w-11 h-11 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 flex items-center justify-center disabled:opacity-30 touch-manipulation"
                  aria-label="1 Euro Trinkgeld weniger"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => adjustTip(100, 100)}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-400 font-black text-xs flex items-center gap-1 touch-manipulation"
                >
                  <ChevronUp className="w-4 h-4" />
                  <span>+1 €</span>
                </button>
              </div>

              <div className="text-center">
                <div className="text-[10px] uppercase font-bold text-slate-400">Trinkgeld</div>
                <div className="font-mono font-black text-sm text-amber-400">{formatCents(tipCents)}</div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => adjustTip(50, 50)}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-blue-400 font-black text-xs flex items-center gap-1 touch-manipulation"
                >
                  <ChevronUp className="w-4 h-4" />
                  <span>+50 ct</span>
                </button>
                <button
                  type="button"
                  onClick={() => adjustTip(-50)}
                  disabled={tipCents <= 0}
                  className="w-11 h-11 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 flex items-center justify-center disabled:opacity-30 touch-manipulation"
                  aria-label="50 Cent Trinkgeld weniger"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
              </div>
            </div>

            {paymentMethod === 'CASH' && (
              <ChangeCalculator
                amountDueCents={dueWithTipCents}
                givenCents={givenCents}
                onGivenCentsChange={setGivenCents}
                hideSummary={true}
              />
            )}

            {paymentMethod.startsWith('NON_PAID') && (
              <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
                <div className="flex justify-between text-sm font-bold text-slate-300">
                  <span>Zu buchender Betrag</span>
                  <span className="font-mono text-amber-400 text-xl">{formatCents(dueWithTipCents)}</span>
                </div>
                <div>
                  <label className="text-xs font-extrabold text-slate-400 uppercase tracking-wider block mb-1.5">
                    Grund (Pflicht)
                  </label>
                  <input
                    value={nonPaidReason}
                    onChange={(e) => setNonPaidReason(e.target.value)}
                    placeholder="z. B. Ehrengast, Musiker, Helfer"
                    className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm font-semibold text-white"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="p-2.5 sm:p-3 bg-slate-950 border-t border-slate-800 shrink-0 safe-bottom">
            <button
              type="button"
              onClick={() => void submitPayment({ printReceipt: false })}
              disabled={
                isProcessing ||
                (paymentMethod === 'CASH' && givenCents > 0 && !isCashSufficient) ||
                (paymentMethod.startsWith('NON_PAID') && !nonPaidReason.trim())
              }
              className="pos-touch-btn w-full min-h-[54px] rounded-2xl font-black text-base sm:text-lg flex items-center justify-center gap-2.5 bg-emerald-600 hover:bg-emerald-500 text-white shadow-xl disabled:bg-slate-800 disabled:text-slate-500 transition active:scale-[0.98]"
            >
              {isProcessing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Check className="w-6 h-6 stroke-[3]" />}
              <span>Kassieren {formatCents(dueWithTipCents)}</span>
            </button>
          </div>
        </div>
      )}

      {/* ==================== STUFE 3b: KARTENZAHLUNGS-MONITOR =================== */}
      {stage === 'CARD' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col safe-bottom">
          <div className="my-auto mx-auto flex flex-col items-center gap-5 w-full max-w-md">
            <div
              className={`relative w-28 h-28 sm:w-32 sm:h-32 rounded-full flex items-center justify-center ${
                cardStatus === 'WAITING'
                  ? 'status-ring text-blue-400 bg-blue-500/15'
                  : cardStatus === 'OK'
                  ? 'text-emerald-400 bg-emerald-500/15'
                  : 'text-rose-400 bg-rose-500/15'
              }`}
            >
              {cardStatus === 'OK' ? (
                <CheckCircle2 className="w-14 h-14" />
              ) : cardStatus === 'FAILED' ? (
                <AlertTriangle className="w-14 h-14" />
              ) : (
                <CreditCard className="w-14 h-14" />
              )}
            </div>

            <div className="text-center">
              <div className="font-mono font-black text-3xl sm:text-4xl text-white">
                {formatCents(dueWithTipCents)}
              </div>
              <div className="text-sm sm:text-base font-bold text-slate-300 mt-2">{cardMessage}</div>
              {cardAuthCode && (
                <div className="font-mono text-xs text-emerald-400 mt-1">Autorisierung: {cardAuthCode}</div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 w-full">
              {cardStatus === 'OK' && (
                <button
                  type="button"
                  onClick={() => void submitPayment({ printReceipt: false })}
                  disabled={isProcessing}
                  className="pos-touch-btn flex-1 min-h-[54px] rounded-2xl bg-emerald-600 text-white font-black text-base"
                >
                  Zahlung verbuchen
                </button>
              )}
              {cardStatus === 'FAILED' && (
                <button
                  type="button"
                  onClick={() => void startCardPayment(paymentMethod)}
                  className="pos-touch-btn flex-1 min-h-[54px] rounded-2xl bg-blue-600 text-white font-black text-base"
                >
                  Erneut versuchen
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  haptic();
                  setStage('METHOD');
                }}
                className="pos-touch-btn flex-1 min-h-[54px] rounded-2xl bg-slate-800 border border-slate-700 text-slate-200 font-bold text-base"
              >
                Andere Zahlart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================ STUFE 4: ABSCHLUSS ======================== */}
      {stage === 'DONE' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col safe-bottom">
          <div className="my-auto mx-auto flex flex-col items-center gap-5 w-full max-w-lg">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-emerald-950 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-12 h-12 sm:w-14 sm:h-14" />
            </div>

            <div className="text-center">
              <div className="text-2xl sm:text-3xl font-black text-white">Zahlung verbucht</div>
              {completedInvoice && (
                <div className="font-mono text-xs sm:text-sm text-slate-400 mt-1">{completedInvoice}</div>
              )}
              {lastPaidSnapshot && (
                <div className="text-xs text-slate-400 mt-1">
                  Bezahlt: <strong className="font-mono text-white">{formatCents(lastPaidSnapshot.amountDueWithTipCents)}</strong>
                  {lastPaidSnapshot.tipCents > 0 && (
                    <span className="text-amber-400 ml-1">(inkl. {formatCents(lastPaidSnapshot.tipCents)} Trinkgeld)</span>
                  )}
                </div>
              )}

              {/* Korrektes Rückgeld aus lastPaidSnapshot (nie mehr Trinkgeld fälschlich als Rückgeld!) */}
              {lastPaidSnapshot && lastPaidSnapshot.changeCents > 0 && (
                <div className="mt-4 p-4 rounded-2xl bg-amber-950/50 border-2 border-amber-500/60">
                  <div className="text-xs font-extrabold uppercase tracking-widest text-amber-300">
                    Rückgeld herausgeben
                  </div>
                  <div className="font-mono font-extrabold text-4xl sm:text-5xl text-amber-400 leading-tight mt-1">
                    {formatCents(lastPaidSnapshot.changeCents)}
                  </div>
                </div>
              )}
            </div>

            {isEBonConfigured && config?.isInternetOnline === false && (
              <div className="w-full flex items-center justify-center gap-2 text-xs text-amber-300 bg-amber-950/50 border border-amber-800 py-2 px-3 rounded-xl">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>eBon offline (kein Internet am Kassenserver)</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5 w-full justify-center">
              {isReceiptPrintActive && (
                <button
                  type="button"
                  disabled={!completedPaymentId || receiptPrinted}
                  onClick={() => {
                    haptic();
                    if (!completedPaymentId) return;
                    setReceiptPrinted(true);
                    void fetch(`/api/payments/${completedPaymentId}/receipt`, { method: 'POST' }).catch(() =>
                      setReceiptPrinted(false)
                    );
                  }}
                  className="pos-touch-btn flex-1 min-w-[130px] min-h-[72px] rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-black flex flex-col items-center justify-center gap-1 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  <Printer className="w-5 h-5" />
                  <span className="text-xs sm:text-sm">{receiptPrinted ? 'Beleg gedruckt' : 'Papierbon'}</span>
                </button>
              )}

              {isEBonAvailable && completedDigitalReceiptUrl && (
                <button
                  type="button"
                  onClick={() => {
                    haptic();
                    setShowEBonModal(true);
                  }}
                  className="pos-touch-btn flex-1 min-w-[130px] min-h-[72px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black flex flex-col items-center justify-center gap-1"
                >
                  <QrCode className="w-5 h-5" />
                  <span className="text-xs sm:text-sm">eBon (QR-Code)</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  haptic();
                  router.push('/waiter');
                }}
                className="pos-touch-btn flex-1 min-w-[130px] min-h-[72px] rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-black flex flex-col items-center justify-center gap-1"
              >
                <DoorOpen className="w-5 h-5 text-emerald-400" />
                <span className="text-xs sm:text-sm">Zurück zu Tischen</span>
              </button>
            </div>

            {lastPaidSnapshot?.hasRemainingItems && (
              <button
                type="button"
                onClick={() => {
                  haptic();
                  setCompletedInvoice(null);
                  setCompletedPaymentId(null);
                  setReceiptPrinted(false);
                  setGivenCents(0);
                  setLastPaidSnapshot(null);
                  setReturnDeposits({ 0.5: 0, 1.0: 0, 2.0: 0, 3.0: 0, 5.0: 0 });
                  setStage('SPLIT');
                  void fetchTableOrders();
                }}
                className="pos-touch-btn w-full min-h-[54px] rounded-2xl bg-amber-600 hover:bg-amber-500 text-white font-black text-sm sm:text-base shadow-lg flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-5 h-5" />
                <span>Nächsten Gast am Tisch kassieren</span>
              </button>
            )}
          </div>

          <EbonQrModal
            isOpen={showEBonModal}
            receiptUrl={completedDigitalReceiptUrl}
            invoiceNumber={completedInvoice}
            onClose={() => setShowEBonModal(false)}
          />
        </div>
      )}

      <WaiterOrderHistoryModal
        isOpen={showHistoryModal}
        onClose={() => setShowHistoryModal(false)}
        waiterName={waiterName}
      />
    </div>
  );
}

function WaiterPaymentPageInner() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400">
          <RefreshCw className="w-6 h-6 animate-spin mr-2" />
          <span>Lade Kassiermaske …</span>
        </div>
      }
    >
      <WaiterPaymentContent />
    </Suspense>
  );
}

export default function WaiterPaymentPage() {
  return (
    <StationGate station="WAITER" label="Kassieren" allow={['WAITER', 'POS_CASHIER']}>
      <WaiterPaymentPageInner />
    </StationGate>
  );
}
