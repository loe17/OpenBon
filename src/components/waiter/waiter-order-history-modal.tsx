'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { formatCents } from '@/lib/utils';
import { formatSelectedOptions } from '@/lib/format-options';
import {
  History,
  X,
  RefreshCw,
  Clock,
  ChevronRight,
  ChevronLeft,
  User,
  ShoppingBag,
} from 'lucide-react';

const centsOfItem = (it: any) =>
  typeof it?.unitPriceCents === 'number' ? it.unitPriceCents : Math.round((it?.unitPrice ?? 0) * 100);

interface OrderItemDetail {
  id: string;
  productName: string;
  quantity: number;
  unitPriceCents?: number;
  unitPrice?: number;
  depositCents?: number;
  variantName?: string | null;
  selectedOptions?: string | string[] | null;
  customizationText?: string | null;
  notes?: string | null;
  isCancelled?: boolean;
}

interface WaiterOrder {
  id: string;
  orderNumber?: number | string | null;
  tableId?: string | null;
  orderType: string;
  status: string;
  waiterName: string;
  createdAt: string;
  table?: {
    tableNumber: number;
    label?: string | null;
  } | null;
  items: OrderItemDetail[];
}

interface WaiterOrderHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  waiterName?: string;
  tableId?: string;
  tableLabel?: string;
}

