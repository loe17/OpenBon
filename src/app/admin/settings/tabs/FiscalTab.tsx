'use client';

import React from 'react';
import Link from 'next/link';
import { FileSpreadsheet, Percent, Info, ArrowUpRight } from 'lucide-react';
import type { EventConfigDTO } from '@/types/domain';

interface FiscalTabProps {
  config: EventConfigDTO;
  onChange: (updates: Partial<EventConfigDTO>) => void;
}

export function FiscalTab({ config, onChange }: FiscalTabProps) {
  return (
    <div className="space-y-6">
      {/* Mehrwertsteuer */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
          <Percent className="w-5 h-5 text-emerald-400" />
          <h3 className="font-bold text-base text-white">Steuer &amp; Kleinunternehmer-Regelung</h3>
        </div>

        <label
          htmlFor="enableTax"
          className="flex items-center gap-3 p-4 rounded-2xl bg-slate-950 border border-slate-800 cursor-pointer"
        >
          <input
            type="checkbox"
            id="enableTax"
            checked={Boolean(config.enableTax)}
            onChange={(e) => onChange({ enableTax: e.target.checked })}
            className="w-5 h-5 rounded accent-emerald-600 shrink-0"
          />
          <div className="text-xs text-slate-300">
            <strong className="text-white">Mehrwertsteuer auf Bons &amp; Berichten ausweisen (19 % / 7 %)</strong>
            <span className="block text-slate-400 mt-0.5">
              Für nicht umsatzsteuerpflichtige Vereine oder Kleinunternehmer (§ 19 UStG) deaktiviert lassen.
            </span>
          </div>
        </label>
      </div>

      {/* Betriebsart / Vereins- & Festkasse ohne TSE */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <Info className="w-5 h-5 text-blue-400" />
            <h3 className="font-bold text-base text-white">Betriebsmodus: Vereins- &amp; Festkasse</h3>
          </div>
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-500/15 text-blue-300 border border-blue-500/30">
            Ohne zertifizierte TSE
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-2 leading-relaxed">
          <p>
            OpenBon arbeitet in dieser Version bewusst als <strong className="text-white">Vereins- und Festkasse ohne zertifizierte Technische Sicherheitseinrichtung (TSE)</strong>.
          </p>
          <p className="text-slate-400">
            Alle Vorgänge, Stornos, Z-Abschlüsse und Kassenbuch-Bewegungen werden revisionsnah mit lückenlosen
            Belegnummern und Protokoll-Hashkette erfasst und können als DATEV-EXTF oder CSV-Archiv für den
            Kassenwart / Steuerberater exportiert werden. Für dauerhaft gewerbliche Gastronomiebetriebe mit
            TSE-Pflicht ist eine zertifizierte TSE-Anbindung erforderlich.
          </p>
          <div className="pt-1">
            <Link
              href="/admin/fiscal"
              className="inline-flex items-center gap-1.5 text-blue-400 hover:text-blue-300 font-bold"
            >
              <span>Zu DATEV- &amp; Archiv-Exporten wechseln</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* DATEV Kontenrahmen */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
          <FileSpreadsheet className="w-5 h-5 text-purple-400" />
          <h3 className="font-bold text-base text-white">DATEV EXTF Buchungskonten (SKR03)</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1">Berater-Nr.</label>
            <input
              type="text"
              value={config.datevConsultantNumber || ''}
              onChange={(e) => onChange({ datevConsultantNumber: e.target.value })}
              className="w-full min-h-[48px] px-3.5 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white font-mono focus:border-purple-500"
              placeholder="z. B. 1001"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1">Mandanten-Nr.</label>
            <input
              type="text"
              value={config.datevClientNumber || ''}
              onChange={(e) => onChange({ datevClientNumber: e.target.value })}
              className="w-full min-h-[48px] px-3.5 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white font-mono focus:border-purple-500"
              placeholder="z. B. 50020"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1">Kassenkonto</label>
            <input
              type="text"
              value={config.datevCashAccount || '1000'}
              onChange={(e) => onChange({ datevCashAccount: e.target.value })}
              className="w-full min-h-[48px] px-3.5 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white font-mono focus:border-purple-500"
              placeholder="1000"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
