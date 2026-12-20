'use client';

import React, { useEffect, useState } from 'react';
import { useSocket } from '@/components/providers/socket-provider';
import {
  RefreshCw,
  AlertTriangle,
  Package,
  Ban,
  Check,
  Beer,
  Boxes,
  Truck,
  ClipboardCheck,
  X,
} from 'lucide-react';
import type { ProductDTO } from '@/types/domain';
import { useToast } from '@/components/ui/toast';
import { StockUnitsPanel } from '@/components/admin/inventory/stock-units-panel';
import { TapsPanel } from '@/components/admin/inventory/taps-panel';
import { ProcurementPanel } from '@/components/admin/inventory/procurement-panel';

interface InventoryRow {
  id: string;
  productId: string;
  product: ProductDTO;
  currentQuantity: number;
  alertThreshold: number;
  isSoldOut: boolean;
}

type InventoryTab = 'inventory' | 'stock-units' | 'taps' | 'procurement';

const VALID_TABS: InventoryTab[] = ['inventory', 'stock-units', 'taps', 'procurement'];

export default function AdminInventoryPage() {
  const { socket } = useSocket();
  const { success, error } = useToast();
  const [activeTab, setActiveTab] = useState<InventoryTab>('inventory');
  const [stockItems, setStockItems] = useState<InventoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [restockModal, setRestockModal] = useState<InventoryRow | null>(null);
  const [addAmount, setAddAmount] = useState<number>(50);
  const [countModal, setCountModal] = useState<InventoryRow | null>(null);
  const [countedValue, setCountedValue] = useState<string>('');
  const [submittingCount, setSubmittingCount] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('tab') as InventoryTab | null;
      if (param && VALID_TABS.includes(param)) {
        setActiveTab(param);
      }
    }
  }, []);

  const switchTab = (tab: InventoryTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState(null, '', url.toString());
    }
  };

  const fetchStock = async () => {
    try {
      const res = await fetch('/api/inventory');
      const data = await res.json();
      if (Array.isArray(data)) {
        setStockItems(data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    await fetchStock();
    setIsRefreshing(false);
    success('Lagerbestände aktualisiert!');
  };

  useEffect(() => {
    fetchStock();

    const onRefresh = () => fetchStock();
    if (socket) {
      socket.on('stock:updated', onRefresh);
      socket.on('order:new', onRefresh);
      socket.on('product:updated', onRefresh);
    }

    return () => {
      if (socket) {
        socket.off('stock:updated', onRefresh);
        socket.off('order:new', onRefresh);
        socket.off('product:updated', onRefresh);
      }
    };
  }, [socket]);

  const handleQuickAdd = async (productId: string, amount: number) => {
    try {
      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, addQuantity: amount }),
      });
      if (res.ok) {
        success(`+${amount} eingebucht.`);
        fetchStock();
      } else {
        error('Nachfüllen fehlgeschlagen.');
      }
    } catch {
      error('Netzwerkfehler beim Nachfüllen.');
    }
  };

  const handleToggleSoldOut = async (productId: string, currentSoldOut: boolean) => {
    try {
      await fetch(`/api/products/${productId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isSoldOut: !currentSoldOut }),
      });
      fetchStock();
    } catch (e) {
      console.error(e);
    }
  };

  const handleCustomRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockModal || addAmount <= 0) return;
    await handleQuickAdd(restockModal.productId, addAmount);
    setRestockModal(null);
  };

  const handleInventoryCountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!countModal) return;
    const counted = Number(countedValue.replace(',', '.'));
    if (!Number.isFinite(counted) || counted < 0) {
      error('Bitte eine gültige nicht-negative Menge eingeben.');
      return;
    }
    setSubmittingCount(true);
    try {
      const res = await fetch('/api/stock-units/count', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: countModal.productId,
          countedQuantity: counted,
          note: 'Inventur Admin',
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        success(`Gezählt: Soll ${j.soll}, Ist ${j.ist}, Diff ${j.diff}`);
        setCountModal(null);
        fetchStock();
      } else {
        error(j.error || 'Inventur-Buchung fehlgeschlagen');
      }
    } catch {
      error('Netzwerkfehler bei Inventur-Zählung.');
    } finally {
      setSubmittingCount(false);
    }
  };

  const tabs: Array<{ id: InventoryTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'inventory', label: 'Artikelbestand', icon: Package },
    { id: 'stock-units', label: 'Lagerposten & Rezepte', icon: Boxes },
    { id: 'taps', label: 'Fass- & Schankmonitor', icon: Beer },
    { id: 'procurement', label: 'Bestellvorschlag', icon: Truck },
  ];

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto bg-slate-950 text-white p-3 sm:p-6 max-w-7xl mx-auto w-full space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800 print:hidden">
        <div className="flex items-center gap-3">
          <div className="bg-amber-600 text-white p-2.5 rounded-2xl shadow">
            <Package className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black">Warenwirtschaft &amp; Fässer</h1>
            <p className="text-xs text-slate-400">
              Artikelbestände, geteilte Lagerposten, Schankanlage &amp; Bestellvorschlag
            </p>
          </div>
        </div>

        {activeTab === 'inventory' && (
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-xl text-xs font-semibold text-slate-300 transition active:scale-95 shadow"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-amber-400' : ''}`} />
            <span>{isRefreshing ? 'Lädt...' : 'Aktualisieren'}</span>
          </button>
        )}
      </div>

      {/* 4-Tab Bar */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 print:hidden">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`min-h-[46px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap transition active:scale-95 shrink-0 ${
                active
                  ? 'bg-amber-600 text-white shadow-lg shadow-amber-950/40'
                  : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Artikelbestand */}
      {activeTab === 'inventory' && (
        <>
          {loading ? (
            <div className="flex items-center justify-center h-48 text-slate-400">
              <RefreshCw className="w-6 h-6 animate-spin mr-2" />
              <span className="text-sm font-semibold">Lade Lagerbestände...</span>
            </div>
          ) : stockItems.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center text-slate-400 space-y-3 max-w-md mx-auto my-8">
              <Package className="w-12 h-12 mx-auto text-slate-600 stroke-1" />
              <h3 className="font-extrabold text-white text-base">Keine Artikel mit Bestandsüberwachung</h3>
              <p className="text-xs">
                Aktiviere in der <strong className="text-white">Artikelverwaltung</strong> bei den gewünschten Artikeln die Bestandsüberwachung.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {stockItems.map((item) => {
                const isLow = item.currentQuantity <= item.alertThreshold && item.currentQuantity > 0;
                const isOut = item.currentQuantity <= 0 || item.isSoldOut;

                return (
                  <div
                    key={item.id}
                    className={`bg-slate-900 border rounded-3xl p-4 sm:p-5 shadow-lg flex flex-col justify-between transition ${
                      isOut
                        ? 'border-rose-900/60 bg-rose-950/20'
                        : isLow
                        ? 'border-amber-700/60 bg-amber-950/20'
                        : 'border-slate-800'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2 gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 truncate">
                          {item.product?.category?.name || 'Artikel'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleSoldOut(item.productId, item.isSoldOut)}
                          className={`min-h-[34px] px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition shrink-0 ${
                            item.isSoldOut
                              ? 'bg-rose-600 text-white'
                              : 'bg-slate-800 text-slate-300 hover:text-white'
                          }`}
                        >
                          {item.isSoldOut ? <Ban className="w-3 h-3" /> : <Check className="w-3 h-3 text-emerald-400" />}
                          <span>{item.isSoldOut ? 'Gesperrt' : 'Aktiv'}</span>
                        </button>
                      </div>

                      <h3 className="font-black text-lg text-white mb-2">{item.product?.name}</h3>

                      <div className="flex items-baseline gap-2 mb-4">
                        <span
                          className={`text-3xl font-black font-mono ${
                            isOut ? 'text-rose-400' : isLow ? 'text-amber-400' : 'text-emerald-400'
                          }`}
                        >
                          {item.currentQuantity}
                        </span>
                        <span className="text-xs text-slate-400 font-bold">Stk. / Portionen</span>
                      </div>

                      {isLow && (
                        <div className="flex items-center gap-1.5 text-xs text-amber-400 font-bold mb-3">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>Bestand kritisch! Schwelle: {item.alertThreshold} Stk.</span>
                        </div>
                      )}
                      {isOut && (
                        <div className="flex items-center gap-1.5 text-xs text-rose-400 font-bold mb-3">
                          <Ban className="w-4 h-4 shrink-0" />
                          <span>Artikel als AUSVERKAUFT markiert</span>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-800/80 space-y-2">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Schnell nachfüllen:
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleQuickAdd(item.productId, 10)}
                          className="min-h-[42px] bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition border border-slate-700"
                        >
                          +10
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickAdd(item.productId, 50)}
                          className="min-h-[42px] bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition border border-slate-700"
                        >
                          +50
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickAdd(item.productId, 100)}
                          className="min-h-[42px] bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition border border-slate-700"
                          title="100 Stk. (z. B. 50L Fass)"
                        >
                          <span className="inline-flex items-center justify-center gap-0.5">
                            <span>+100</span>
                            <Beer className="w-3 h-3" />
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRestockModal(item);
                            setAddAmount(50);
                          }}
                          className="min-h-[42px] bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow"
                        >
                          +...
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCountModal(item);
                          setCountedValue(String(item.currentQuantity));
                        }}
                        className="w-full py-2 bg-amber-600 hover:bg-amber-500 text-black rounded-xl text-xs font-black min-h-[44px] flex items-center justify-center gap-1.5"
                      >
                        <ClipboardCheck className="w-4 h-4" />
                        <span>Zählen (Inventur)</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Tab 2: Lagerposten & Rezepte */}
      {activeTab === 'stock-units' && <StockUnitsPanel />}

      {/* Tab 3: Fass- & Schankmonitor */}
      {activeTab === 'taps' && <TapsPanel />}

      {/* Tab 4: Bestellvorschlag */}
      {activeTab === 'procurement' && <ProcurementPanel />}

      {/* Custom Restock Modal */}
      {restockModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-lg text-white">
                {restockModal.product?.name} nachfüllen
              </h3>
              <button type="button" onClick={() => setRestockModal(null)} className="p-1.5 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCustomRestock} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-400 block mb-1">
                  Menge hinzufügen
                </label>
                <input
                  type="number"
                  min="1"
                  autoFocus
                  value={addAmount}
                  onChange={(e) => setAddAmount(parseInt(e.target.value, 10) || 0)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-lg font-black text-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRestockModal(null)}
                  className="min-h-[44px] px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-bold"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black shadow"
                >
                  Einbuchen
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Touch Inventur Count Modal (ersetzt window.prompt) */}
      {countModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-lg text-white">
                Inventur: {countModal.product?.name}
              </h3>
              <button type="button" onClick={() => setCountModal(null)} className="p-1.5 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Aktueller Soll-Bestand laut Kasse: <strong className="text-white font-mono">{countModal.currentQuantity} Stk.</strong>
            </p>
            <form onSubmit={handleInventoryCountSubmit} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">
                  Tatsächlich gezählte Menge (Ist)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  autoFocus
                  value={countedValue}
                  onChange={(e) => setCountedValue(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-xl font-black text-white font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCountModal(null)}
                  className="min-h-[44px] px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-bold"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={submittingCount}
                  className="min-h-[44px] px-5 py-2 bg-amber-600 hover:bg-amber-500 text-black rounded-xl text-xs font-black shadow disabled:opacity-50"
                >
                  {submittingCount ? 'Buche...' : 'Differenz buchen'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
