'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { formatCents } from '@/lib/utils';
import {
  Wallet,
  ArrowDownCircle,
  ArrowUpCircle,
  RefreshCw,
  FileBarChart,
  Lock,
  Ticket,
  Receipt,
  ArrowUpRight,
} from 'lucide-react';
import type { CashMovementDTO } from '@/types/domain';
import { useToast } from '@/components/ui/toast';
import { TokensPanel } from '@/components/admin/cashbook/tokens-panel';

interface CashbookState {
  periodNumber: number | null;
  movements: CashMovementDTO[];
  cashInCents?: number;
  cashOutCents?: number;
  balanceCents?: number;
  cashIn?: number;
  cashOut?: number;
  balance?: number;
}

interface XBonSummary {
  totalCashCents?: number;
  cashExpectedCents?: number;
  totalCash?: number;
  cashExpected?: number;
  totalGross?: number;
  totalCard?: number;
  totalTips?: number;
  transactionCount?: number;
}

const QUICK_REASONS_IN = ['Wechselgeld-Vorschuss', 'Nachschub Münzgeld', 'Rückführung Tresor'];
const QUICK_REASONS_OUT = ['Abgabe an Tresor', 'Zwischenabschöpfung', 'Auslage Einkauf'];

type CashbookTab = 'cashbook' | 'tokens';

