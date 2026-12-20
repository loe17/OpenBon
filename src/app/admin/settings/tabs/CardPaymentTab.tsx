'use client';

import React, { useState } from 'react';
import {
  CreditCard,
  Smartphone,
  Server,
  CheckCircle2,
  AlertTriangle,
  Link2,
  Wifi,
  Receipt,
  RefreshCw,
} from 'lucide-react';
import type { EventConfigDTO } from '@/types/domain';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';

interface CardPaymentTabProps {
  config: EventConfigDTO;
  onChange: (updates: Partial<EventConfigDTO>) => void;
}

function filled(value?: string | null): boolean {
  return Boolean(value && String(value).trim() !== '');
}

function StatusBadge({ enabled, configured }: { enabled: boolean; configured: boolean }) {
  if (!enabled) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400 bg-slate-950 border border-slate-700 px-2.5 py-0.5 rounded-full">
        Deaktiviert
      </span>
    );
  }
  if (!configured) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300 bg-amber-950/60 border border-amber-800 px-2.5 py-0.5 rounded-full">
        <AlertTriangle className="w-3 h-3" />
        Aktiviert (Eingabe fehlt)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300 bg-emerald-950/60 border border-emerald-800 px-2.5 py-0.5 rounded-full">
      <CheckCircle2 className="w-3 h-3" />
      An der Kasse aktiv
    </span>
  );
}

