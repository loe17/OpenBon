'use client';

import React, { useState } from 'react';
import { KeyRound, ShieldCheck, ShieldAlert, Eye, EyeOff, Download, RefreshCw, CheckCircle2 } from 'lucide-react';
import type { EventConfigDTO } from '@/types/domain';
import { useConfirm } from '@/components/ui/confirm-dialog';

interface SecurityTabProps {
  config: EventConfigDTO;
  onChange: (updates: Partial<EventConfigDTO>) => void;
}

const PIN_FIELDS: Array<{
  key: 'admin' | 'pos' | 'kitchen' | 'waiter';
  field: 'adminPin' | 'posPin' | 'kitchenPin' | 'waiterPin';
  hasField: 'hasAdminPin' | 'hasPosPin' | 'hasKitchenPin' | 'hasWaiterPin';
  label: string;
}> = [
  { key: 'admin', field: 'adminPin', hasField: 'hasAdminPin', label: 'Admin-PIN' },
  { key: 'pos', field: 'posPin', hasField: 'hasPosPin', label: 'Kassen-PIN' },
  { key: 'kitchen', field: 'kitchenPin', hasField: 'hasKitchenPin', label: 'Küchen-PIN' },
  { key: 'waiter', field: 'waiterPin', hasField: 'hasWaiterPin', label: 'Kellner-PIN' },
];

export function SecurityTab({ config, onChange }: SecurityTabProps) {
  const { confirm } = useConfirm();
  const [showPins, setShowPins] = useState<Record<string, boolean>>({});
  const [isRegeneratingCert, setIsRegeneratingCert] = useState(false);
  const [certMessage, setCertMessage] = useState<string | null>(null);

  const toggleShow = (key: string) => {
    setShowPins((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleRegenerateCert = async () => {
    const ok = await confirm({
      title: 'SSL-Zertifikat neu erstellen?',
      message:
        'Erzeugt ein neues selbstsigniertes HTTPS-Zertifikat (365 Tage Gültigkeit) für alle lokalen IP-Adressen. Danach ggf. einmalig auf Tablets neu importieren.',
      confirmText: 'Zertifikat neu erstellen',
      cancelText: 'Abbrechen',
      variant: 'warning',
    });
    if (!ok) return;

    setIsRegeneratingCert(true);
    setCertMessage(null);
    try {
      const res = await fetch('/api/system/cert', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Fehler beim Erstellen des Zertifikats');
      setCertMessage('Neues SSL-Zertifikat erfolgreich erstellt (365 Tage gültig).');
    } catch (e: unknown) {
      setCertMessage(`Fehler: ${e instanceof Error ? e.message : 'Unbekannter Fehler'}`);
    } finally {
      setIsRegeneratingCert(false);
    }
  };

  const allShown = PIN_FIELDS.every((p) => showPins[p.key]);

  return (
    <div className="space-y-6">
      {/* Stations-PINs */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <KeyRound className="w-5 h-5 text-amber-400" />
            <h3 className="font-bold text-base text-white">Stations- &amp; Mitarbeiter-PINs</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowPins({
                admin: !allShown,
                pos: !allShown,
                kitchen: !allShown,
                waiter: !allShown,
              });
            }}
            className="flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300 transition"
          >
            {allShown ? (
              <>
                <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                <span>Alle verbergen</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 text-amber-400" />
                <span>Alle anzeigen</span>
              </>
            )}
          </button>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          PINs werden mit PBKDF2-SHA512 gehasht gespeichert und niemals im Klartext zurückgegeben. Zum Ändern
          eine neue <strong className="text-slate-200">6- bis 12-stellige Ziffernfolge</strong> eingeben und speichern; leere Felder behalten den bisherigen PIN bei.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {PIN_FIELDS.map(({ key, field, hasField, label }) => {
            const isSet = Boolean(config[hasField]);
            const currentVal = config[field] || '';
            const tooShort = currentVal.length > 0 && currentVal.length < 6;
            return (
              <div key={key} className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <span>{label}</span>
                    {isSet && (
                      <span title="PIN gesetzt">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      </span>
                    )}
                  </label>
                  <button
                    type="button"
                    onClick={() => toggleShow(key)}
                    className="text-slate-400 hover:text-white p-1"
                    title={showPins[key] ? 'PIN verbergen' : 'PIN anzeigen'}
                  >
                    {showPins[key] ? (
                      <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                <input
                  type={showPins[key] ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={12}
                  value={currentVal}
                  onChange={(e) =>
                    onChange({ [field]: e.target.value.replace(/\D/g, '') } as Partial<EventConfigDTO>)
                  }
                  className={`w-full min-h-[48px] px-3.5 bg-slate-950 border rounded-xl text-base text-white font-mono text-center focus:outline-none ${
                    tooShort
                      ? 'border-rose-500 focus:border-rose-400'
                      : 'border-slate-700 focus:border-amber-500'
                  }`}
                  placeholder={isSet ? '•••••• (gesetzt)' : '6–12 Ziffern'}
                />
                {tooShort && (
                  <p className="text-[11px] text-rose-400 font-semibold">Mindestens 6 Ziffern erforderlich.</p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Brute-Force & Rate-Limiter Schutz */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
          <ShieldAlert className="w-5 h-5 text-rose-400" />
          <h3 className="font-bold text-base text-white">Brute-Force- &amp; Sitzungsschutz</h3>
        </div>

        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-2">
          <div className="flex items-center gap-2 font-bold text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
            <span>Rate-Limiter &amp; serverseitiger Session-Widerruf aktiv</span>
          </div>
          <p className="text-slate-400 leading-relaxed">
            Nach 5 aufeinanderfolgenden PIN-Fehleingaben sperrt das System Anfragen temporär. Abmeldungen widerrufen
            Sitzungstokens kryptografisch in der Datenbank und trennen aktive Echtzeit-Verbindungen.
          </p>
        </div>
      </div>

      {/* HTTPS & SSL-Verschlüsselung */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h3 className="font-bold text-base text-white">HTTPS &amp; SSL-Zertifikat (Festzelt-WLAN)</h3>
          </div>
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            Port 3443
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-3">
          <p className="text-slate-300 leading-relaxed">
            OpenBon verschlüsselt Verbindungen im lokalen Netz über Port <strong className="text-white">3443</strong>{' '}
            (<code className="text-emerald-400 bg-slate-900 px-1.5 py-0.5 rounded">https://[Kassen-IP]:3443</code>).
            Für PWA-Installation auf Android/iOS kannst du das lokale Zertifikat einmalig herunterladen und installieren.
          </p>
          <div className="pt-1 flex flex-wrap items-center gap-3">
            <a
              href="/api/system/cert"
              download="openbon-kasse.crt"
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition shadow-lg shadow-emerald-900/30"
            >
              <Download className="w-4 h-4" />
              <span>Zertifikat herunterladen (.crt)</span>
            </a>

            <button
              type="button"
              onClick={handleRegenerateCert}
              disabled={isRegeneratingCert}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs transition"
            >
              <RefreshCw className={`w-4 h-4 text-emerald-400 ${isRegeneratingCert ? 'animate-spin' : ''}`} />
              <span>{isRegeneratingCert ? 'Generiere...' : 'Zertifikat erneuern (365 Tage)'}</span>
            </button>
          </div>

          {certMessage && (
            <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl text-xs text-emerald-300">
              {certMessage}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