export default function CashbookPage() {
  const { success, error } = useToast();
  const [activeTab, setActiveTab] = useState<CashbookTab>('cashbook');
  const [data, setData] = useState<CashbookState | null>(null);
  const [summary, setSummary] = useState<XBonSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const [type, setType] = useState<'CASH_IN' | 'CASH_OUT'>('CASH_IN');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState(QUICK_REASONS_IN[0]);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (tab === 'tokens') setActiveTab('tokens');
    }
  }, []);

  const switchTab = (tab: CashbookTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState(null, '', url.toString());
    }
  };

  const load = useCallback(async () => {
    try {
      const [cashRes, xbonRes] = await Promise.all([
        fetch('/api/cash-movements'),
        fetch('/api/reports/x-bon'),
      ]);
      setData((await cashRes.json()) as CashbookState);
      setSummary((await xbonRes.json()) as XBonSummary);
    } catch {
      error('Kassenbuch konnte nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [error]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    const value = Number(amount.replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0) {
      error('Bitte einen Betrag größer als 0 eingeben.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/cash-movements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          amount: value,
          reason,
          pin,
          waiterName: localStorage.getItem('pos_waiter_name') || 'Kasse',
          deviceId: localStorage.getItem('pos_device_id'),
          printReceipt: true,
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (res.ok) {
        success('Geldbewegung erfasst und quittiert.');
        setAmount('');
        setPin('');
        void load();
      } else {
        error(body.error || 'Buchung fehlgeschlagen.');
      }
    } catch {
      error('Verbindungsfehler.');
    } finally {
      setBusy(false);
    }
  };

  const quickReasons = type === 'CASH_IN' ? QUICK_REASONS_IN : QUICK_REASONS_OUT;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 text-slate-100 p-3 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-emerald-600/20 text-emerald-400 border border-emerald-800">
              <Wallet className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-white">Kassenbuch &amp; Wertmarken</h1>
              <p className="text-xs text-slate-400 font-semibold">
                Wechselgeld-Einlagen, Entnahmen &amp; Verzehrmarken
                {data?.periodNumber ? ` · Periode #${data.periodNumber}` : ''}
              </p>
            </div>
          </div>

          <Link
            href="/admin/reports?tab=receipts"
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-bold text-blue-300 flex items-center gap-1.5 transition"
          >
            <Receipt className="w-4 h-4" />
            <span>Belege &amp; Erstattungen</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* 2-Tab Navigation */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => switchTab('cashbook')}
            className={`min-h-[46px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap transition shrink-0 ${
              activeTab === 'cashbook'
                ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-950/40'
                : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <Wallet className="w-4 h-4" />
            <span>Kassenbuch (Bar)</span>
          </button>
          <button
            type="button"
            onClick={() => switchTab('tokens')}
            className={`min-h-[46px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap transition shrink-0 ${
              activeTab === 'tokens'
                ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-950/40'
                : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <Ticket className="w-4 h-4" />
            <span>Wertmarken &amp; Bons</span>
          </button>
        </div>

        {activeTab === 'tokens' ? (
          <TokensPanel />
        ) : (
          <>
            {/* Kennzahlen */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  label: 'Einlagen',
                  cents: data?.cashInCents ?? Math.round((data?.cashIn ?? 0) * 100),
                  color: '#10B981',
                },
                {
                  label: 'Entnahmen',
                  cents: data?.cashOutCents ?? Math.round((data?.cashOut ?? 0) * 100),
                  color: '#EF4444',
                },
                {
                  label: 'Bareinnahmen',
                  cents: summary?.totalCashCents ?? Math.round((summary?.totalCash ?? 0) * 100),
                  color: '#3B82F6',
                },
                {
                  label: 'Bar-Soll in Kasse',
                  cents: summary?.cashExpectedCents ?? Math.round((summary?.cashExpected ?? 0) * 100),
                  color: '#F59E0B',
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="p-3.5 sm:p-4 rounded-3xl bg-slate-900 border border-slate-800"
                  style={{ borderLeftColor: kpi.color, borderLeftWidth: '5px' }}
                >
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                    {kpi.label}
                  </div>
                  <div className="font-mono font-black text-xl sm:text-2xl mt-1" style={{ color: kpi.color }}>
                    {formatCents(kpi.cents)}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid lg:grid-cols-2 gap-5">
              {/* Erfassung */}
              <div className="p-4 sm:p-5 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
                <h2 className="font-black text-lg text-white">Geldbewegung erfassen</h2>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setType('CASH_IN');
                      setReason(QUICK_REASONS_IN[0]);
                    }}
                    className={`min-h-[48px] rounded-2xl font-bold text-sm flex items-center justify-center gap-2 border transition ${
                      type === 'CASH_IN'
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    <ArrowDownCircle className="w-5 h-5" />
                    <span>Einlage</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setType('CASH_OUT');
                      setReason(QUICK_REASONS_OUT[0]);
                    }}
                    className={`min-h-[48px] rounded-2xl font-bold text-sm flex items-center justify-center gap-2 border transition ${
                      type === 'CASH_OUT'
                        ? 'bg-rose-600 text-white border-rose-500'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    <ArrowUpCircle className="w-5 h-5" />
                    <span>Entnahme</span>
                  </button>
                </div>

                <div>
                  <label className="text-xs font-extrabold text-slate-400 uppercase tracking-wider block mb-1.5">
                    Betrag (€)
                  </label>
                  <input
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0,00"
                    className="w-full bg-slate-950 border border-slate-700 rounded-2xl px-4 py-3 text-2xl font-mono font-black text-white text-right focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <div className="grid grid-cols-4 gap-2 mt-2">
                    {[50, 100, 200, 500].map((v) => (
                      <button
                        type="button"
                        key={v}
                        onClick={() => setAmount(String(v))}
                        className="min-h-[44px] rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-mono font-bold text-sm"
                      >
                        {v} €
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-extrabold text-slate-400 uppercase tracking-wider block mb-1.5">
                    Grund
                  </label>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {quickReasons.map((r) => (
                      <button
                        type="button"
                        key={r}
                        onClick={() => setReason(r)}
                        className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                          reason === r
                            ? 'bg-blue-600 text-white border-blue-500'
                            : 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-2xl px-4 py-3 text-sm font-semibold text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="text-xs font-extrabold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Admin- oder Kassen-PIN</span>
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="••••••"
                    className="w-full min-h-[48px] bg-slate-950 border border-slate-700 rounded-2xl px-4 py-3 text-lg font-mono font-bold text-white tracking-[0.35em] text-center focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => void submit()}
                  disabled={busy || !amount || !pin || !reason.trim()}
                  className={`w-full h-14 rounded-2xl font-black text-sm flex items-center justify-center gap-2 transition ${
                    type === 'CASH_IN' ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : 'bg-rose-600 hover:bg-rose-500 text-white'
                  } disabled:bg-slate-800 disabled:text-slate-500`}
                >
                  {busy ? <RefreshCw className="w-5 h-5 animate-spin" /> : <FileBarChart className="w-5 h-5" />}
                  <span>Buchen &amp; Quittung drucken</span>
                </button>
              </div>

              {/* Verlauf */}
              <div className="p-4 sm:p-5 rounded-3xl bg-slate-900 border border-slate-800">
                <h2 className="font-black text-lg text-white mb-3">Bewegungen dieser Periode</h2>
                {loading ? (
                  <div className="py-10 flex items-center justify-center text-slate-400 gap-2">
                    <RefreshCw className="w-5 h-5 animate-spin" />
                    <span className="text-sm font-semibold">Lade...</span>
                  </div>
                ) : !data || data.movements.length === 0 ? (
                  <p className="text-sm text-slate-500 font-semibold py-10 text-center">
                    Noch keine Geldbewegungen erfasst.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                    {data.movements.map((m) => (
                      <div
                        key={m.id}
                        className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {m.type === 'CASH_IN' ? (
                            <ArrowDownCircle className="w-5 h-5 text-emerald-400 shrink-0" />
                          ) : (
                            <ArrowUpCircle className="w-5 h-5 text-rose-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-white truncate">{m.reason}</div>
                            <div className="text-[11px] text-slate-400 font-semibold">
                              {m.waiterName} · {new Date(m.createdAt).toLocaleString('de-DE')}
                              {m.isTraining ? ' · Übung' : ''}
                            </div>
                          </div>
                        </div>
                        <div
                          className={`font-mono font-black text-base shrink-0 ${
                            m.type === 'CASH_IN' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {m.type === 'CASH_IN' ? '+' : '−'}
                          {formatCents(m.amountCents ?? Math.round((m.amount ?? 0) * 100))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
