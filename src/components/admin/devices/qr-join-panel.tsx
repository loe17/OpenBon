'use client';

import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Smartphone,
  CreditCard,
  ChefHat,
  Printer,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  Globe,
  Lock,
  FileDown,
  Utensils,
  LayoutGrid,
} from 'lucide-react';
import { triggerHapticFeedback } from '@/lib/socket-client';
import type { LucideIcon } from 'lucide-react';
import { useToast } from '@/components/ui/toast';

interface NetworkInfo {
  localIp?: string;
  ip?: string;
  localDomainUrl?: string;
  ipBaseUrl?: string;
  baseUrl?: string;
  httpsBaseUrl?: string;
  httpsDomainUrl?: string;
}

interface StationQR {
  id: string;
  title: string;
  role: string;
  path: string;
  description: string;
  pinLabel: string;
  isPublic?: boolean;
  icon: LucideIcon;
  qrDataUrl?: string;
  fullUrl?: string;
}

const BASE_STATIONS: StationQR[] = [
  {
    id: 'waiter',
    title: 'Bedienung (Kellner-Station)',
    role: 'WAITER',
    path: '/waiter',
    description: 'Tischplan, mobile Bestellaufnahme, Sonderwünsche und Rechnungs-Splitting',
    pinLabel: 'Kellner-PIN erforderlich',
    icon: Smartphone,
  },
  {
    id: 'pos',
    title: 'Bonkasse (Theken-Express)',
    role: 'POS_CASHIER',
    path: '/pos',
    description: 'Direktverkauf, Bar-Passend-Checkout, Abholnummern & Kassenlade',
    pinLabel: 'Kassen-PIN erforderlich',
    icon: CreditCard,
  },
  {
    id: 'kitchen',
    title: 'Küchenmonitor (KDS)',
    role: 'KITCHEN',
    path: '/kitchen',
    description: 'Echtzeit-Auftragsanzeige mit Wartezeit-Ampel und Fertigmeldung',
    pinLabel: 'Küchen-PIN erforderlich',
    icon: ChefHat,
  },
  {
    id: 'guest',
    title: 'Gäste-Tischbestellung (QR)',
    role: 'GUEST',
    path: '/guest/table/1',
    description: 'Gäste scannen den Tisch-QR-Code und bestellen direkt vom eigenen Smartphone',
    pinLabel: 'Kein PIN (Öffentlich)',
    isPublic: true,
    icon: Utensils,
  },
  {
    id: 'kiosk',
    title: 'SB-Bestellkiosk (Terminal)',
    role: 'KIOSK',
    path: '/kiosk',
    description: 'Selbstbedienungs-Terminal für 15"–27" Touchscreens (Hoch- & Querformat)',
    pinLabel: 'Kein PIN (Öffentlich)',
    isPublic: true,
    icon: LayoutGrid,
  },
  {
    id: 'card-terminal',
    title: 'Bezahl-Smartphone (SoftPOS)',
    role: 'POS_CASHIER',
    path: '/pos/card-terminal',
    description: 'NFC-Smartphone als separates Kartenterminal für VR Pay:Me / S-POS',
    pinLabel: 'Kassen-PIN erforderlich',
    icon: Smartphone,
  },
  {
    id: 'admin',
    title: 'Admin Leitstand',
    role: 'ADMIN',
    path: '/admin/dashboard',
    description: 'Zentrale Verwaltung, Artikel, Berichte, Drucker und Einstellungen',
    pinLabel: 'Admin-PIN erforderlich',
    icon: ShieldCheck,
  },
  {
    id: 'printer',
    title: 'Virtueller Drucker-Monitor',
    role: 'ADMIN',
    path: '/admin/virtual-printer',
    description: 'Live-Vorschau aller ESC/POS-Thermobelege im Browser',
    pinLabel: 'Admin-PIN erforderlich',
    icon: Printer,
  },
];

