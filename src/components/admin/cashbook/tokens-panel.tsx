'use client';

import React, { useState, useEffect } from 'react';
import {
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import { useToast } from '@/components/ui/toast';
import { formatCents } from '@/lib/utils';

interface TokenTransaction {
  id: string;
  tokenType: string;
  action: 'ISSUE' | 'REDEEM' | 'RETURN';
  quantity: number;
  unitValue?: number;
  unitValueCents?: number;
  totalValue?: number;
  totalValueCents?: number;
  waiterName: string;
  createdAt: string;
}

const TOKEN_TYPE_LABELS: Record<string, string> = {
  DRINK: 'Getränkemarke',
  FOOD: 'Essensmarke',
  DEPOSIT: 'Pfandtoken',
  GENERAL: 'Wertgutschein',
};

export function TokensPanel() {
  const { success, error } = useToast();
  const [transactions, setTransactions] = useState<TokenTransaction[]>([]);
  const [totals, setTotals] = useState({
    totalIssuedQty: 0,
    totalIssuedValue: 0,
    totalRedeemedQty: 0,
    totalRedeemedValue: 0,
    totalReturnedQty: 0,
    totalReturnedValue: 0,
  });

  const [action, setAction] = useState<'ISSUE' | 'REDEEM' | 'RETURN'>('ISSUE');
  const [tokenType, setTokenType] = useState('DRINK');
  const [quantity, setQuantity] = useState(10);
  const [unitValue, setUnitValue] = useState(4.5);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      const res = await fetch('/api/tokens');
      if (res.ok) {
        const data = await res.json();
        setTransactions(data.transactions || []);
        if (data.totals) setTotals(data.totals);
      }
    } catch (err) {
      console.error('Fehler beim Laden der Wertmarken:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const waiterName =
        (typeof window !== 'undefined' && localStorage.getItem('pos_waiter_name')) || 'Hauptkasse';
      const res = await fetch('/api/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tokenType,
          action,
          quantity,
          unitValue,
          waiterName,
        }),
      });
      if (res.ok) {
        success('Wertmarken-Buchung erfolgreich erfasst!');
        loadData();
      } else {
        const j = await res.json().catch(() => ({}));
        error(j.error || 'Fehler beim Erfassen der Wertmarken-Buchung');
      }
    } catch {
      error('Netzwerkfehler beim Speichern');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-slate-300">
        <Loader2 className="w-8 h-8 animate-spin text-blue-500 mb-2" />
        <p className="text-sm">Wertmarken werden geladen...</p>
      </div>
    );
  }

  const totalIssuedVal = Number(totals.totalIssuedValue ?? 0);
  const totalRedeemedVal = Number(totals.totalRedeemedValue ?? 0);
  const totalReturnedVal = Number(totals.totalReturnedValue ?? 0);
  const openCirculationValue = totalIssuedVal - totalRedeemedVal - totalReturnedVal;
  const openCirculationQty =
    (totals.totalIssuedQty ?? 0) - (totals.totalRedeemedQty ?? 0) - (totals.totalReturnedQty ?? 0);

  return (
    <div className="space-y-5">
      {/* KPI Kacheln */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-slate-900 border border-slate-800 p-4 rounded-3xl">
          <span className="text-[11px] text-slate-400 font-bold uppercase tracking-wider block mb-1">
            Ausgegeben
          </span>
          <div className="text-xl sm:text-2xl font-mono font-black text-emerald-400">
            {formatCents(Math.round(totalIssuedVal * 100))}
          </div>
          <span className="text-xs text-slate-500 font-mono mt-0.5 block">
            {totals.totalIssuedQty ?? 0} Stück
          </span>
        </div>

        <div className="bg-slate-900 border border-slate-800 p-4 rounded-3xl">
          <span className="text-[11px] text-slate-400 font-bold uppercase tracking-wider block mb-1">
            Eingelöst
          </span>
          <div className="text-xl sm:text-2xl font-mono font-black text-blue-400">
            {formatCents(Math.round(totalRedeemedVal * 100))}
          </div>
          <span className="text-xs text-slate-500 font-mono mt-0.5 block">
            {totals.totalRedeemedQty ?? 0} Stück
          </span>
        </div>

        <div className="bg-slate-900 border border-slate-800 p-4 rounded-3xl">
          <span className="text-[11px] text-slate-400 font-bold uppercase tracking-wider block mb-1">
            Rückkauf
          </span>
          <div className="text-xl sm:text-2xl font-mono font-black text-amber-400">
            {formatCents(Math.round(totalReturnedVal * 100))}
          </div>
          <span className="text-xs text-slate-500 font-mono mt-0.5 block">
            {totals.totalReturnedQty ?? 0} Stück
          </span>
        </div>

        <div className="bg-emerald-950/20 border border-emerald-500/30 p-4 rounded-3xl">
          <span className="text-[11px] text-emerald-400 font-bold uppercase tracking-wider block mb-1">
            Im Umlauf (Saldo)
          </span>
          <div className="text-xl sm:text-2xl font-mono font-black text-white">
            {formatCents(Math.round(openCirculationValue * 100))}
          </div>
          <span className="text-xs text-emerald-400/70 font-mono mt-0.5 block">
            {openCirculationQty} Stück offen
          </span>
        </div>
      </div>

      {/* Schnellerfassungs-Formular */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
        <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
          <Plus className="w-5 h-5 text-blue-400" />
          <span>Wertmarken-Buchung erfassen</span>
        </h2>

        <form onSubmit={handleTransaction} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="text-xs text-slate-400 font-bold block mb-1">Vorgang</label>
            <select
              value={action}
              onChange={(e) => setAction(e.target.value as 'ISSUE' | 'REDEEM' | 'RETURN')}
              className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
            >
              <option value="ISSUE">Ausgabe / Verkauf</option>
              <option value="REDEEM">Einlösung (Abgabe)</option>
              <option value="RETURN">Rückkauf / Erstattung</option>
            </select>
          </div>

          <div>
            <label className="text-xs text-slate-400 font-bold block mb-1">Kategorie</label>
            <select
              value={tokenType}
              onChange={(e) => setTokenType(e.target.value)}
              className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
            >
              <option value="DRINK">Getränkemarke</option>
              <option value="FOOD">Essensmarke</option>
              <option value="DEPOSIT">Pfandtoken</option>
              <option value="GENERAL">Wertgutschein (Allg.)</option>
            </select>
          </div>

          <div>
            <label className="text-xs text-slate-400 font-bold block mb-1">Anzahl (Stk.)</label>
            <input
              type="number"
              min="1"
              required
              value={quantity}
              onChange={(e) => setQuantity(parseInt(e.target.value, 10) || 1)}
              className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="text-xs text-slate-400 font-bold block mb-1">Stückwert (€)</label>
            <input
              type="number"
              step="0.10"
              min="0.10"
              required
              value={unitValue}
              onChange={(e) => setUnitValue(parseFloat(e.target.value) || 0)}
              className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full min-h-[46px] py-2.5 bg-blue-600 hover:bg-blue-500 active:scale-95 disabled:opacity-50 text-white font-black text-sm rounded-xl shadow-lg transition-all sm:col-span-2 lg:col-span-1"
          >
            {isSubmitting ? 'Buchen...' : `Buchen (${formatCents(Math.round(quantity * unitValue * 100))})`}
          </button>
        </form>
      </div>

      {/* Transaktions-Journal */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
        <h2 className="text-base sm:text-lg font-bold text-white">Letzte Wertmarken-Transaktionen</h2>

        {transactions.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">Noch keine Wertmarken-Buchungen erfasst.</p>
        ) : (
          <>
            {/* Mobile Cards (<md) */}
            <div className="md:hidden space-y-2">
              {transactions.map((t) => {
                const totalCents =
                  t.totalValueCents ?? Math.round(Number(t.totalValue ?? 0) * 100);
                return (
                  <div
                    key={t.id}
                    className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 text-xs font-bold">
                        {t.action === 'ISSUE' && <span className="text-emerald-400">Ausgabe</span>}
                        {t.action === 'REDEEM' && <span className="text-blue-400">Einlösung</span>}
                        {t.action === 'RETURN' && <span className="text-amber-400">Rückkauf</span>}
                        <span className="text-slate-300">· {TOKEN_TYPE_LABELS[t.tokenType] || t.tokenType}</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {t.quantity} Stk. · {t.waiterName} · {new Date(t.createdAt).toLocaleTimeString('de-DE')}
                      </div>
                    </div>
                    <div className="font-mono font-black text-emerald-400 text-sm shrink-0">
                      {formatCents(totalCents)}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-bold text-xs uppercase tracking-wider">
                    <th className="pb-3">Zeitpunkt</th>
                    <th className="pb-3">Vorgang</th>
                    <th className="pb-3">Kategorie</th>
                    <th className="pb-3">Menge</th>
                    <th className="pb-3">Stückpreis</th>
                    <th className="pb-3">Gesamtwert</th>
                    <th className="pb-3 text-right">Bediener</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono text-xs">
                  {transactions.map((t) => {
                    const unitCents =
                      t.unitValueCents ?? Math.round(Number(t.unitValue ?? 0) * 100);
                    const totalCents =
                      t.totalValueCents ?? Math.round(Number(t.totalValue ?? 0) * 100);
                    return (
                      <tr key={t.id} className="hover:bg-slate-800/40">
                        <td className="py-2.5 text-slate-400">
                          {new Date(t.createdAt).toLocaleTimeString('de-DE')}
                        </td>
                        <td className="py-2.5 font-sans font-bold">
                          {t.action === 'ISSUE' && (
                            <span className="text-emerald-400 flex items-center gap-1">
                              <ArrowUpRight className="w-3.5 h-3.5" /> Ausgabe
                            </span>
                          )}
                          {t.action === 'REDEEM' && (
                            <span className="text-blue-400 flex items-center gap-1">
                              <ArrowDownLeft className="w-3.5 h-3.5" /> Einlösung
                            </span>
                          )}
                          {t.action === 'RETURN' && (
                            <span className="text-amber-400 flex items-center gap-1">
                              <RotateCcw className="w-3.5 h-3.5" /> Rückkauf
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 text-slate-300 font-sans">
                          {TOKEN_TYPE_LABELS[t.tokenType] || t.tokenType}
                        </td>
                        <td className="py-2.5 text-white font-bold">{t.quantity} Stk.</td>
                        <td className="py-2.5 text-slate-400">{formatCents(unitCents)}</td>
                        <td className="py-2.5 text-emerald-400 font-black text-sm">
                          {formatCents(totalCents)}
                        </td>
                        <td className="py-2.5 text-slate-400 text-right font-sans">{t.waiterName}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