export function WaiterOrderHistoryModal({
  isOpen,
  onClose,
  waiterName,
  tableId,
  tableLabel,
}: WaiterOrderHistoryModalProps) {
  const [orders, setOrders] = useState<WaiterOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  const fetchOrders = useCallback(async () => {
    if (!waiterName && !tableId) return;
    setLoading(true);
    try {
      const url = tableId
        ? `/api/orders?tableId=${encodeURIComponent(tableId)}&limit=50&sort=desc`
        : `/api/orders?waiterName=${encodeURIComponent(waiterName || '')}&limit=50&sort=desc`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setOrders(data);
          if (data.length > 0) {
            setSelectedOrderId((prev) => (prev && data.some((o: any) => o.id === prev) ? prev : data[0].id));
          }
        }
      }
    } catch (e) {
      console.error('Error fetching waiter orders:', e);
    } finally {
      setLoading(false);
    }
  }, [waiterName, tableId]);

  useEffect(() => {
    if (isOpen) {
      setMobileShowDetail(false);
      void fetchOrders();
    }
  }, [isOpen, fetchOrders]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const selectedOrder = orders.find((o) => o.id === selectedOrderId) || orders[0] || null;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'OPEN':
        return (
          <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
            Offen
          </span>
        );
      case 'IN_PREPARATION':
        return (
          <span className="px-2 py-0.5 rounded-lg bg-blue-500/20 text-blue-300 border border-blue-500/30 text-[10px] font-bold">
            In Zubereitung
          </span>
        );
      case 'READY':
        return (
          <span className="px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
            Abholbereit
          </span>
        );
      case 'COMPLETED':
      case 'SERVED':
      case 'DELIVERED':
        return (
          <span className="px-2 py-0.5 rounded-lg bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-bold">
            Abgeschlossen
          </span>
        );
      case 'CANCELLED':
      case 'VOIDED':
        return (
          <span className="px-2 py-0.5 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-bold">
            Storniert
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded-lg bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-bold">
            {status}
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in select-none">
      <div className="bg-slate-900 border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-3xl w-full max-w-4xl max-h-[92dvh] h-[90dvh] sm:h-[82dvh] flex flex-col shadow-2xl overflow-hidden text-white safe-bottom">
        {/* Top Header */}
        <div className="p-3.5 sm:p-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {mobileShowDetail ? (
              <button
                type="button"
                onClick={() => setMobileShowDetail(false)}
                className="md:hidden w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 text-white flex items-center justify-center shrink-0"
                aria-label="Zurück zur Liste"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            ) : (
              <div className="p-2.5 bg-blue-600 rounded-xl text-white shrink-0">
                <History className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-extrabold text-sm sm:text-lg text-white truncate">
                  {tableLabel ? `Verlauf: ${tableLabel}` : 'Bestellverlauf'}
                </h2>
                {!tableLabel && (
                  <span className="px-2 py-0.5 rounded-full bg-blue-950 border border-blue-800 text-blue-300 text-[11px] font-bold flex items-center gap-1">
                    <User className="w-3 h-3" />
                    <span className="truncate max-w-[120px]">{waiterName || 'Bedienung'}</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                {tableLabel ? 'Alle Bestellungen an diesem Tisch' : 'Letzte 50 Bestellungen dieser Station'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void fetchOrders()}
              disabled={loading}
              className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200 flex items-center justify-center disabled:opacity-50"
              title="Aktualisieren"
              aria-label="Aktualisieren"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200 flex items-center justify-center"
              title="Schließen"
              aria-label="Schließen"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Master-Detail Body: unter md echte Umschaltung Liste <-> Detail */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 overflow-hidden min-h-0">
          {/* Liste (Links) */}
          <div
            className={`${
              mobileShowDetail ? 'hidden md:block' : 'block'
            } md:col-span-5 md:border-r border-slate-800 overflow-y-auto p-3 space-y-2 bg-slate-950/50 min-h-0`}
          >
            {loading && orders.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs font-bold">Lade Bestellungen …</div>
            ) : orders.length === 0 ? (
              <div className="p-8 text-center text-slate-500 space-y-2">
                <ShoppingBag className="w-8 h-8 mx-auto stroke-1" />
                <p className="text-xs font-bold">
                  Keine Bestellungen für &bdquo;{tableLabel || waiterName}&ldquo; gefunden.
                </p>
              </div>
            ) : (
              orders.map((ord) => {
                const isSelected = selectedOrder?.id === ord.id;
                const itemsCount = ord.items.reduce((sum, it) => sum + it.quantity, 0);
                const orderTotalCents = ord.items.reduce(
                  (sum, it) => sum + (centsOfItem(it) + (it.depositCents || 0)) * it.quantity,
                  0
                );
                const timeStr = new Date(ord.createdAt).toLocaleTimeString('de-DE', {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const cardTitle = tableLabel
                  ? ord.waiterName
                    ? `Bedienung: ${ord.waiterName}`
                    : 'Bestellung'
                  : ord.table
                  ? `Tisch ${ord.table.tableNumber}`
                  : 'Direktverkauf / Theke';

                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => {
                      setSelectedOrderId(ord.id);
                      setMobileShowDetail(true);
                    }}
                    className={`w-full p-3 rounded-2xl text-left transition border flex flex-col gap-1.5 touch-manipulation ${
                      isSelected
                        ? 'bg-blue-600/15 border-blue-500 text-white shadow'
                        : 'bg-slate-900/90 border-slate-800 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-sm text-white truncate">
                        {ord.orderNumber ? `#${ord.orderNumber} · ` : ''}
                        {cardTitle}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3" />
                        {timeStr}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400">{itemsCount} Pos.</span>
                      <span className="font-mono font-black text-white">{formatCents(orderTotalCents)}</span>
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-slate-800/60">
                      {getStatusBadge(ord.status)}
                      <ChevronRight className={`w-4 h-4 ${isSelected ? 'text-blue-400' : 'text-slate-600'}`} />
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Detailansicht (Rechts) */}
          <div
            className={`${
              mobileShowDetail ? 'block' : 'hidden md:block'
            } md:col-span-7 p-3.5 sm:p-4 overflow-y-auto bg-slate-900 space-y-4 min-h-0`}
          >
            {selectedOrder ? (
              <div className="space-y-4">
                <div className="p-3.5 sm:p-4 bg-slate-950 border border-slate-800 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-base text-white">
                      {selectedOrder.table
                        ? `Tisch ${selectedOrder.table.tableNumber}${
                            selectedOrder.table.label ? ` (${selectedOrder.table.label})` : ''
                          }`
                        : 'Direktverkauf'}
                    </span>
                    {getStatusBadge(selectedOrder.status)}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80 text-xs text-slate-400 font-mono">
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase">Bestellzeit</span>
                      <span className="text-white font-bold">
                        {new Date(selectedOrder.createdAt).toLocaleTimeString('de-DE', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}{' '}
                        Uhr
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase">Bedienung</span>
                      <span className="text-white font-bold">{selectedOrder.waiterName || waiterName}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
                    Bestellte Artikel ({selectedOrder.items.reduce((sum, it) => sum + it.quantity, 0)})
                  </h4>
                  <div className="space-y-2">
                    {selectedOrder.items.map((item, idx) => {
                      const optsFormatted = formatSelectedOptions(item.selectedOptions);
                      const noteText = item.customizationText || item.notes || '';
                      return (
                        <div
                          key={item.id || idx}
                          className={`p-3 bg-slate-950 border border-slate-800 rounded-2xl flex items-start justify-between gap-3 ${
                            item.isCancelled ? 'opacity-50 line-through' : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-2">
                              <span className="px-2 py-0.5 rounded-lg bg-blue-600 text-white font-mono font-black text-xs shrink-0">
                                {item.quantity}×
                              </span>
                              <span className="font-bold text-sm text-white break-words">
                                {item.productName}
                                {item.variantName ? ` (${item.variantName})` : ''}
                              </span>
                            </div>

                            {optsFormatted && (
                              <div className="mt-1 pl-8 text-xs font-semibold text-blue-300">
                                + {optsFormatted}
                              </div>
                            )}

                            {noteText && (
                              <div className="mt-1 pl-8 text-xs font-semibold text-amber-300">
                                ↳ {noteText}
                              </div>
                            )}
                          </div>

                          <div className="text-right shrink-0">
                            <div className="font-mono font-black text-sm text-white">
                              {formatCents((centsOfItem(item) + (item.depositCents || 0)) * item.quantity)}
                            </div>
                            {item.quantity > 1 && (
                              <div className="text-[10px] font-mono text-slate-500">
                                je {formatCents(centsOfItem(item) + (item.depositCents || 0))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="p-4 bg-slate-950 border border-slate-800 rounded-2xl flex items-center justify-between">
                  <span className="font-bold text-sm text-slate-300">Gesamtsumme</span>
                  <span className="text-xl font-black font-mono text-emerald-400">
                    {formatCents(
                      selectedOrder.items.reduce(
                        (sum, it) => sum + (centsOfItem(it) + (it.depositCents || 0)) * it.quantity,
                        0
                      )
                    )}
                  </span>
                </div>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-500 text-xs font-bold">
                Wähle eine Bestellung aus, um Details anzuzeigen.
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
          {mobileShowDetail ? (
            <button
              type="button"
              onClick={() => setMobileShowDetail(false)}
              className="md:hidden px-4 min-h-[44px] bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold rounded-xl flex items-center gap-1"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Alle Bestellungen</span>
            </button>
          ) : (
            <div />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-5 min-h-[44px] bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold rounded-xl transition"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
}

export default WaiterOrderHistoryModal;