export function QrJoinPanel() {
  const { success, error, warning } = useToast();
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [printers, setPrinters] = useState<Array<{ id: string; name: string; isVirtual?: boolean }>>([]);
  const [selectedPrinterId, setSelectedPrinterId] = useState('');
  const [useDomainUrl, setUseDomainUrl] = useState(false);
  const [useHttps, setUseHttps] = useState(false);
  const [stations, setStations] = useState<StationQR[]>(BASE_STATIONS);

  const fetchNetworkAndGenerate = async (preferDomain = useDomainUrl, preferHttps = useHttps) => {
    try {
      const [ipRes, prnRes] = await Promise.all([
        fetch('/api/network-ip'),
        fetch('/api/printers'),
      ]);
      const ipData = (await ipRes.json()) as NetworkInfo;
      const prnData = await prnRes.json();

      setNetworkInfo(ipData);
      if (Array.isArray(prnData)) {
        setPrinters(prnData);
        if (prnData.length > 0 && !selectedPrinterId) setSelectedPrinterId(prnData[0].id);
      }

      let baseUrl = '';
      if (preferHttps) {
        baseUrl = preferDomain
          ? ipData.httpsDomainUrl || 'https://openbon.local:3443'
          : ipData.httpsBaseUrl || `https://${ipData.ip || ipData.localIp || '127.0.0.1'}:3443`;
      } else {
        baseUrl = preferDomain
          ? ipData.localDomainUrl || 'http://openbon.local:3000'
          : ipData.ipBaseUrl || ipData.baseUrl || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000');
      }

      const generated = await Promise.all(
        BASE_STATIONS.map(async (s) => {
          const targetUrl = `${baseUrl}${s.path}`;
          const qrDataUrl = await QRCode.toDataURL(targetUrl, {
            width: 300,
            margin: 1.5,
            color: { dark: '#000000', light: '#ffffff' },
          });
          return { ...s, qrDataUrl, fullUrl: targetUrl };
        })
      );

      setStations(generated);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    void fetchNetworkAndGenerate(useDomainUrl, useHttps);
  }, [useDomainUrl, useHttps]);

  const handleCopy = async (text: string, id: string) => {
    triggerHapticFeedback();
    let copied = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {}
    }
    if (!copied && typeof document !== 'undefined') {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {}
    }
    setCopiedId(id);
    success('Link in Zwischenablage kopiert!');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handlePrintQrTicket = async (station: StationQR) => {
    if (!selectedPrinterId) {
      warning('Bitte wähle zuerst einen Drucker aus.');
      return;
    }

    try {
      const res = await fetch('/api/printers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'PRINT_STATION_TICKET',
          printerId: selectedPrinterId,
          title: station.title,
          role: station.role,
          description: station.description,
          url: station.fullUrl,
          pin: station.pinLabel,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        success(`Beitritts-Bon für "${station.title}" gedruckt!`);
      } else {
        error(`Druckfehler: ${data.error || 'Unbekannt'}`);
      }
    } catch {
      error('Verbindungsfehler zum Drucker');
    }
  };

  return (
    <div className="space-y-5">
      {/* Domain / IP / HTTPS Toggle Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-md print:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 bg-slate-800 rounded-xl text-blue-400 shrink-0">
            {useHttps ? <Lock className="w-5 h-5 text-emerald-400" /> : <Globe className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-300">Netzwerk-Adresse</div>
            <div className="text-xs text-white font-mono font-bold truncate">
              {useHttps
                ? useDomainUrl
                  ? networkInfo?.httpsDomainUrl || 'https://openbon.local:3443'
                  : networkInfo?.httpsBaseUrl || 'https://...:3443'
                : useDomainUrl
                ? networkInfo?.localDomainUrl || 'http://openbon.local:3000'
                : networkInfo?.ipBaseUrl || 'http://...:3000'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setUseHttps(false)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition ${
                !useHttps ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              HTTP
            </button>
            <button
              type="button"
              onClick={() => setUseHttps(true)}
              className={`min-h-[36px] flex items-center gap-1 px-3 rounded-lg text-xs font-bold transition ${
                useHttps ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Lock className="w-3 h-3" />
              <span>HTTPS</span>
            </button>
          </div>

          <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setUseDomainUrl(false)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition ${
                !useDomainUrl ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              IP ({networkInfo?.localIp || networkInfo?.ip || 'LAN'})
            </button>
            <button
              type="button"
              onClick={() => setUseDomainUrl(true)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition ${
                useDomainUrl ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              openbon.local
            </button>
          </div>

          {printers.length > 0 && (
            <select
              value={selectedPrinterId}
              onChange={(e) => setSelectedPrinterId(e.target.value)}
              className="min-h-[42px] bg-slate-950 border border-slate-700 rounded-xl px-3 text-xs text-slate-200"
              aria-label="Bondrucker für QR-Bons"
            >
              {printers.map((p) => (
                <option key={p.id} value={p.id}>
                  Drucker: {p.name} {p.isVirtual ? '(Virtuell)' : ''}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[42px] flex items-center gap-1.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition"
          >
            <FileDown className="w-4 h-4" />
            <span>Drucken / PDF</span>
          </button>
        </div>
      </div>

      {useHttps && (
        <div className="bg-amber-950/40 border border-amber-800/60 rounded-2xl p-4 text-xs text-amber-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 print:hidden">
          <div className="leading-relaxed">
            <strong>Hinweis für HTTPS im Fest-WLAN:</strong> Beim ersten Öffnen im Browser auf „Erweitert → Weiter“
            tippen oder einmalig das lokale Zertifikat installieren.
          </div>
          <a
            href="/api/system/cert"
            download="openbon-ca.crt"
            className="shrink-0 min-h-[40px] flex items-center gap-2 px-3.5 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold"
          >
            <FileDown className="w-4 h-4" />
            <span>Zertifikat (.crt)</span>
          </a>
        </div>
      )}

      {/* Grid of Station QR Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {stations.map((station) => {
          const Icon = station.icon;
          return (
            <div
              key={station.id}
              className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-5 flex flex-col items-center text-center shadow-lg"
            >
              <div className="flex items-center gap-2 mb-1.5">
                <div className="p-2 bg-blue-950 text-blue-400 rounded-xl border border-blue-800">
                  <Icon className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-sm sm:text-base text-white">{station.title}</h3>
              </div>

              <p className="text-xs text-slate-400 mb-3 min-h-[32px]">{station.description}</p>

              <div className="w-full bg-slate-950 border border-slate-800 rounded-xl py-1.5 px-3 mb-3 flex items-center justify-between text-xs">
                <span className="text-slate-400 flex items-center gap-1 font-semibold">
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Zugang:</span>
                </span>
                <span className={`font-bold ${station.isPublic ? 'text-emerald-400' : 'text-amber-300'}`}>
                  {station.pinLabel}
                </span>
              </div>

              <div className="bg-white p-2.5 rounded-2xl shadow-inner mb-3 flex items-center justify-center">
                {station.qrDataUrl ? (
                  <img
                    src={station.qrDataUrl}
                    alt={`QR Code ${station.title}`}
                    className="w-40 h-40 object-contain"
                  />
                ) : (
                  <div className="w-40 h-40 flex items-center justify-center text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin" />
                  </div>
                )}
              </div>

              <div className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 mb-3 flex items-center justify-between gap-2 text-left">
                <span className="text-[11px] font-mono text-slate-300 truncate">{station.fullUrl}</span>
                <button
                  type="button"
                  onClick={() => handleCopy(station.fullUrl || '', station.id)}
                  className="p-1.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-slate-300 shrink-0"
                  title="URL kopieren"
                >
                  {copiedId === station.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              <div className="w-full grid grid-cols-2 gap-2 mt-auto print:hidden">
                <a
                  href={station.fullUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[42px] px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border border-slate-700"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Öffnen</span>
                </a>
                <button
                  type="button"
                  onClick={() => handlePrintQrTicket(station)}
                  className="min-h-[42px] px-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Bon drucken</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
