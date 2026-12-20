'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  FileSpreadsheet,
  Download,
  Calendar,
  Settings,
  Save,
  Loader2,
  BookOpen,
  FileCheck,
  CheckCircle2,
  FileText,
  Archive,
  Info,
} from 'lucide-react';
import { useToast } from '@/components/ui/toast';

type ExportTab = 'datev' | 'archive';

export default function AdminFiscalPage() {
  const { success, error } = useToast();
  const today = new Date().toISOString().split('T')[0];

  const [activeTab, setActiveTab] = useState<ExportTab>('datev');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);

  // DATEV config
  const [consultantNumber, setConsultantNumber] = useState('');
  const [clientNumber, setClientNumber] = useState('');
  const [cashAccount, setCashAccount] = useState('1000');
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  // Archive export
  const [exportData, setExportData] = useState<{
    checksumSha256?: string;
    notice?: string;
    tables: {
      bonkopfCsv: string;
      bonposCsv: string;
      bonposPreiseCsv: string;
      tseTransaktionenCsv: string;
    };
  } | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [previewTable, setPreviewTable] = useState<'bonkopf' | 'bonpos' | 'preise' | 'tse'>('bonkopf');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (tab === 'archive' || tab === 'dsfinvk') setActiveTab('archive');
      else if (tab === 'datev') setActiveTab('datev');
    }

    async function loadConfig() {
      try {
        const res = await fetch('/api/config');
        if (res.ok) {
          const cfg = await res.json();
          setConsultantNumber(cfg.datevConsultantNumber || '');
          setClientNumber(cfg.datevClientNumber || '');
          setCashAccount(cfg.datevCashAccount || '1000');
        }
      } catch (err) {
        console.error('Fehler beim Laden:', err);
      } finally {
        setLoading(false);
      }
    }
    loadConfig();
  }, []);

  const switchTab = (tab: ExportTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState(null, '', url.toString());
    }
  };

  const saveDatevConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingConfig(true);
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          datevConsultantNumber: consultantNumber,
          datevClientNumber: clientNumber,
          datevCashAccount: cashAccount,
        }),
      });
      if (res.ok) {
        success('DATEV-Stammdaten erfolgreich gespeichert!');
      } else {
        error('Fehler beim Speichern der Konfiguration');
      }
    } catch {
      error('Netzwerkfehler beim Speichern');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleDownloadDatev = () => {
    const url = `/api/fiscal/datev?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`;
    window.open(url, '_blank');
  };

  const generateArchiveExport = async () => {
    setIsExporting(true);
    try {
      const res = await fetch(
        `/api/fiscal/dsfinvk?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}&format=json`
      );
      if (res.ok) {
        const data = await res.json();
        setExportData(data);
        success('Vereins-Archiv (CSV-Datensatz) erfolgreich generiert!');
      } else {
        error('Fehler beim Generieren des Archiv-Exports');
      }
    } catch {
      error('Netzwerkfehler beim Export');
    } finally {
      setIsExporting(false);
    }
  };

  const downloadZip = () => {
    window.open(
      `/api/fiscal/dsfinvk?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`,
      '_blank'
    );
  };

  const downloadTable = (content: string, filename: string) => {
    const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center min-h-[360px] text-slate-300">
        <Loader2 className="w-8 h-8 animate-spin text-blue-500 mb-2" />
        <p className="text-sm">Exporte werden geladen...</p>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 text-slate-100 p-3 sm:p-6 font-sans">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-500/20 text-emerald-400 rounded-2xl border border-emerald-500/30">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                Exporte (DATEV &amp; Archiv)
              </h1>
              <p className="text-xs text-slate-400">
                DATEV-Buchungsstapel (EXTF) und strukturiertes Kassen-Archiv für Verein &amp; Kassenwart
              </p>
            </div>
          </div>

          <Link
            href="/admin/fiscal/kassenmeldung"
            className="min-h-[42px] px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-blue-300 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
          >
            <FileText className="w-4 h-4" />
            <span>System-Stammdatenblatt</span>
          </Link>
        </div>

        {/* Ehrlicher Hinweis: Vereinskasse ohne TSE */}
        <div className="flex items-start gap-3 bg-blue-950/30 border border-blue-800/60 text-blue-200 rounded-2xl p-4">
          <Info className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <strong className="text-white block mb-0.5">Vereins- &amp; Festkasse (ohne zertifizierte TSE)</strong>
            Die Exporte liefern saubere DATEV-EXTF-Buchungsstapel (Windows-1252 / SKR03) sowie ein strukturiertes
            CSV-/ZIP-Archiv aller Belege und Positionen für Vereinskassenwart und Steuerberater. Eine zertifizierte
            Hardware- oder Cloud-TSE ist in dieser Version nicht eingebunden.
          </div>
        </div>

        {/* 2-Tab Navigation */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => switchTab('datev')}
            className={`min-h-[46px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap transition shrink-0 ${
              activeTab === 'datev'
                ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-950/40'
                : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>DATEV Kassenbuch (EXTF)</span>
          </button>
          <button
            type="button"
            onClick={() => switchTab('archive')}
            className={`min-h-[46px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap transition shrink-0 ${
              activeTab === 'archive'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-950/40'
                : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <Archive className="w-4 h-4" />
            <span>Kassen-Archiv (CSV / ZIP)</span>
          </button>
        </div>

        {/* Gemeinsame Zeitraum-Auswahl */}
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Calendar className="w-5 h-5 text-emerald-400" />
            <span>Export-Zeitraum</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-slate-400 font-bold block mb-1">Von Datum</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 font-bold block mb-1">Bis Datum</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        {/* TAB 1: DATEV */}
        {activeTab === 'datev' && (
          <div className="space-y-5">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Settings className="w-5 h-5 text-blue-400" />
                <span>DATEV-Stammdaten &amp; Sachkonten</span>
              </h2>

              <form onSubmit={saveDatevConfig} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs text-slate-400 font-bold block mb-1">Beraternummer</label>
                  <input
                    type="text"
                    value={consultantNumber}
                    onChange={(e) => setConsultantNumber(e.target.value)}
                    placeholder="z. B. 10001"
                    className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3.5 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 font-bold block mb-1">Mandantennummer</label>
                  <input
                    type="text"
                    value={clientNumber}
                    onChange={(e) => setClientNumber(e.target.value)}
                    placeholder="z. B. 99999"
                    className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3.5 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 font-bold block mb-1">Kassenkonto (SKR03)</label>
                  <input
                    type="text"
                    value={cashAccount}
                    onChange={(e) => setCashAccount(e.target.value)}
                    placeholder="1000"
                    className="w-full min-h-[46px] bg-slate-950 border border-slate-700 rounded-xl px-3.5 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="sm:col-span-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={isSavingConfig}
                    className="min-h-[44px] flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-500 font-bold text-xs sm:text-sm text-white rounded-xl shadow transition"
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSavingConfig ? 'Speichere...' : 'Stammdaten speichern'}</span>
                  </button>
                </div>
              </form>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
              <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-2 text-xs text-slate-300">
                <div className="font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-blue-400" />
                  <span>Standard-Buchungslogik (SKR03, Windows-1252)</span>
                </div>
                <ul className="list-disc list-inside space-y-1 text-slate-400">
                  <li>19 % Umsatzerlöse → Gegenkonto <span className="font-mono text-emerald-400">8400</span></li>
                  <li>7 % Umsatzerlöse → Gegenkonto <span className="font-mono text-emerald-400">8300</span></li>
                  <li>0 % / Pfand / steuerfreie Vereinsumsätze → Gegenkonto <span className="font-mono text-emerald-400">8200</span></li>
                  <li>Kartenzahlungen → Geldtransit <span className="font-mono text-blue-400">1360</span></li>
                  <li>Wechselgeld-Einlagen &amp; Entnahmen aus dem Kassenbuch</li>
                </ul>
              </div>

              <button
                type="button"
                onClick={handleDownloadDatev}
                className="w-full min-h-[54px] py-3.5 bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] text-white font-black text-sm sm:text-base rounded-2xl shadow-xl flex items-center justify-center gap-2 transition"
              >
                <Download className="w-5 h-5" />
                <span>DATEV-Kassenbuch CSV (EXTF) herunterladen</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: Vereins-Archiv (CSV / ZIP) */}
        {activeTab === 'archive' && (
          <div className="space-y-5">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
              <p className="text-xs text-slate-400 leading-relaxed">
                Erstellt ein vollständiges Archiv im tabellarischen CSV-/ZIP-Format (Belegköpfe, Einzelpositionen,
                Preise und interne Protokoll-Referenzen) inklusive SHA-256 Prüfsumme für die Vereinsablage.
              </p>

              <button
                type="button"
                onClick={generateArchiveExport}
                disabled={isExporting}
                className="w-full min-h-[54px] py-3.5 bg-blue-600 hover:bg-blue-500 active:scale-[0.99] disabled:opacity-50 text-white font-black text-sm sm:text-base rounded-2xl shadow-xl flex items-center justify-center gap-2 transition"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Archiv-Datensatz wird generiert...</span>
                  </>
                ) : (
                  <>
                    <FileCheck className="w-5 h-5" />
                    <span>Archiv-Datensatz generieren &amp; prüfen</span>
                  </>
                )}
              </button>
            </div>

            {exportData && (
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div className="min-w-0">
                    <h3 className="font-bold text-white text-base flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      <span>Archiv-Datensatz erstellt</span>
                    </h3>
                    {exportData.checksumSha256 && (
                      <p className="text-[11px] text-slate-400 font-mono mt-1 break-all">
                        SHA-256: <span className="text-emerald-400">{exportData.checksumSha256}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex gap-2 flex-wrap shrink-0">
                    <button
                      type="button"
                      onClick={downloadZip}
                      className="min-h-[40px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-xs font-bold rounded-xl text-white flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Archiv ZIP</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadTable(exportData.tables.bonkopfCsv, `bonkopf_${startDate}.csv`)}
                      className="min-h-[40px] px-3 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-bold rounded-xl text-white flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>bonkopf.csv</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadTable(exportData.tables.bonposCsv, `bonpos_${startDate}.csv`)}
                      className="min-h-[40px] px-3 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-bold rounded-xl text-white flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>bonpos.csv</span>
                    </button>
                  </div>
                </div>

                <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                  {([
                    { key: 'bonkopf', label: 'bonkopf.csv' },
                    { key: 'bonpos', label: 'bonpos.csv' },
                    { key: 'preise', label: 'bonpos_preise.csv' },
                    { key: 'tse', label: 'protokoll.csv' },
                  ] as const).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setPreviewTable(tab.key)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition shrink-0 ${
                        previewTable === tab.key
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-white bg-slate-950 border border-slate-800'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 overflow-x-auto max-h-64 font-mono text-xs text-slate-300 whitespace-pre">
                  {previewTable === 'bonkopf' && exportData.tables.bonkopfCsv}
                  {previewTable === 'bonpos' && exportData.tables.bonposCsv}
                  {previewTable === 'preise' && exportData.tables.bonposPreiseCsv}
                  {previewTable === 'tse' && exportData.tables.tseTransaktionenCsv}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