export function CardPaymentTab({ config, onChange }: CardPaymentTabProps) {
  const { success, error, warning } = useToast();
  const { confirm } = useConfirm();
  const [probingZvt, setProbingZvt] = useState(false);
  const [runningEod, setRunningEod] = useState(false);

  const sumupConfigured = filled(config.sumupMerchantCode) || filled(config.sumupAppId);
  const vrPayConfigured = filled(config.vrPayTerminalId);
  const sparkasseConfigured = filled(config.sparkasseMerchantId);
  const zvtConfigured = filled(config.zvtHost);

  const sumupActive = Boolean(config.cardSumupEnabled && sumupConfigured);
  const vrPayActive = Boolean(config.cardVrPayEnabled && vrPayConfigured);
  const sparkasseActive = Boolean(config.cardSparkasseEnabled && sparkasseConfigured);
  const zvtActive = Boolean(config.cardZvtEnabled && zvtConfigured);

  const anyActive = sumupActive || vrPayActive || sparkasseActive || zvtActive;

  const inputClass =
    'w-full min-h-[48px] px-3.5 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white font-mono focus:border-blue-500';

  const handleProbeZvt = async () => {
    setProbingZvt(true);
    try {
      const res = await fetch('/api/payments/card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ probeOnly: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.reachable) {
        success(`ZVT-Terminal (${data.host}:${data.port}) ist im Netzwerk erreichbar!`);
      } else {
        warning(data.error || `Terminal unter ${data.host || config.zvtHost}:${data.port || config.zvtPort || 20007} antwortet nicht.`);
      }
    } catch {
      error('Netzwerkfehler beim ZVT-Verbindungstest.');
    } finally {
      setProbingZvt(false);
    }
  };

  const handleZvtEndOfDay = async () => {
    const ok = await confirm({
      title: 'ZVT-Kassenschnitt (06 50) auslösen?',
      message:
        'Löst am konfigurierten EC-Terminal den offiziellen Tagesabschluss (Kassenschnitt) aus und übermittelt alle offenen Kartentransaktionen an die Bank. Erst am Veranstaltungsende ausführen!',
      confirmText: 'Kassenschnitt jetzt senden',
      cancelText: 'Abbrechen',
      variant: 'warning',
    });
    if (!ok) return;

    setRunningEod(true);
    try {
      const res = await fetch('/api/payments/zvt/end-of-day', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        success(`Kassenschnitt am Terminal (${data.terminalId}) erfolgreich abgeschlossen!`);
      } else {
        error(data.error || 'ZVT-Kassenschnitt fehlgeschlagen.');
      }
    } catch {
      error('Netzwerkfehler beim Auslösen des Kassenschnitts.');
    } finally {
      setRunningEod(false);
    }
  };

  return (
    <div className="space-y-6">
      {!anyActive && (
        <div className="flex items-start gap-3 bg-slate-900 border border-slate-800 text-slate-300 rounded-2xl p-4">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-slate-400" />
          <div className="text-sm">
            <div className="font-bold text-white">Zurzeit ist an der Kasse nur Barzahlung möglich.</div>
            <p className="text-xs text-slate-400 mt-0.5">
              Kartenzahlung wird an Bonkasse, Bedienung und SB-Kiosk erst angeboten, sobald mindestens einer
              der 4 unterstützten Anbieter aktiviert und konfiguriert ist.
            </p>
          </div>
        </div>
      )}

      {/* 1. ZVT-over-IP (EC-Terminal im LAN/WLAN) */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <Server className="w-5 h-5 text-rose-400 shrink-0" />
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(config.cardZvtEnabled)}
                onChange={(e) => onChange({ cardZvtEnabled: e.target.checked })}
                className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 bg-slate-900 border-slate-700"
              />
              <span className="font-bold text-base text-white">EC-Terminal im Netzwerk (ZVT-over-IP)</span>
            </label>
          </div>
          <StatusBadge enabled={Boolean(config.cardZvtEnabled)} configured={zvtConfigured} />
        </div>
        <p className="text-xs text-slate-400 -mt-1">
          Direkte TCP-Anbindung an stationäre oder mobile LAN/WLAN-Terminals (z. B. Ingenico, Verifone, CCV) über das ZVT-Protokoll.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-slate-300 mb-1">
              IP-Adresse des Terminals
            </label>
            <input
              type="text"
              value={config.zvtHost || ''}
              onChange={(e) => onChange({ zvtHost: e.target.value })}
              className={inputClass}
              placeholder="z. B. 192.168.1.50"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1">TCP-Port</label>
            <input
              type="number"
              value={config.zvtPort ?? 20007}
              onChange={(e) => onChange({ zvtPort: parseInt(e.target.value, 10) || 20007 })}
              className={inputClass}
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-bold text-slate-300 mb-1">
              Terminal-Passwort (6 Ziffern)
              {config.hasZvtPassword && !config.zvtPassword && (
                <span className="ml-2 text-emerald-400 font-normal">(gespeichert – leer lassen zum Beibehalten)</span>
              )}
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={config.zvtPassword || ''}
              onChange={(e) => onChange({ zvtPassword: e.target.value.replace(/\D/g, '') })}
              className={inputClass}
              placeholder={config.hasZvtPassword ? '•••••• (gespeichert)' : '000000 (Werkseinstellung)'}
            />
          </div>
        </div>

        {/* ZVT Actions: Verbindungstest & Kassenschnitt */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            disabled={!zvtConfigured || probingZvt}
            onClick={handleProbeZvt}
            className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-2 disabled:opacity-40 transition active:scale-95"
          >
            {probingZvt ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Wifi className="w-4 h-4 text-emerald-400" />}
            <span>Terminal-Verbindung prüfen</span>
          </button>

          <button
            type="button"
            disabled={!zvtConfigured || runningEod}
            onClick={handleZvtEndOfDay}
            className="min-h-[44px] px-4 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 border border-amber-700/80 text-amber-200 text-xs font-bold flex items-center gap-2 disabled:opacity-40 transition active:scale-95"
          >
            {runningEod ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Receipt className="w-4 h-4 text-amber-400" />}
            <span>Kassenschnitt auslösen (06 50)</span>
          </button>
          <span className="text-[11px] text-slate-500">
            Hinweis: Bitte erst Änderungen speichern, bevor du Verbindung oder Kassenschnitt testest.
          </span>
        </div>
      </div>

      {/* 2. App-to-App Anbieter (SumUp, Volksbank VR Pay:Me, Sparkasse S-POS) */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-5">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
          <Smartphone className="w-5 h-5 text-blue-400" />
          <div>
            <h3 className="font-bold text-base text-white">App-to-App &amp; Smartphone-Terminals</h3>
            <p className="text-xs text-slate-400">
              Öffnet die Händler-App auf dem Gerät oder sendet Beträge an ein separates NFC-Terminal-Smartphone.
            </p>
          </div>
        </div>

        {/* SumUp */}
        <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(config.cardSumupEnabled)}
                onChange={(e) => onChange({ cardSumupEnabled: e.target.checked })}
                className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 bg-slate-900 border-slate-700"
              />
              <span className="font-bold text-sm text-white">SumUp</span>
            </label>
            <StatusBadge enabled={Boolean(config.cardSumupEnabled)} configured={sumupConfigured} />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Händlercode</label>
              <input
                type="text"
                value={config.sumupMerchantCode || ''}
                onChange={(e) => onChange({ sumupMerchantCode: e.target.value })}
                className={inputClass}
                placeholder="z. B. MXXXXXXX"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Affiliate-Key (App-ID)</label>
              <input
                type="text"
                value={config.sumupAppId || ''}
                onChange={(e) => onChange({ sumupAppId: e.target.value })}
                className={inputClass}
                placeholder="aus dem SumUp-Entwicklerbereich"
              />
            </div>
          </div>
        </div>

        {/* Volksbank VR Pay:Me */}
        <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(config.cardVrPayEnabled)}
                onChange={(e) => onChange({ cardVrPayEnabled: e.target.checked })}
                className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 bg-slate-900 border-slate-700"
              />
              <span className="font-bold text-sm text-white">Volksbank / VR Pay:Me (SoftPOS)</span>
            </label>
            <StatusBadge enabled={Boolean(config.cardVrPayEnabled)} configured={vrPayConfigured} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Terminal-ID</label>
              <input
                type="text"
                value={config.vrPayTerminalId || ''}
                onChange={(e) => onChange({ vrPayTerminalId: e.target.value })}
                className={inputClass}
                placeholder="aus der VR-Pay:Me-App (z. B. 12345678)"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                API-Key (optional, serverseitig)
                {config.hasVrPayApiKey && !config.vrPayApiKey && (
                  <span className="ml-1.5 text-emerald-400 font-normal">(gespeichert)</span>
                )}
              </label>
              <input
                type="password"
                value={config.vrPayApiKey || ''}
                onChange={(e) => onChange({ vrPayApiKey: e.target.value })}
                className={inputClass}
                placeholder={config.hasVrPayApiKey ? '•••••••• (gespeichert)' : 'optional'}
              />
            </div>
          </div>

          <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3.5 text-xs text-slate-300 space-y-2 mt-1">
            <div className="font-bold text-white flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-blue-400" />
              <span>NFC-Smartphone als separates Kiosk-Bezahlterminal:</span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              Ein separates Android-Smartphone (mit NFC &amp; VR Pay:Me) kann neben der Theke oder dem SB-Kiosk
              aufgestellt werden und empfängt Zahlungsbeträge automatisch über die Terminal-Ansicht.
            </p>
            <div className="pt-1 flex items-center justify-between flex-wrap gap-2">
              <a
                href="/pos/card-terminal"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg transition text-xs shadow"
              >
                <span>Bezahl-Terminal-Ansicht öffnen</span>
                <span className="text-[10px] opacity-70">↗</span>
              </a>
              <span className="text-[11px] text-slate-400">
                Auch per QR-Code unter „Geräte &amp; QR-Beitritt“ erreichbar.
              </span>
            </div>
          </div>
        </div>

        {/* Sparkasse S-POS */}
        <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(config.cardSparkasseEnabled)}
                onChange={(e) => onChange({ cardSparkasseEnabled: e.target.checked })}
                className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 bg-slate-900 border-slate-700"
              />
              <span className="font-bold text-sm text-white">Sparkasse POS (S-POS)</span>
            </label>
            <StatusBadge enabled={Boolean(config.cardSparkasseEnabled)} configured={sparkasseConfigured} />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1">
              Händler- bzw. Filial-ID (S-POS)
            </label>
            <input
              type="text"
              value={config.sparkasseMerchantId || ''}
              onChange={(e) => onChange({ sparkasseMerchantId: e.target.value })}
              className={inputClass}
              placeholder="aus dem Sparkasse S-POS-Vertrag"
            />
          </div>
        </div>
      </div>

      {/* Rücksprung-Adresse */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-3">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
          <Link2 className="w-5 h-5 text-emerald-400" />
          <h3 className="font-bold text-base text-white">Rücksprung- &amp; E-Bon-Adresse</h3>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-300 mb-1">Basis-URL der Kasse</label>
          <input
            type="text"
            value={config.baseUrl || ''}
            onChange={(e) => onChange({ baseUrl: e.target.value })}
            className={inputClass}
            placeholder="http://openbon.local:3000"
          />
          <p className="text-xs text-slate-500 mt-1">
            Über diese Adresse kehren Händler-Apps (SumUp / VR Pay:Me / S-POS) nach der Zahlung zurück und
            wird der QR-Code des digitalen Belegs erzeugt.
          </p>
        </div>
      </div>

      <div className="flex items-start gap-3 bg-slate-900 border border-slate-800 rounded-2xl p-4 text-slate-400">
        <CreditCard className="w-5 h-5 shrink-0 mt-0.5 text-slate-500" />
        <p className="text-xs leading-relaxed">
          Praxis-Tipp: Teste jede aktivierte Kartenzahlung vor Veranstaltungsbeginn mit 0,01 € und führe am Ende
          des Festes ggf. den ZVT-Kassenschnitt (06 50) durch.
        </p>
      </div>
    </div>
  );
}
