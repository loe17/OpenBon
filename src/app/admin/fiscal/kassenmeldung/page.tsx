'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  FileText,
  Printer,
  Copy,
  Check,
  Info,
  Building2,
  Smartphone,
  ArrowLeft,
  Loader2,
} from 'lucide-react';
import { APP_VERSION, APP_NAME } from '@/lib/version';
import { useToast } from '@/components/ui/toast';
import type { EventConfigDTO } from '@/types/domain';

interface DeviceRow {
  id: string;
  name: string;
  role: string;
  ipAddress?: string;
}

export default function KassenmeldungPage() {
  const { success } = useToast();
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<EventConfigDTO | null>(null);
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const [cRes, dRes] = await Promise.all([
          fetch('/api/config'),
          fetch('/api/devices'),
        ]);
        if (cRes.ok) setConfig(await cRes.json());
        if (dRes.ok) {
          const d = await dRes.json();
          if (Array.isArray(d)) setDevices(d);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const reportData = {
    documentType: 'System-Stammdatenblatt (Vereins- & Festkasse ohne TSE)',
    organization: config?.name || 'Vereinsfest',
    organizer: config?.receiptSubHeader || 'Verein e.V.',
    address: [config?.addressStreet, config?.addressCity].filter(Boolean).join(', ') || 'Nicht hinterlegt',
    taxNumber: config?.taxNumber || 'Nicht hinterlegt',
    vatId: config?.vatId || 'Nicht hinterlegt',
    systemType: 'Lokales Web-/Server-Kassensystem (OpenBon)',
    softwareName: APP_NAME,
    softwareVersion: APP_VERSION,
    tseStatus: 'Keine zertifizierte TSE konfiguriert (Vereins-/Festbetrieb)',
    deviceCount: devices.length || 1,
    devices: devices.map((d) => ({
      name: d.name,
      role: d.role,
      id: d.id,
      ip: d.ipAddress || 'Lokal',
    })),
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(reportData, null, 2));
      setCopied(true);
      success('Systemdaten als JSON in die Zwischenablage kopiert!');
      setTimeout(() => setCopied(false), 3000);
    } catch {
      success('Export bereit.');
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[360px] text-slate-400 gap-2">
        <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
        <span>Lade System-Stammdaten...</span>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 text-slate-100 p-3 sm:p-6 font-sans print:bg-white print:text-black print:p-0">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800 pb-4 print:hidden">
          <div className="flex items-center gap-3">
            <Link
              href="/admin/fiscal"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 transition"
              aria-label="Zurück zu Exporten"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
                <FileText className="w-5 h-5 text-blue-400" />
                <span>System-Stammdatenblatt</span>
              </h1>
              <p className="text-xs text-slate-400">
                Übersicht über Veranstalter, Softwareversion und eingesetzte Geräte für die Vereinsdokumentation
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyJson}
              className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 rounded-xl text-xs font-bold flex items-center gap-2 transition"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              <span>JSON kopieren</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black flex items-center gap-2 shadow-lg transition"
            >
              <Printer className="w-4 h-4" />
              <span>Drucken / PDF</span>
            </button>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-blue-950/30 border border-blue-800/60 text-xs text-blue-200 leading-relaxed print:hidden flex items-start gap-2.5">
          <Info className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
          <div>
            <strong className="text-white">Hinweis zum Betriebsmodus:</strong> OpenBon läuft als Vereins- &amp;
            Festkasse <strong>ohne zertifizierte TSE</strong>. Diese Übersicht dient der internen Vereinsdokumentation
            (Verfahrensdokumentation / Geräteverzeichnis).
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-8 space-y-6 shadow-2xl print:border-none print:shadow-none print:bg-white print:text-black">
          <div className="border-b border-slate-800 print:border-slate-300 pb-4">
            <div className="text-xs uppercase font-bold text-slate-400 print:text-slate-600 tracking-wider">
              OpenBon Systemdokumentation
            </div>
            <h2 className="text-lg sm:text-xl font-black text-white print:text-black mt-1">
              Stammdaten &amp; Geräteverzeichnis ({reportData.organization})
            </h2>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-blue-400 print:text-blue-800 flex items-center gap-2 border-b border-slate-800 print:border-slate-200 pb-1.5">
              <Building2 className="w-4 h-4" />
              <span>1. Veranstalter &amp; Steuerangaben</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="bg-slate-950 print:bg-slate-50 p-3 rounded-xl border border-slate-800 print:border-slate-200">
                <span className="text-slate-400 print:text-slate-600 block">Veranstaltung / Verein:</span>
                <strong className="text-white print:text-black text-sm">{reportData.organization}</strong>
                <div className="text-slate-400 print:text-slate-600 mt-0.5">{reportData.organizer}</div>
              </div>
              <div className="bg-slate-950 print:bg-slate-50 p-3 rounded-xl border border-slate-800 print:border-slate-200">
                <span className="text-slate-400 print:text-slate-600 block">Anschrift:</span>
                <strong className="text-white print:text-black">{reportData.address}</strong>
              </div>
              <div className="bg-slate-950 print:bg-slate-50 p-3 rounded-xl border border-slate-800 print:border-slate-200">
                <span className="text-slate-400 print:text-slate-600 block">Steuernummer:</span>
                <strong className="text-white print:text-black font-mono">{reportData.taxNumber}</strong>
              </div>
              <div className="bg-slate-950 print:bg-slate-50 p-3 rounded-xl border border-slate-800 print:border-slate-200">
                <span className="text-slate-400 print:text-slate-600 block">USt-IdNr.:</span>
                <strong className="text-white print:text-black font-mono">{reportData.vatId}</strong>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-blue-400 print:text-blue-800 flex items-center gap-2 border-b border-slate-800 print:border-slate-200 pb-1.5">
              <FileText className="w-4 h-4" />
              <span>2. Kassensystem &amp; Status</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-slate-950 print:bg-slate-50 p-3 rounded-xl border border-slate-800 print:border-slate-200">
                <span className="text-slate-400 print:text-slate-600 block">Software &amp; Version:</span>
                <strong className="text-white print:text-black">{reportData.softwareName} v{reportData.softwareVersion}</strong>
              </div>
              <div className="bg-slate-950 print:bg-slate-50 p-3 rounded-xl border border-slate-800 print:border-slate-200">
                <span className="text-slate-400 print:text-slate-600 block">Systemtyp:</span>
                <strong className="text-white print:text-black">{reportData.systemType}</strong>
              </div>
              <div className="bg-slate-950 print:bg-slate-50 p-3 rounded-xl border border-slate-800 print:border-slate-200">
                <span className="text-slate-400 print:text-slate-600 block">TSE-Status:</span>
                <strong className="text-amber-300 print:text-black">{reportData.tseStatus}</strong>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-blue-400 print:text-blue-800 flex items-center gap-2 border-b border-slate-800 print:border-slate-200 pb-1.5">
              <Smartphone className="w-4 h-4" />
              <span>3. Registrierte Endgeräte ({reportData.deviceCount})</span>
            </h3>

            {/* Mobile Cards (<md) */}
            <div className="md:hidden print:hidden space-y-2">
              {devices.length === 0 ? (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400 text-center">
                  1 Hauptkassen-Terminal (Server) aktiv
                </div>
              ) : (
                devices.map((d) => (
                  <div key={d.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1">
                    <div className="flex justify-between font-bold text-white">
                      <span>{d.name}</span>
                      <span className="text-blue-300">{d.role}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {d.ipAddress || 'Lokal'} · {d.id}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop & Print Table */}
            <div className="hidden md:block print:block border border-slate-800 print:border-slate-200 rounded-2xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 print:bg-slate-100 text-slate-400 print:text-slate-600 border-b border-slate-800 print:border-slate-200">
                  <tr>
                    <th className="p-2.5">Gerätename</th>
                    <th className="p-2.5">Rolle</th>
                    <th className="p-2.5">Geräte-ID</th>
                    <th className="p-2.5">Netzwerk-IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 print:divide-slate-200">
                  {devices.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-3 text-center text-slate-500">
                        1 Hauptkassen-Terminal (Server) aktiv
                      </td>
                    </tr>
                  ) : (
                    devices.map((d) => (
                      <tr key={d.id}>
                        <td className="p-2.5 font-bold text-white print:text-black">{d.name}</td>
                        <td className="p-2.5 text-slate-300 print:text-slate-700">{d.role}</td>
                        <td className="p-2.5 font-mono text-[11px] text-slate-400 print:text-slate-600">{d.id}</td>
                        <td className="p-2.5 font-mono text-slate-400 print:text-slate-600">{d.ipAddress || 'Lokal'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
