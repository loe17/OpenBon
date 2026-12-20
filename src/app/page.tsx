'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Smartphone,
  CreditCard,
  ChefHat,
  Printer,
  ShieldCheck,
  Wifi,
  Activity,
  Lock,
  Terminal,
  RefreshCw,
  Tag,
} from 'lucide-react';
import { useSocket } from '@/components/providers/socket-provider';
import PinModal from '@/components/auth/pin-modal';
import { APP_VERSION } from '@/lib/version';
import type { EventConfigDTO } from '@/types/domain';

export default function HomePage() {
  const router = useRouter();
  const { isConnected } = useSocket();
  const [config, setConfig] = useState<EventConfigDTO | null>(null);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const [pendingRole, setPendingRole] = useState<string>('ADMIN');
  const [pinStationType, setPinStationType] = useState<'ADMIN' | 'POS' | 'KITCHEN' | 'WAITER'>('ADMIN');
  const [gate, setGate] = useState<'checking' | 'locked' | 'open'>('checking');

  useEffect(() => {
    let cancelled = false;

    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const receiptCode = sp.get('code') || sp.get('ebon');
      if (receiptCode) {
        router.replace(`/receipt/${encodeURIComponent(receiptCode)}`);
        return;
      }
    }

    const evaluateGate = async (cfg: EventConfigDTO | null) => {
      const lockWanted = cfg?.lockStartScreen !== false;
      if (!lockWanted) {
        if (!cancelled) setGate('open');
        return;
      }
      try {
        const res = await fetch('/api/auth/session', { cache: 'no-store' });
        const data = res.ok ? await res.json() : null;
        if (cancelled) return;
        if (data?.authenticated) {
          setGate('open');
        } else {
          setGate('locked');
          const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
          const authReq = searchParams?.get('auth_required');
          const returnTo = searchParams?.get('returnTo');

          if (authReq === 'admin') {
            setPinStationType('ADMIN');
            setPendingRole('ADMIN');
            setPendingPath(returnTo && returnTo.startsWith('/admin') ? returnTo : '/admin/dashboard');
            setShowPinModal(true);
            return;
          }

          const remembered = localStorage.getItem('openbon_last_station');
          if (remembered === 'ADMIN' || remembered === 'POS' || remembered === 'KITCHEN' || remembered === 'WAITER') {
            setPinStationType(remembered);
            setPendingRole(remembered === 'POS' ? 'POS_CASHIER' : remembered);
            setPendingPath(
              remembered === 'POS'
                ? '/pos'
                : remembered === 'KITCHEN'
                ? '/kitchen'
                : remembered === 'ADMIN'
                ? '/admin/dashboard'
                : '/waiter'
            );
            setShowPinModal(true);
          }
        }
      } catch {
        if (!cancelled) setGate('open');
      }
    };

    fetch('/api/config/public')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const cfg = d && !d.error ? d : null;
        if (cfg && !cancelled) {
          setConfig(cfg);
          if (cfg.needsSetup === true) {
            router.push('/setup');
            return;
          }
        }
        return evaluateGate(cfg);
      })
      .catch(() => evaluateGate(null));

    return () => {
      cancelled = true;
    };
  }, [router]);

  const selectRole = (role: string, targetPath: string) => {
    // Kiosk startet direkt als eigenständiges Selbstbedienungs-Terminal (ohne Admin-PIN-Hürde)
    if (role === 'KIOSK') {
      router.push(targetPath);
      return;
    }

    setPendingRole(role);
    setPendingPath(targetPath);
    if (role === 'ADMIN') {
      const isAuthed = sessionStorage.getItem('admin_pin_verified') === 'true';
      if (isAuthed) {
        localStorage.setItem('pos_user_role', 'ADMIN');
        router.push(targetPath);
        return;
      }
      setPinStationType('ADMIN');
    } else if (role === 'POS_CASHIER') {
      setPinStationType('POS');
    } else if (role === 'KITCHEN') {
      setPinStationType('KITCHEN');
    } else {
      setPinStationType('WAITER');
    }
    setShowPinModal(true);
  };

  const handlePinSuccess = () => {
    if (pendingRole === 'ADMIN') {
      sessionStorage.setItem('admin_pin_verified', 'true');
    }
    setShowPinModal(false);
    localStorage.setItem('pos_user_role', pendingRole);
    localStorage.setItem('openbon_last_station', pinStationType);
    setGate('open');
    if (pendingPath) {
      router.push(pendingPath);
    }
    setPendingPath(null);
  };

  if (gate === 'checking') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-400 p-6">
        <RefreshCw className="w-6 h-6 animate-spin" />
        <span className="text-sm font-bold">Anmeldung wird geprüft …</span>
      </div>
    );
  }

  if (gate === 'locked') {
    const STATIONS: {
      key: 'WAITER' | 'POS' | 'KITCHEN' | 'ADMIN';
      role: string;
      path: string;
      label: string;
      icon: typeof Smartphone;
    }[] = [
      { key: 'WAITER', role: 'WAITER', path: '/waiter', label: 'Bedienung', icon: Smartphone },
      { key: 'POS', role: 'POS_CASHIER', path: '/pos', label: 'Bonkasse', icon: CreditCard },
      { key: 'KITCHEN', role: 'KITCHEN', path: '/kitchen', label: 'Küche', icon: ChefHat },
      { key: 'ADMIN', role: 'ADMIN', path: '/admin/dashboard', label: 'Verwaltung', icon: ShieldCheck },
    ];

    return (
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col safe-bottom">
        <div className="my-auto mx-auto flex flex-col items-center w-full max-w-lg">
          <div className="w-16 h-16 rounded-3xl bg-slate-900 border border-slate-800 flex items-center justify-center text-amber-400 mb-4 shadow-xl">
            <Lock className="w-8 h-8" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white text-center mb-2">
            {config?.name || 'OpenBon Kassensystem'}
          </h1>
          <p className="text-sm text-slate-400 text-center mb-6 font-medium">
            Bitte an einer Station anmelden. Ohne PIN ist keine Kasse bedienbar.
          </p>

          <div className="grid grid-cols-2 gap-3 w-full">
            {STATIONS.map((st) => {
              const Icon = st.icon;
              return (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => {
                    setPinStationType(st.key);
                    setPendingRole(st.role);
                    setPendingPath(st.path);
                    setShowPinModal(true);
                  }}
                  className="min-h-[88px] flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-900 hover:border-blue-500 hover:bg-slate-800 text-slate-200 font-bold transition active:scale-95 touch-manipulation"
                >
                  <Icon className="w-6 h-6 text-blue-400" />
                  <span className="text-sm">{st.label}</span>
                </button>
              );
            })}
          </div>

          <p className="mt-6 text-[11px] text-slate-500 text-center">
            Die Startbildschirm-Sperre lässt sich unter Einstellungen → Allgemein umschalten.
          </p>
        </div>

        <PinModal
          isOpen={showPinModal}
          title={
            pinStationType === 'ADMIN'
              ? 'Administrator-PIN eingeben'
              : pinStationType === 'POS'
              ? 'Bonkassen-PIN eingeben'
              : pinStationType === 'KITCHEN'
              ? 'Küchen-PIN eingeben'
              : 'Bedienungs-PIN eingeben'
          }
          stationType={pinStationType}
          onClose={() => setShowPinModal(false)}
          onCancel={() => setShowPinModal(false)}
          onSuccess={handlePinSuccess}
        />
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 flex flex-col safe-bottom">
      <div className="my-auto mx-auto w-full max-w-5xl flex flex-col items-center">
        {/* Header */}
        <div className="text-center mb-6 sm:mb-8">
          <h1 className="text-2xl sm:text-4xl lg:text-5xl font-black tracking-tight text-white mb-2">
            {config?.name || 'OpenBon Kassensystem'}
          </h1>
          <p className="text-slate-400 text-xs sm:text-base max-w-xl mx-auto font-medium">
            Vereins- und Festkasse · Wähle deine Station:
          </p>
        </div>

        {/* 6 harmonische Stationskarten (kein einsamer 7. Nachzügler) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5 w-full mb-6 sm:mb-8">
          {/* 1: Bedienung */}
          <button
            type="button"
            onClick={() => selectRole('WAITER', '/waiter')}
            className="pos-touch-btn flex flex-col text-left p-5 rounded-3xl bg-slate-900 border border-slate-700 hover:border-blue-500 shadow-lg transition-all group min-h-[180px] sm:min-h-[205px] justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-blue-600 flex items-center justify-center text-white mb-3.5 group-hover:scale-105 transition-transform shadow">
                <Smartphone className="w-6 h-6" />
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white mb-1 group-hover:text-blue-400 transition-colors">
                Bedienung / Service
              </h2>
              <p className="text-slate-400 text-xs sm:text-sm leading-relaxed">
                Tischübersicht, mobile Bestellaufnahme, Sonderwünsche, Splitting und Rückpfand.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs font-bold text-blue-400 w-full">
              <span>Station öffnen →</span>
              <span className="bg-blue-950 px-2.5 py-1 rounded-lg border border-blue-800 text-[11px]">5&quot;–13&quot; PWA</span>
            </div>
          </button>

          {/* 2: Bonkasse */}
          <button
            type="button"
            onClick={() => selectRole('POS_CASHIER', '/pos')}
            className="pos-touch-btn flex flex-col text-left p-5 rounded-3xl bg-slate-900 border border-slate-700 hover:border-emerald-500 shadow-lg transition-all group min-h-[180px] sm:min-h-[205px] justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-emerald-600 flex items-center justify-center text-white mb-3.5 group-hover:scale-105 transition-transform shadow">
                <CreditCard className="w-6 h-6" />
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white mb-1 group-hover:text-emerald-400 transition-colors">
                Bonkasse / Theke
              </h2>
              <p className="text-slate-400 text-xs sm:text-sm leading-relaxed">
                Schnellkasse mit 1-Tap-Barzahlung, Wertmarken, Kassenlade und Kartenterminal.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs font-bold text-emerald-400 w-full">
              <span>Kasse starten →</span>
              <span className="bg-emerald-950 px-2.5 py-1 rounded-lg border border-emerald-800 text-[11px]">Express</span>
            </div>
          </button>

          {/* 3: Küche */}
          <button
            type="button"
            onClick={() => selectRole('KITCHEN', '/kitchen')}
            className="pos-touch-btn flex flex-col text-left p-5 rounded-3xl bg-slate-900 border border-slate-700 hover:border-amber-500 shadow-lg transition-all group min-h-[180px] sm:min-h-[205px] justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-amber-600 flex items-center justify-center text-white mb-3.5 group-hover:scale-105 transition-transform shadow">
                <ChefHat className="w-6 h-6" />
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white mb-1 group-hover:text-amber-400 transition-colors">
                Küchenmonitor (KDS)
              </h2>
              <p className="text-slate-400 text-xs sm:text-sm leading-relaxed">
                Echtzeit-Aufträge in Tisch- oder FIFO-Ansicht mit Wartezeit-Ampel und Gong.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs font-bold text-amber-400 w-full">
              <span>KDS öffnen →</span>
              <span className="bg-amber-950 px-2.5 py-1 rounded-lg border border-amber-800 text-[11px]">Live Screen</span>
            </div>
          </button>

          {/* 4: SB-Terminal */}
          <button
            type="button"
            onClick={() => selectRole('KIOSK', '/kiosk')}
            className="pos-touch-btn flex flex-col text-left p-5 rounded-3xl bg-slate-900 border border-slate-700 hover:border-cyan-500 shadow-lg transition-all group min-h-[180px] sm:min-h-[205px] justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-cyan-600 flex items-center justify-center text-white mb-3.5 group-hover:scale-105 transition-transform shadow">
                <Terminal className="w-6 h-6" />
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white mb-1 group-hover:text-cyan-400 transition-colors">
                SB-Terminal (Kiosk)
              </h2>
              <p className="text-slate-400 text-xs sm:text-sm leading-relaxed">
                Selbstbedienung für 15&quot;–27&quot; Stelen &amp; Theken mit Kartenzahlung und Abholnummer.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs font-bold text-cyan-400 w-full">
              <span>Kiosk starten →</span>
              <span className="bg-cyan-950 px-2.5 py-1 rounded-lg border border-cyan-800 text-[11px]">15&quot;–27&quot;</span>
            </div>
          </button>

          {/* 5: Admin */}
          <button
            type="button"
            onClick={() => selectRole('ADMIN', '/admin/dashboard')}
            className="pos-touch-btn flex flex-col text-left p-5 rounded-3xl bg-slate-900 border border-slate-700 hover:border-purple-500 shadow-lg transition-all group min-h-[180px] sm:min-h-[205px] justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-purple-600 flex items-center justify-center text-white mb-3.5 group-hover:scale-105 transition-transform shadow">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white mb-1 group-hover:text-purple-400 transition-colors flex items-center gap-2">
                <span>Admin Leitstand</span>
                <Lock className="w-4 h-4 text-purple-400" />
              </h2>
              <p className="text-slate-400 text-xs sm:text-sm leading-relaxed">
                Sortiment, Tischplan, Drucker, QR-Beitritt, Z-Bon, DATEV und Datensicherung.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs font-bold text-purple-400 w-full">
              <span>Verwaltung (PIN) →</span>
              <span className="bg-purple-950 px-2.5 py-1 rounded-lg border border-purple-800 text-[11px]">Admin</span>
            </div>
          </button>

          {/* 6: Drucker-Monitor */}
          <button
            type="button"
            onClick={() => selectRole('ADMIN', '/admin/virtual-printer')}
            className="pos-touch-btn flex flex-col text-left p-5 rounded-3xl bg-slate-900 border border-slate-700 hover:border-rose-500 shadow-lg transition-all group min-h-[180px] sm:min-h-[205px] justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-rose-600 flex items-center justify-center text-white mb-3.5 group-hover:scale-105 transition-transform shadow">
                <Printer className="w-6 h-6" />
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white mb-1 group-hover:text-rose-400 transition-colors">
                Drucker-Monitor
              </h2>
              <p className="text-slate-400 text-xs sm:text-sm leading-relaxed">
                Live-Vorschau aller gedruckten Küchen-, Ausschank- und Kassenbons im Browser.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs font-bold text-rose-400 w-full">
              <span>Vorschau öffnen →</span>
              <span className="bg-rose-950 px-2.5 py-1 rounded-lg border border-rose-800 text-[11px]">ESC/POS</span>
            </div>
          </button>
        </div>

        {/* System Status Footer Pill (ohne HA-Altlast) */}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs font-semibold text-slate-300 bg-slate-900 px-4 py-2.5 rounded-2xl sm:rounded-full border border-slate-700 shadow">
          <span className="flex items-center gap-1.5">
            <Wifi className={`w-4 h-4 ${isConnected ? 'text-emerald-400' : 'text-amber-400'}`} />
            <span>Server: {isConnected ? 'Verbunden' : 'Verbindet…'}</span>
          </span>
          <span className="text-slate-600 hidden sm:inline">•</span>
          <span className="flex items-center gap-1.5">
            <Tag className="w-4 h-4 text-blue-400" />
            <span>OpenBon v{APP_VERSION}</span>
          </span>
          <span className="text-slate-600 hidden sm:inline">•</span>
          <span className="flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-amber-400" />
            <span>Währung: {config?.currency || 'EUR'}</span>
          </span>
        </div>
      </div>

      <PinModal
        isOpen={showPinModal}
        title={
          pinStationType === 'ADMIN'
            ? 'Administrator-PIN eingeben'
            : pinStationType === 'POS'
            ? 'Bonkassen-PIN eingeben'
            : pinStationType === 'KITCHEN'
            ? 'Küchen-PIN eingeben'
            : 'Bedienungs-PIN eingeben'
        }
        stationType={pinStationType}
        onClose={() => setShowPinModal(false)}
        onCancel={() => setShowPinModal(false)}
        onSuccess={handlePinSuccess}
      />
    </div>
  );
}
