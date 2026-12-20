'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  BarChart3,
  Download,
  Printer,
  RefreshCw,
  TrendingUp,
  Clock,
  Zap,
  AlertTriangle,
  Sparkles,
  PieChart,
  CreditCard,
  Banknote,
  CheckCircle2,
  Landmark,
  Lock,
  X,
  FileText,
  Receipt,
  Search,
  RotateCcw,
  Users,
  ArrowUpRight,
} from 'lucide-react';
import { formatCents, formatCurrency } from '@/lib/utils';
import { getPaymentLabel } from '@/lib/payment/methods';
import { triggerHapticFeedback } from '@/lib/socket-client';
import { useToast } from '@/components/ui/toast';
import type { ReportSummary, PrinterDTO, ZBonPreview } from '@/types/domain';

interface ArchivePaymentRow {
  id: string;
  invoiceNumber: string;
  totalGrossCents: number;
  paymentMethod: string;
  waiterName?: string | null;
  createdAt: string;
  isRefund?: boolean;
}

export default function AdminReportsPage() {
  const { success, error, warning } = useToast();
  const [data, setData] = useState<ReportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [printers, setPrinters] = useState<PrinterDTO[]>([]);
  const [selectedPrinterId, setSelectedPrinterId] = useState('');
  const [activeTab, setActiveTab] = useState<'FORECAST' | 'CHARTS' | 'RECEIPTS' | 'ITEMS'>('FORECAST');

  // Belege & Erstattungen State
  const [archiveQuery, setArchiveQuery] = useState('');
  const [archivePayments, setArchivePayments] = useState<ArchivePaymentRow[]>([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [refundTarget, setRefundTarget] = useState<ArchivePaymentRow | null>(null);
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refundReasonInput, setRefundReasonInput] = useState('Fehlbuchung / Storno');
  const [refundBusy, setRefundBusy] = useState(false);
  const [reprintTarget, setReprintTarget] = useState<ArchivePaymentRow | null>(null);
  const [reprintReasonInput, setReprintReasonInput] = useState('Kundenwunsch / Belegkopie');
  const [reprintBusy, setReprintBusy] = useState(false);

  // Spec 6.7: X-Bon (Zwischenstand) und Z-Bon (echter Tagesabschluss)
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closePin, setClosePin] = useState('');
  const [cashCounted, setCashCounted] = useState('');
  const [closeBusy, setCloseBusy] = useState(false);
  const [closeResult, setCloseResult] = useState<string | null>(null);
  const [zPreview, setZPreview] = useState<ZBonPreview | null>(null);

  const fetchReports = async () => {
    try {
      const [repRes, prnRes] = await Promise.all([
        fetch('/api/reports'),
        fetch('/api/printers'),
      ]);
      const repData = await repRes.json();
      const prnData = await prnRes.json();

      setData(repData);
      if (Array.isArray(prnData)) {
        setPrinters(prnData);
        if (prnData.length > 0) setSelectedPrinterId(prnData[0].id);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const [downloadingFormat, setDownloadingFormat] = useState<'pdf' | 'csv' | null>(null);

  /** Abschlussbericht der Veranstaltung zuverlässig im Browser herunterladen */
  const handleDownloadEventSummary = async (format: 'pdf' | 'csv') => {
    triggerHapticFeedback();
    setDownloadingFormat(format);
    try {
      const res = await fetch(`/api/reports/event-summary?format=${format}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        error(body.error || 'Fehler beim Erstellen des Abschlussberichts');
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const todayStr = new Date().toISOString().slice(0, 10);
      link.download =
        format === 'pdf'
          ? `Abschlussbericht_${todayStr}.pdf`
          : `Abschlussbericht_${todayStr}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      success(
        format === 'pdf'
          ? 'Abschlussbericht (PDF) erfolgreich heruntergeladen!'
          : 'Abschlussbericht (Excel / CSV) erfolgreich heruntergeladen!'
      );
    } catch {
      error('Netzwerkfehler beim Herunterladen des Abschlussberichts.');
    } finally {
      setDownloadingFormat(null);
    }
  };

  const fetchArchive = async (q = archiveQuery) => {
    setArchiveLoading(true);
    try {
      const res = await fetch(`/api/receipt/archive?q=${encodeURIComponent(q.trim())}&take=30`);
      const j = await res.json();
      if (res.ok && Array.isArray(j.payments)) {
        setArchivePayments(j.payments);
      }
    } catch {
      error('Belegarchiv konnte nicht geladen werden.');
    } finally {
      setArchiveLoading(false);
    }
  };

  useEffect(() => {
    fetchReports();
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab')?.toUpperCase();
      if (tabParam === 'RECEIPTS' || tabParam === 'BELEGE') {
        setActiveTab('RECEIPTS');
        void fetchArchive('');
      } else if (tabParam === 'CHARTS' || tabParam === 'ITEMS' || tabParam === 'FORECAST') {
        setActiveTab(tabParam);
      }
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'RECEIPTS' && archivePayments.length === 0 && !archiveLoading) {
      void fetchArchive(archiveQuery);
    }
  }, [activeTab]);

  const handleConfirmRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget || !refundReasonInput.trim()) return;
    setRefundBusy(true);
    try {
      const body: Record<string, unknown> = { reason: refundReasonInput.trim() };
      if (refundAmountInput.trim()) {
        const parsed = Number(refundAmountInput.replace(',', '.'));
        if (!Number.isFinite(parsed) || parsed <= 0) {
          error('Ungültiger Erstattungsbetrag.');
          setRefundBusy(false);
          return;
        }
        body.amount = parsed;
      }
      const res = await fetch(`/api/payments/${refundTarget.id}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Erstattung fehlgeschlagen');
      success(`Erstattung gebucht: ${j.refund?.invoiceNumber || 'OK'}`);
      setRefundTarget(null);
      setRefundAmountInput('');
      void fetchArchive(archiveQuery);
      void fetchReports();
    } catch (err) {
      error(err instanceof Error ? err.message : 'Fehler bei Erstattung');
    } finally {
      setRefundBusy(false);
    }
  };

  const handleConfirmReprint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reprintTarget || !reprintReasonInput.trim()) return;
    setReprintBusy(true);
    try {
      const res = await fetch('/api/receipt/archive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId: reprintTarget.id,
          reason: reprintReasonInput.trim(),
          printerId: selectedPrinterId || undefined,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Neudruck fehlgeschlagen');
      success(`Beleg-Neudruck protokolliert: ${reprintTarget.invoiceNumber}`);
      setReprintTarget(null);
    } catch (err) {
      error(err instanceof Error ? err.message : 'Fehler beim Neudruck');
    } finally {
      setReprintBusy(false);
    }
  };

  /** Spec 6.7: X-Bon – Zwischenbericht ohne Kassenabschluss */
  const handlePrintXBon = async () => {
    triggerHapticFeedback();
    if (printers.length > 0 && !selectedPrinterId) {
      warning('Bitte wähle zuerst einen Drucker aus.');
      return;
    }
    try {
      const res = await fetch('/api/reports/x-bon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ printerId: selectedPrinterId || undefined }),
      });
      const body = await res.json();
      if (res.ok) {
        success('X-Bon (Zwischenbericht) erfolgreich gedruckt! Kasse bleibt geöffnet.');
      } else {
        error(body.error || 'X-Bon konnte nicht gedruckt werden.');
      }
      setCloseResult(
        res.ok
          ? 'X-Bon gedruckt. Die Kasse bleibt geöffnet, Zähler unverändert.'
          : body.error || 'X-Bon konnte nicht gedruckt werden.'
      );
    } catch {
      error('Drucker nicht erreichbar.');
      setCloseResult('Drucker nicht erreichbar.');
    }
  };

  /** Spec 6.7: Z-Bon-Dialog mit Vorschau der abzuschließenden Periode */
  const openCloseModal = async () => {
    triggerHapticFeedback();
    setClosePin('');
    setCashCounted('');
    setCloseResult(null);
    try {
      const res = await fetch('/api/reports/z-bon');
      setZPreview(await res.json());
    } catch {
      setZPreview(null);
    }
    setShowCloseModal(true);
  };

  /** Spec 6.7: Tagesabschluss durchführen */
  const handleCloseRegister = async () => {
    setCloseBusy(true);
    try {
      const res = await fetch('/api/reports/z-bon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: closePin,
          closedBy: localStorage.getItem('pos_waiter_name') || 'Admin',
          cashCounted: cashCounted ? Number(cashCounted.replace(',', '.')) : undefined,
          printerId: selectedPrinterId || undefined,
          print: true,
        }),
      });
      const body = await res.json();
      if (res.ok) {
        setCloseResult(
          `Tagesabschluss Z-${String(body.period?.periodNumber ?? 0).padStart(4, '0')} erfolgreich. Zähler zurückgesetzt.`
        );
        setShowCloseModal(false);
        fetchReports();
      } else {
        setCloseResult(body.error || 'Tagesabschluss fehlgeschlagen.');
      }
    } catch {
      setCloseResult('Verbindungsfehler beim Tagesabschluss.');
    } finally {
      setCloseBusy(false);
    }
  };

  const maxHourlyGross = data?.hourlySales
    ? Math.max(...data.hourlySales.map((h) => (h as any).grossAmountCents ?? Math.round(((h as any).grossAmount ?? 0) * 100)), 1)
    : 1;

  const maxProductQty = data?.topProducts
    ? Math.max(...data.topProducts.slice(0, 10).map((p) => p.quantity), 1)
    : 1;

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto bg-slate-950 text-white p-3 sm:p-6 max-w-7xl mx-auto w-full">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6 pb-4 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="bg-blue-600 text-white p-2.5 rounded-2xl shadow">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black">Berichte, Z-Bon &amp; Belege</h1>
            <p className="text-xs text-slate-400">
              Umsätze, Tagesabschluss (X-/Z-Bon), Prognose, Belegarchiv &amp; Erstattungen
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {printers.length > 0 && (
            <select
              value={selectedPrinterId}
              onChange={(e) => setSelectedPrinterId(e.target.value)}
              className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-200"
            >
              {printers.map((p) => (
                <option key={p.id} value={p.id}>
                  Drucker: {p.name}
                </option>
              ))}
            </select>
          )}

          <button
            onClick={handlePrintXBon}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-xs font-bold text-slate-200 transition"
          >
            <Printer className="w-4 h-4 text-amber-400" />
            <span>X-Bon (Zwischenstand)</span>
          </button>

          <button
            onClick={openCloseModal}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-500 rounded-xl text-xs font-bold text-white transition shadow"
          >
            <Lock className="w-4 h-4" />
            <span>Z-Bon Tagesabschluss</span>
          </button>

          <button
            type="button"
            onClick={() => handleDownloadEventSummary('pdf')}
            disabled={downloadingFormat !== null}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white transition shadow active:scale-95 touch-manipulation ${
              downloadingFormat === 'pdf' ? 'bg-indigo-700 opacity-70 cursor-wait' : 'bg-indigo-600 hover:bg-indigo-500'
            }`}
            title="Vollständigen Abschlussbericht der Veranstaltung als PDF herunterladen"
          >
            <FileText className="w-4 h-4" />
            <span>{downloadingFormat === 'pdf' ? 'Erstelle PDF...' : 'Abschlussbericht (PDF)'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleDownloadEventSummary('csv')}
            disabled={downloadingFormat !== null}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white transition shadow active:scale-95 touch-manipulation ${
              downloadingFormat === 'csv' ? 'bg-emerald-700 opacity-70 cursor-wait' : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
            title="Vollständigen Abschlussbericht für Excel / CSV herunterladen (Tagesverbrauch, Bedienungen, Artikel)"
          >
            <Download className="w-4 h-4" />
            <span>{downloadingFormat === 'csv' ? 'Erstelle Excel...' : 'Abschlussbericht (Excel / CSV)'}</span>
          </button>

          <button
            onClick={fetchReports}
            className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl border border-slate-700 transition"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {loading || !data ? (
        <div className="flex items-center justify-center h-48 text-slate-400">
          <RefreshCw className="w-6 h-6 animate-spin mr-2" />
          <span>Lade Daten & berechne Trend-Prognosen...</span>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Top KPI Cards Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <div className="p-4 bg-slate-900 rounded-3xl border border-slate-800 shadow-xl">
              <span className="text-xs font-bold text-slate-400 block mb-1">Tagesumsatz (Brutto)</span>
              <div className="text-2xl sm:text-3xl font-black text-emerald-400 font-mono">
                {formatCents((data as any).totalGrossCents ?? Math.round(((data as any).totalGross ?? 0) * 100))}
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">Netto: {formatCents((data as any).totalNetCents ?? Math.round(((data as any).totalNet ?? 0) * 100))}</span>
            </div>

            <div className="p-4 bg-slate-900 rounded-3xl border border-slate-800 shadow-xl">
              <span className="text-xs font-bold text-slate-400 block mb-1">Barbestand (Ist)</span>
              <div className="text-2xl sm:text-3xl font-black text-blue-400 font-mono">
                {formatCents((data as any).totalCashCents ?? Math.round(((data as any).totalCash ?? 0) * 100))}
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">Kartenzahlung: {formatCents((data as any).totalCardCents ?? Math.round(((data as any).totalCard ?? 0) * 100))}</span>
            </div>

            <div className="p-4 bg-slate-900 rounded-3xl border border-slate-800 shadow-xl">
              <span className="text-xs font-bold text-slate-400 block mb-1">Pfand-Saldo</span>
              <div className="text-2xl sm:text-3xl font-black text-amber-400 font-mono">
                {formatCents((data as any).netDepositBalanceCents ?? Math.round(((data as any).netDepositBalance ?? 0) * 100))}
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">Rückgabe: -{formatCents((data as any).totalDepositReturnedCents ?? Math.round(((data as any).totalDepositReturned ?? 0) * 100))}</span>
            </div>

            <div className="p-4 bg-slate-900 rounded-3xl border border-slate-800 shadow-xl">
              <span className="text-xs font-bold text-slate-400 block mb-1">Belege & Aufschläge</span>
              <div className="text-2xl sm:text-3xl font-black text-purple-400 font-mono">
                {data.transactionCount}
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">Aufschläge: +{formatCents((data as any).totalSurchargesCents ?? Math.round(((data as any).totalSurcharges ?? 0) * 100))}</span>
            </div>
          </div>

          {/* Bon- & Papierverbrauch Übersicht */}
          {data.paperStats && (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-5 shadow-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Printer className="w-5 h-5 text-blue-400" />
                  <div>
                    <h2 className="text-sm font-black text-white">Bon- &amp; Papierverbrauch der Veranstaltung</h2>
                    <p className="text-xs text-slate-400">
                      Gesamtverbrauch: <span className="font-bold text-white font-mono">{data.paperStats.totalMeters.toFixed(2)} Meter</span> Bonpapier
                    </p>
                  </div>
                </div>
                <a
                  href="/admin/printers"
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-blue-400 hover:text-blue-300 border border-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                >
                  <span>Drucker &amp; Rollen verwalten</span>
                </a>
              </div>

              {data.paperStats.printers.length === 0 ? (
                <p className="text-xs text-slate-500">Noch keine Drucker für die Verbrauchsmessung eingerichtet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-1">
                  {data.paperStats.printers.map((p) => {
                    const barColor = p.percentUsed > 90 ? 'bg-rose-500' : p.percentUsed > 75 ? 'bg-amber-400' : 'bg-blue-500';
                    return (
                      <div key={p.id} className="p-3 bg-slate-950/70 rounded-2xl border border-slate-800 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs text-white">{p.name}</span>
                          <span className="font-mono text-xs font-bold text-slate-300">
                            {p.totalMeters.toFixed(2)} m / {p.rollLengthM} m
                          </span>
                        </div>
                        <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                          <div className={`h-full ${barColor} transition-all duration-300`} style={{ width: `${p.percentUsed}%` }} />
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">{p.percentUsed}% verbraucht</span>
                          {p.sensorNearEndActive ? (
                            <span className="text-amber-400 font-bold flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping" />
                              Vorwarnhebel aktiv
                            </span>
                          ) : (
                            <span className="text-emerald-400">Rolle bereit</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Sub Navigation Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 bg-slate-900 p-1.5 rounded-2xl border border-slate-800 overflow-x-auto no-scrollbar max-w-full">
              {([
                { id: 'FORECAST', label: 'Prognose & Bedarf', icon: Sparkles },
                { id: 'CHARTS', label: 'Umsatz & Zahlung', icon: TrendingUp },
                { id: 'RECEIPTS', label: 'Belege & Erstattungen', icon: Receipt },
                { id: 'ITEMS', label: 'Top-Seller', icon: BarChart3 },
              ] as const).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      triggerHapticFeedback();
                      setActiveTab(t.id);
                    }}
                    className={`min-h-[42px] flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition shrink-0 ${
                      activeTab === t.id
                        ? 'bg-blue-600 text-white shadow-md'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <Link
              href="/admin/settle?tab=stats"
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-bold text-amber-300 flex items-center gap-1.5 transition shrink-0"
            >
              <Users className="w-4 h-4" />
              <span>Bedienungs-Umsätze</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* TAB 1: Predictive Forecast */}
          {activeTab === 'FORECAST' && data.forecast && (
            <div className="space-y-6">
              {/* Forecast Metrics Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-5 rounded-3xl bg-gradient-to-br from-blue-950/80 to-slate-900 border-2 border-blue-500/50 shadow-xl">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-blue-300">
                      Erwarteter Tagesumsatz (EOD)
                    </span>
                    <Sparkles className="w-5 h-5 text-blue-400" />
                  </div>
                  <div className="text-3xl sm:text-4xl font-black text-blue-400 font-mono mb-1">
                    ca. {formatCents((data as any).forecast.projectedEodGrossCents ?? Math.round(((data as any).forecast.projectedEodGross ?? 0) * 100))}
                  </div>
                  <p className="text-xs text-slate-400">
                    Basierend auf {((data as any).forecast.currentVelocityPerHour ?? 0) > 0 ? `${formatCents((data as any).forecast.currentVelocityPerHourCents ?? Math.round(((data as any).forecast.currentVelocityPerHour ?? 0) * 100))} / Std.` : 'aktueller Verkaufsgeschwindigkeit'}.
                  </p>
                </div>

                <div className="p-5 rounded-3xl bg-gradient-to-br from-amber-950/80 to-slate-900 border-2 border-amber-500/50 shadow-xl">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                      Haupt-Stoßzeit (Peak Hour)
                    </span>
                    <Zap className="w-5 h-5 text-amber-400" />
                  </div>
                  <div className="text-3xl sm:text-4xl font-black text-amber-400 font-mono mb-1">
                    {data.forecast.peakHourLabel}
                  </div>
                  <p className="text-xs text-slate-400">
                    Intensität: <span className="text-white font-bold">{data.forecast.peakHourIntensity}</span> (Höchste Bestellfrequenz).
                  </p>
                </div>

                <div className="p-5 rounded-3xl bg-gradient-to-br from-purple-950/80 to-slate-900 border-2 border-purple-500/50 shadow-xl">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-purple-300">
                      Prognose Nächste Stunde
                    </span>
                    <Clock className="w-5 h-5 text-purple-400" />
                  </div>
                  <div className="text-3xl sm:text-4xl font-black text-purple-300 font-mono mb-1">
                    +{formatCents((data as any).forecast.projectedNextHourGrossCents ?? Math.round(((data as any).forecast.projectedNextHourGross ?? 0) * 100))}
                  </div>
                  <p className="text-xs text-slate-400">
                    Zuverlässigkeit der Hochrechnung: <span className="text-white font-bold">{data.forecast.confidencePercent}%</span>
                  </p>
                </div>
              </div>

              {/* Critical Stock Depletion Warnings */}
              <div className="p-5 bg-slate-900 rounded-3xl border border-slate-800 shadow-xl">
                <h3 className="text-base font-bold text-white mb-3 flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-amber-400" />
                  <span>Automatische Nachschub- & Reichweiten-Warnungen</span>
                </h3>

                {data.forecast.criticalStockAlerts?.length === 0 ? (
                  <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 text-xs text-emerald-400 font-bold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Alle Lagerbestände ausreichend für die nächsten Stunden.</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {data.forecast.criticalStockAlerts?.map((alert, idx: number) => (
                      <div
                        key={idx}
                        className={`p-4 rounded-2xl border-2 ${
                          alert.urgency === 'HIGH'
                            ? 'bg-rose-950/40 border-rose-600 text-rose-200'
                            : 'bg-amber-950/40 border-amber-500 text-amber-200'
                        }`}
                      >
                        <div className="font-extrabold text-sm text-white mb-1">{alert.productName}</div>
                        <div className="text-xs font-semibold space-y-0.5">
                          <div>Restbestand: <span className="font-bold">{alert.currentStock} Stk.</span></div>
                          <div>Verbrauch: ~{alert.consumptionPerHour} Stk. / Stunde</div>
                          <div className="font-bold mt-1 text-amber-300">
                            Reicht noch: {alert.estimatedMinutesRemaining > 0 ? `ca. ${alert.estimatedMinutesRemaining} Min.` : 'Kritisch / Nachfüllen!'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Visual Charts & Payment Splits */}
          {activeTab === 'CHARTS' && (
            <div className="space-y-6">
              {/* Payment Split Banner */}
              <div className="p-5 bg-slate-900 rounded-3xl border border-slate-800 shadow-xl space-y-4">
                <h3 className="text-base font-bold text-white flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <CreditCard className="w-5 h-5 text-blue-400" />
                    <span>Zahlungsarten-Verteilung: Bar vs. Karte</span>
                  </span>
                  <span className="text-xs text-slate-400 font-normal">
                    Bar: {data.paymentSplit?.cash.percent}% • Karte: {data.paymentSplit?.cardAll.percent}%
                  </span>
                </h3>

                {/* Combined Progress Bar */}
                <div className="h-6 w-full bg-slate-800 rounded-2xl overflow-hidden flex border border-slate-700">
                  <div
                    style={{ width: `${Math.max(2, data.paymentSplit?.cash.percent || 0)}%` }}
                    className="bg-emerald-500 h-full flex items-center justify-center text-[10px] font-bold text-white transition-all"
                  >
                    Bar {data.paymentSplit?.cash.percent}%
                  </div>
                  <div
                    style={{ width: `${Math.max(2, data.paymentSplit?.cardAll.percent || 0)}%` }}
                    className="bg-blue-600 h-full flex items-center justify-center text-[10px] font-bold text-white transition-all"
                  >
                    Karte {data.paymentSplit?.cardAll.percent}%
                  </div>
                </div>

                {/* Detailed Payment Split Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800">
                    <div className="text-xs text-slate-400 font-semibold mb-1 flex items-center gap-1.5">
                      <Banknote className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Bargeld (Kasse)</span>
                    </div>
                    <div className="text-lg font-black font-mono text-emerald-400">
                      {formatCents((data as any).paymentSplit?.cash.amountCents ?? Math.round(((data as any).paymentSplit?.cash.amount ?? 0) * 100))}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800">
                    <div className="text-xs text-slate-400 font-semibold mb-1 flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-blue-400" />
                      <span>SumUp</span>
                    </div>
                    <div className="text-lg font-black font-mono text-blue-400">
                      {formatCents((data as any).paymentSplit?.cardSumUpCents ?? Math.round(((data as any).paymentSplit?.cardSumUp ?? 0) * 100))}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800">
                    <div className="text-xs text-slate-400 font-semibold mb-1 flex items-center gap-1.5">
                      <Landmark className="w-3.5 h-3.5 text-blue-400" />
                      <span>VR-Pay Me</span>
                    </div>
                    <div className="text-lg font-black font-mono text-blue-300">
                      {formatCents((data as any).paymentSplit?.cardVrPayCents ?? Math.round(((data as any).paymentSplit?.cardVrPay ?? 0) * 100))}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800">
                    <div className="text-xs text-slate-400 font-semibold mb-1 flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-purple-400" />
                      <span>EC-Terminal / Sonst.</span>
                    </div>
                    <div className="text-lg font-black font-mono text-purple-400">
                      {formatCents((data as any).paymentSplit?.cardTerminalCents ?? Math.round(((data as any).paymentSplit?.cardTerminal ?? 0) * 100))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Hourly Chart & Category Progress */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Hourly Peak Load Bar Chart */}
                <div className="p-5 bg-slate-900 rounded-3xl border border-slate-800 shadow-xl flex flex-col justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white mb-1 flex items-center gap-2">
                      <BarChart3 className="w-5 h-5 text-blue-400" />
                      <span>Stündlicher Umsatzverlauf (08:00 - 23:00)</span>
                    </h3>
                    <p className="text-xs text-slate-400 mb-6">Umsatz pro Stunde zur Erkennung von Lastspitzen</p>
                  </div>

                  <div className="h-60 flex items-end gap-1.5 sm:gap-2 px-2 pt-6 border-b border-slate-700">
                    {data.hourlySales?.map((h) => {
                      const _g = ((h as any).grossAmountCents ?? Math.round(((h as any).grossAmount ?? 0) * 100));
                      const heightPercent = Math.max(6, Math.round((_g / maxHourlyGross) * 100));
                      const isPeak = _g === maxHourlyGross && _g > 0;

                      return (
                        <div key={h.hour} className="flex-1 flex flex-col items-center group relative">
                          <div className="absolute -top-10 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-950 text-white text-[10px] font-mono px-2 py-1 rounded-lg border border-slate-700 whitespace-nowrap z-10 pointer-events-none shadow-xl">
                            {h.label}: {formatCents((h as any).grossAmountCents ?? Math.round(((h as any).grossAmount ?? 0) * 100))} ({h.orderCount} Bons)
                          </div>

                          <div
                            style={{ height: `${heightPercent}%` }}
                            className={`w-full rounded-t-xl transition-all ${
                              isPeak
                                ? 'bg-amber-400 shadow-lg shadow-amber-400/30'
                                : _g > 0
                                ? 'bg-blue-500 hover:bg-blue-400'
                                : 'bg-slate-800'
                            }`}
                          />
                          <span className="text-[10px] font-mono text-slate-400 mt-2 rotate-[-45deg] origin-top-left">
                            {h.hour}h
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Category Breakdown Progress */}
                <div className="p-5 bg-slate-900 rounded-3xl border border-slate-800 shadow-xl flex flex-col justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white mb-1 flex items-center gap-2">
                      <PieChart className="w-5 h-5 text-emerald-400" />
                      <span>Umsatz nach Warengruppen</span>
                    </h3>
                    <p className="text-xs text-slate-400 mb-4">Prozentuale Verteilung aller Umsätze</p>
                  </div>

                  <div className="space-y-4 my-auto">
                    {data.categoryBreakdown?.map((cat) => (
                      <div key={cat.id}>
                        <div className="flex justify-between text-xs font-bold mb-1">
                          <span className="text-slate-200">{cat.name} ({cat.count} Stk.)</span>
                          <span className="font-mono text-emerald-400">{formatCents((cat as any).revenueCents ?? Math.round(((cat as any).revenue ?? 0) * 100))} ({cat.percent}%)</span>
                        </div>
                        <div className="h-3.5 w-full bg-slate-800 rounded-full overflow-hidden border border-slate-700">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${Math.max(4, cat.percent)}%`, backgroundColor: cat.color || '#3b82f6' }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Belege & Erstattungen */}
          {activeTab === 'RECEIPTS' && (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <Receipt className="w-5 h-5 text-blue-400" />
                    <span>Belegarchiv, Neudruck &amp; Bar-Erstattungen</span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Suche nach Rechnungsnummer oder E-Bon-Code und führe 1-Klick-Erstattungen oder Neudrucke durch.
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void fetchArchive(archiveQuery);
                  }}
                  className="flex gap-2 w-full sm:w-auto"
                >
                  <div className="relative flex-1 sm:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={archiveQuery}
                      onChange={(e) => setArchiveQuery(e.target.value)}
                      placeholder="Rechnung / Code suchen..."
                      className="w-full min-h-[44px] bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 text-xs text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={archiveLoading}
                    className="min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shrink-0"
                  >
                    {archiveLoading ? 'Lädt...' : 'Suchen'}
                  </button>
                </form>
              </div>

              {archiveLoading ? (
                <div className="py-12 flex items-center justify-center text-slate-400 gap-2">
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  <span className="text-xs font-bold">Lade Belege...</span>
                </div>
              ) : archivePayments.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-xs">
                  Keine Belege für diese Suche gefunden.
                </div>
              ) : (
                <>
                  {/* Mobile Cards (<md) */}
                  <div className="md:hidden space-y-2.5">
                    {archivePayments.map((p) => {
                      const isCash = p.paymentMethod === 'CASH';
                      const isRefund = p.paymentMethod === 'CASH_REFUND' || p.totalGrossCents < 0;
                      return (
                        <div
                          key={p.id}
                          className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-mono font-black text-sm text-white truncate">
                                {p.invoiceNumber}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {getPaymentLabel(p.paymentMethod)} · {new Date(p.createdAt).toLocaleString('de-DE')}
                              </div>
                            </div>
                            <span
                              className={`font-mono font-black text-base shrink-0 ${
                                isRefund ? 'text-rose-400' : 'text-emerald-400'
                              }`}
                            >
                              {formatCents(p.totalGrossCents ?? 0)}
                            </span>
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setReprintTarget(p);
                                setReprintReasonInput('Kundenwunsch / Belegkopie');
                              }}
                              className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5"
                            >
                              <Printer className="w-3.5 h-3.5 text-blue-400" />
                              <span>Neudruck</span>
                            </button>
                            {isCash && !isRefund && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRefundTarget(p);
                                  setRefundAmountInput((p.totalGrossCents / 100).toFixed(2).replace('.', ','));
                                  setRefundReasonInput('Fehlbuchung / Storno');
                                }}
                                className="flex-1 min-h-[42px] px-3 rounded-xl bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Erstatten</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Table (md+) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400 text-xs uppercase">
                          <th className="pb-3 font-bold">Beleg-Nr.</th>
                          <th className="pb-3 font-bold">Zeitpunkt</th>
                          <th className="pb-3 font-bold">Zahlungsart</th>
                          <th className="pb-3 font-bold text-right">Betrag</th>
                          <th className="pb-3 font-bold text-right">Aktionen</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {archivePayments.map((p) => {
                          const isCash = p.paymentMethod === 'CASH';
                          const isRefund = p.paymentMethod === 'CASH_REFUND' || p.totalGrossCents < 0;
                          return (
                            <tr key={p.id} className="hover:bg-slate-800/40">
                              <td className="py-3 font-mono font-bold text-white">{p.invoiceNumber}</td>
                              <td className="py-3 text-slate-400 text-xs">
                                {new Date(p.createdAt).toLocaleString('de-DE')}
                              </td>
                              <td className="py-3 text-slate-300 text-xs font-semibold">
                                {getPaymentLabel(p.paymentMethod)}
                              </td>
                              <td
                                className={`py-3 text-right font-mono font-black ${
                                  isRefund ? 'text-rose-400' : 'text-emerald-400'
                                }`}
                              >
                                {formatCents(p.totalGrossCents ?? 0)}
                              </td>
                              <td className="py-3 text-right space-x-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReprintTarget(p);
                                    setReprintReasonInput('Kundenwunsch / Belegkopie');
                                  }}
                                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-blue-300 border border-slate-700 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  <span>Neudruck</span>
                                </button>
                                {isCash && !isRefund && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRefundTarget(p);
                                      setRefundAmountInput((p.totalGrossCents / 100).toFixed(2).replace('.', ','));
                                      setRefundReasonInput('Fehlbuchung / Storno');
                                    }}
                                    className="px-3 py-1.5 bg-rose-950/70 hover:bg-rose-900/70 text-rose-300 border border-rose-800 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Erstatten</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 4: Top Seller Ranking */}
          {activeTab === 'ITEMS' && (
            <div className="p-5 bg-slate-900 rounded-3xl border border-slate-800 shadow-xl">
              <h3 className="text-base font-bold text-white mb-4 flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-emerald-400" />
                <span>Renner & Penner (Verkaufte Artikel)</span>
              </h3>

              <div className="space-y-3">
                {data.topProducts?.slice(0, 15).map((prod, idx: number) => {
                  const widthPercent = Math.round((prod.quantity / maxProductQty) * 100);
                  return (
                    <div key={prod.name} className="p-3 bg-slate-950 rounded-2xl border border-slate-800">
                      <div className="flex justify-between text-xs font-bold mb-1.5">
                        <span className="text-white">
                          #{idx + 1} {prod.name}
                        </span>
                        <span className="font-mono text-emerald-400">
                          {prod.quantity}x verkauft • {formatCents((prod as any).revenueCents ?? Math.round(((prod as any).revenue ?? 0) * 100))}
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full"
                          style={{ width: `${Math.max(3, widthPercent)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 1-Klick Bar-Erstattung Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-rose-800 rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-rose-400">
                <RotateCcw className="w-5 h-5" />
                <h3 className="font-black text-base text-white">Bar-Erstattung ({refundTarget.invoiceNumber})</h3>
              </div>
              <button type="button" onClick={() => setRefundTarget(null)} className="p-1.5 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Ursprünglicher Belegbetrag:{' '}
              <strong className="text-white font-mono">{formatCents(refundTarget.totalGrossCents)}</strong>. Erzeugt
              eine Gegenbuchung (<code className="text-rose-300">CASH_REFUND</code>).
            </p>
            <form onSubmit={handleConfirmRefund} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">
                  Erstattungsbetrag (€, leer = voller Betrag)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={refundAmountInput}
                  onChange={(e) => setRefundAmountInput(e.target.value)}
                  className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3.5 text-base font-mono font-bold text-white"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Grund (Pflichtfeld)</label>
                <input
                  type="text"
                  required
                  value={refundReasonInput}
                  onChange={(e) => setRefundReasonInput(e.target.value)}
                  className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3.5 text-sm text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRefundTarget(null)}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={refundBusy || !refundReasonInput.trim()}
                  className="min-h-[44px] px-5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black disabled:opacity-50"
                >
                  {refundBusy ? 'Erstatte...' : 'Jetzt erstatten'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Beleg-Neudruck Modal */}
      {reprintTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-blue-400">
                <Printer className="w-5 h-5" />
                <h3 className="font-black text-base text-white">Beleg-Neudruck ({reprintTarget.invoiceNumber})</h3>
              </div>
              <button type="button" onClick={() => setReprintTarget(null)} className="p-1.5 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmReprint} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">
                  Grund für Neudruck (wird im Protokoll vermerkt)
                </label>
                <input
                  type="text"
                  required
                  value={reprintReasonInput}
                  onChange={(e) => setReprintReasonInput(e.target.value)}
                  className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3.5 text-sm text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReprintTarget(null)}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={reprintBusy || !reprintReasonInput.trim()}
                  className="min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black disabled:opacity-50"
                >
                  {reprintBusy ? 'Drucke...' : 'Beleg drucken'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Spec 6.7: Z-Bon Tagesabschluss */}
      {showCloseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm">
          <div className="bg-slate-900 border border-rose-900 rounded-3xl p-5 sm:p-6 w-full max-w-lg shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-rose-600/20 text-rose-400 rounded-2xl border border-rose-800">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-lg text-white">Tagesabschluss (Z-Bon)</h3>
                  <p className="text-xs text-slate-400">
                    Schließt die Kassenperiode und setzt die Zähler zurück
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowCloseModal(false)}
                className="p-2 text-slate-400 rounded-xl bg-slate-800"
                aria-label="Schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {zPreview && !zPreview.error && (
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { label: 'Periode', value: `Z-${String(zPreview.periodNumber ?? 0).padStart(4, '0')}` },
                  { label: 'Belege', value: String(zPreview.transactionCount ?? 0) },
                  { label: 'Umsatz brutto', value: formatCents(Math.round((zPreview.totalGross ?? 0) * 100)) },
                  { label: 'MwSt 19 %', value: formatCents(Math.round((zPreview.taxAmount19 ?? 0) * 100)) },
                  { label: 'MwSt 7 %', value: formatCents(Math.round((zPreview.taxAmount7 ?? 0) * 100)) },
                  { label: 'Bar-Soll', value: formatCents(Math.round((zPreview.cashExpected ?? 0) * 100)) },
                ].map((k) => (
                  <div key={k.label} className="p-3 rounded-2xl bg-slate-950 border border-slate-800">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      {k.label}
                    </div>
                    <div className="font-mono font-black text-base text-white mt-0.5">{k.value}</div>
                  </div>
                ))}
              </div>
            )}

            <div>
              <label className="text-xs font-extrabold text-slate-400 uppercase tracking-wider block mb-1.5">
                Gezähltes Bargeld (optional, für Kassensturz)
              </label>
              <input
                inputMode="decimal"
                value={cashCounted}
                onChange={(e) => setCashCounted(e.target.value)}
                placeholder="0,00"
                className="w-full bg-slate-950 border border-slate-700 rounded-2xl px-4 py-3 text-lg font-mono font-bold text-white text-right focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
              {cashCounted && zPreview?.cashExpected !== undefined && (
                <p className="text-xs font-bold mt-1.5 text-amber-300">
                  Differenz zum Bar-Soll:{' '}
                  {formatCurrency(
                    (Number(cashCounted.replace(',', '.')) || 0) - (zPreview.cashExpected ?? 0)
                  )}
                </p>
              )}
            </div>

            <div>
              <label className="text-xs font-extrabold text-slate-400 uppercase tracking-wider block mb-1.5">
                Admin-PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={closePin}
                onChange={(e) => setClosePin(e.target.value)}
                placeholder="••••"
                className="w-full bg-slate-950 border border-slate-700 rounded-2xl px-4 py-3 text-lg font-mono font-bold text-white tracking-[0.4em] text-center focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-950/50 border border-amber-800 text-amber-200 text-xs font-semibold flex gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Der Abschluss ist endgültig: Der Fiskalblock wird signiert gespeichert, der Z-Bon
                gedruckt und Bon- sowie Abholnummern werden zurückgesetzt. Offene Tische müssen
                vorher kassiert oder storniert sein.
              </span>
            </div>

            {closeResult && (
              <p className="text-xs font-bold text-rose-300">{closeResult}</p>
            )}

            <button
              onClick={handleCloseRegister}
              disabled={closeBusy || !closePin}
              className="w-full h-14 bg-rose-600 hover:bg-rose-500 text-white rounded-2xl font-black text-sm flex items-center justify-center gap-2 disabled:bg-slate-800 disabled:text-slate-500 transition"
            >
              {closeBusy ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Lock className="w-5 h-5" />}
              <span>Kasse abschließen &amp; Z-Bon drucken</span>
            </button>
          </div>
        </div>
      )}

      {closeResult && !showCloseModal && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl bg-slate-900 border border-slate-700 text-slate-100 shadow-2xl font-bold text-sm flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span>{closeResult}</span>
          <button onClick={() => setCloseResult(null)} className="ml-2 p-1" aria-label="Schließen">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
