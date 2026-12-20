'use client';

import React, { useState, useEffect } from 'react';
import {
  Truck,
  RefreshCw,
  Printer,
  Download,
  CheckCircle2,
  AlertTriangle,
  PackageCheck,
  Search,
} from 'lucide-react';
import { useToast } from '@/components/ui/toast';

interface ProcurementItem {
  id: string;
  name: string;
  categoryName: string;
  currentStock: number;
  minStock: number;
  targetStock: number;
  suggestedQty: number;
  isUrgent: boolean;
  unitPrice: number;
  orderQty?: number;
}

export function ProcurementPanel() {
  const { success, error, warning } = useToast();
  const [items, setItems] = useState<ProcurementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [onlyUrgent, setOnlyUrgent] = useState(false);
  const [search, setSearch] = useState('');
  const [bookingModal, setBookingModal] = useState(false);

  const fetchProcurement = async () => {
    try {
      const res = await fetch('/api/procurement');
      const data = await res.json();
      if (Array.isArray(data.suggestions)) {
        setItems(
          data.suggestions.map((s: ProcurementItem) => ({
            ...s,
            orderQty: s.suggestedQty,
          }))
        );
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProcurement();
  }, []);

  const categories = Array.from(new Set(items.map((i) => i.categoryName)));

  const filteredItems = items.filter((item) => {
    if (filterCategory !== 'ALL' && item.categoryName !== filterCategory) return false;
    if (onlyUrgent && !item.isUrgent) return false;
    if (search && !item.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const handleQtyChange = (id: string, qty: number) => {
    setItems((prev) =>
      prev.map((i) => (i.id === id ? { ...i, orderQty: Math.max(0, qty) } : i))
    );
  };

  const handleBookStock = async () => {
    const toBook = items
      .filter((i) => (i.orderQty || 0) > 0)
      .map((i) => ({ productId: i.id, receivedQty: i.orderQty }));

    if (toBook.length === 0) {
      warning('Keine Artikel mit Bestellmenge > 0 vorhanden.');
      return;
    }

    try {
      const res = await fetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: toBook }),
      });
      if (res.ok) {
        success('Bestände wurden erfolgreich eingebucht!');
        setBookingModal(false);
        fetchProcurement();
      } else {
        error('Fehler beim Einbuchen der Bestände.');
      }
    } catch {
      error('Fehler beim Einbuchen der Bestände.');
    }
  };

  const handleExportCsv = () => {
    const lines = [
      'Lieferant/Kategorie;Artikelname;Ist-Bestand;Meldebestand;Empfohlene Menge;Bestellmenge',
    ];
    for (const item of filteredItems) {
      lines.push(
        `"${item.categoryName}";"${item.name}";${item.currentStock};${item.minStock};${item.suggestedQty};${item.orderQty || 0}`
      );
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Lieferanten_Bestellvorschlag_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const totalUrgent = items.filter((i) => i.isUrgent).length;
  const totalItemsToOrder = items.filter((i) => (i.orderQty || 0) > 0).length;

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 print:hidden">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-400 font-bold block">Eilige Nachbestellungen</span>
            <span className="text-2xl font-mono font-black text-rose-400">{totalUrgent} Artikel</span>
          </div>
          <AlertTriangle className="w-7 h-7 text-rose-500/40" />
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-400 font-bold block">Im Bestellschein</span>
            <span className="text-2xl font-mono font-black text-amber-400">{totalItemsToOrder} Pos.</span>
          </div>
          <Truck className="w-7 h-7 text-amber-500/40" />
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-400 font-bold block">Überwachte Produkte</span>
            <span className="text-2xl font-mono font-black text-emerald-400">{items.length}</span>
          </div>
          <CheckCircle2 className="w-7 h-7 text-emerald-500/40" />
        </div>
      </div>

      {/* Actions & Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900 border border-slate-800 p-3 rounded-2xl print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="min-h-[42px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white"
          >
            <option value="ALL">Alle Warengruppen</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setOnlyUrgent(!onlyUrgent)}
            className={`min-h-[42px] px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
              onlyUrgent
                ? 'bg-rose-600 text-white'
                : 'bg-slate-800 text-slate-400 hover:text-white border border-slate-700'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Nur dringend</span>
          </button>

          <div className="relative flex-1 sm:flex-initial min-w-[160px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Artikel suchen..."
              className="w-full min-h-[42px] bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[42px] flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 rounded-xl text-xs font-bold border border-slate-700"
          >
            <Download className="w-4 h-4 text-blue-400" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[42px] flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 rounded-xl text-xs font-bold border border-slate-700"
          >
            <Printer className="w-4 h-4 text-amber-400" />
            <span>Drucken</span>
          </button>
          <button
            type="button"
            onClick={() => setBookingModal(true)}
            className="min-h-[42px] flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-4 rounded-xl text-xs font-black shadow"
          >
            <PackageCheck className="w-4 h-4" />
            <span>Wareneingang</span>
          </button>
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print:block border-b-2 border-black pb-3 mb-4 text-black">
        <h1 className="text-xl font-black uppercase">OpenBon Lieferanten-Bestellschein</h1>
        <p className="text-xs text-gray-600">Erstellt am {new Date().toLocaleDateString('de-DE')}</p>
      </div>

      {loading ? (
        <div className="py-16 text-center text-slate-400 flex items-center justify-center gap-2">
          <RefreshCw className="w-5 h-5 animate-spin" />
          <span>Berechne Lieferanten-Bedarf...</span>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl py-14 text-center text-slate-400">
          <PackageCheck className="w-12 h-12 text-slate-600 mx-auto mb-2" />
          <p className="font-bold text-sm text-white">Keine Artikel gefunden</p>
          <p className="text-xs text-slate-500">Alle Artikel haben ausreichenden Lagerbestand.</p>
        </div>
      ) : (
        <>
          {/* Mobile Cards (<md) */}
          <div className="md:hidden space-y-2.5 print:hidden">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className={`bg-slate-900 border rounded-2xl p-3.5 space-y-2.5 ${
                  item.isUrgent ? 'border-rose-700/70 bg-rose-950/20' : 'border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold text-slate-400">{item.categoryName}</div>
                    <div className="font-black text-sm text-white">{item.name}</div>
                  </div>
                  {item.isUrgent && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-950 border border-rose-800 text-[10px] font-bold text-rose-300 shrink-0">
                      Dringend
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs bg-slate-950 rounded-xl p-2 border border-slate-800">
                  <div>
                    <span className="text-[10px] text-slate-500 block">Ist</span>
                    <span className={`font-mono font-bold ${item.isUrgent ? 'text-rose-400' : 'text-white'}`}>
                      {item.currentStock}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Melde</span>
                    <span className="font-mono text-slate-400">{item.minStock}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Vorschlag</span>
                    <span className="font-mono font-bold text-amber-400">+{item.suggestedQty}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-300">Bestellmenge:</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min="0"
                      value={item.orderQty ?? item.suggestedQty}
                      onChange={(e) => handleQtyChange(item.id, Number(e.target.value))}
                      className="w-24 min-h-[40px] bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl px-2.5 text-center font-mono font-black text-white text-sm"
                    />
                    <span className="text-xs text-slate-400">Stk.</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table (md+) */}
          <div className="hidden md:block print:block bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-xl print:border-none print:bg-white print:text-black">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-mono font-bold uppercase print:bg-gray-100 print:text-black">
                  <tr>
                    <th className="p-3.5">Warengruppe</th>
                    <th className="p-3.5">Artikelname</th>
                    <th className="p-3.5 text-center">Ist-Bestand</th>
                    <th className="p-3.5 text-center">Meldebestand</th>
                    <th className="p-3.5 text-center">Vorschlag</th>
                    <th className="p-3.5 text-right print:text-center">Bestellmenge</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 print:divide-gray-200">
                  {filteredItems.map((item) => (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-800/50 transition ${item.isUrgent ? 'bg-rose-950/20' : ''}`}
                    >
                      <td className="p-3.5 font-bold text-slate-300 print:text-black">{item.categoryName}</td>
                      <td className="p-3.5">
                        <span className="font-extrabold text-white text-sm block print:text-black">{item.name}</span>
                        {item.isUrgent && (
                          <span className="text-[10px] text-rose-400 font-bold print:hidden flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Meldebestand unterschritten</span>
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-center font-mono font-bold">
                        <span
                          className={`px-2 py-0.5 rounded-md ${
                            item.isUrgent
                              ? 'bg-rose-950 text-rose-300 border border-rose-800 print:text-red-600 print:border-none'
                              : 'text-slate-300 print:text-black'
                          }`}
                        >
                          {item.currentStock} Stk.
                        </span>
                      </td>
                      <td className="p-3.5 text-center font-mono text-slate-400 print:text-gray-600">
                        {item.minStock} Stk.
                      </td>
                      <td className="p-3.5 text-center font-mono font-extrabold text-amber-400 print:text-black">
                        +{item.suggestedQty} Stk.
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5 print:hidden">
                          <input
                            type="number"
                            min="0"
                            value={item.orderQty ?? item.suggestedQty}
                            onChange={(e) => handleQtyChange(item.id, Number(e.target.value))}
                            className="w-20 bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl px-2.5 py-1.5 text-center font-mono font-black text-white text-sm"
                          />
                          <span className="text-slate-400 text-xs">Stk.</span>
                        </div>
                        <span className="hidden print:inline font-mono font-black text-sm text-black">
                          {item.orderQty || item.suggestedQty} Stk.
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {bookingModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-md w-full p-6 shadow-2xl max-h-[90dvh] overflow-y-auto">
            <h2 className="font-black text-lg mb-2 text-white flex items-center gap-2">
              <PackageCheck className="w-5 h-5 text-emerald-400" />
              <span>Wareneingang verbuchen</span>
            </h2>
            <p className="text-xs text-slate-400 mb-4">
              Möchtest du die eingetragenen Bestellmengen als Wareneingang im Lager einbuchen?
            </p>

            <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800 max-h-48 overflow-y-auto mb-4 space-y-1.5 text-xs font-mono">
              {items
                .filter((i) => (i.orderQty || 0) > 0)
                .map((i) => (
                  <div key={i.id} className="flex justify-between text-slate-300">
                    <span>{i.name}</span>
                    <span className="text-emerald-400 font-bold">+{i.orderQty} Stk.</span>
                  </div>
                ))}
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setBookingModal(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={handleBookStock}
                className="min-h-[44px] bg-emerald-600 hover:bg-emerald-500 text-white font-black px-5 py-2.5 rounded-xl text-xs transition shadow"
              >
                Jetzt einbuchen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
