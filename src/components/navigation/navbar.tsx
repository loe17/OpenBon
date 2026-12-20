'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSocket } from '../providers/socket-provider';
import { useTheme, AVAILABLE_THEMES, type Theme } from '../providers/theme-provider';
import FullscreenButton from '../ui/fullscreen-button';
import PinModal from '../auth/pin-modal';
import { APP_VERSION, APP_IS_BETA } from '@/lib/version';
import {
  Menu,
  X,
  Smartphone,
  Utensils,
  CreditCard,
  ChefHat,
  Printer,
  BarChart3,
  Settings,
  MessageSquare,
  ShieldCheck,
  GraduationCap,
  HardDrive,
  Users,
  Grid,
  LayoutDashboard,
  Sun,
  Moon,
  Check,
  Package,
  Wallet,
  BookOpen,
  Coins,
  ChevronDown,
  Activity,
  Clock,
  Globe,
  ShieldAlert,
  LogOut,
  FileSpreadsheet,
  FileText,
  Zap,
} from 'lucide-react';
import { calculateMinBirthdate } from '@/lib/compliance';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  items: NavItem[];
}

/**
 * Konsolidierte Admin-Navigation (11 Hauptpunkte in 4 klaren Gruppen statt 24)
 */
const adminGroups: NavGroup[] = [
  {
    id: 'inventory',
    label: 'Sortiment & Lager',
    icon: Package,
    items: [
      { href: '/admin/products', label: 'Artikel & Speisekarte', icon: Utensils },
      { href: '/admin/inventory', label: 'Warenwirtschaft & Fässer', icon: Package },
    ],
  },
  {
    id: 'finance',
    label: 'Kasse & Finanzen',
    icon: Wallet,
    items: [
      { href: '/admin/reports', label: 'Berichte, Z-Bon & Belege', icon: BarChart3 },
      { href: '/admin/cashbook', label: 'Kassenbuch & Wertmarken', icon: Wallet },
      { href: '/admin/settle', label: 'Personal & Abrechnung', icon: Coins },
      { href: '/admin/fiscal', label: 'Exporte (DATEV & Archiv)', icon: FileSpreadsheet },
    ],
  },
  {
    id: 'hardware',
    label: 'Geräte & Tische',
    icon: Printer,
    items: [
      { href: '/admin/tables', label: 'Tischplan Designer', icon: Grid },
      { href: '/admin/printers', label: 'Drucker & Monitor', icon: Printer },
      { href: '/admin/devices', label: 'Geräte & QR-Beitritt', icon: Users },
    ],
  },
  {
    id: 'system',
    label: 'Leitstand & Einstellungen',
    icon: Settings,
    items: [
      { href: '/admin/dashboard', label: 'Admin Leitstand', icon: LayoutDashboard },
      { href: '/admin/settings', label: 'Einstellungen & Bon-Design', icon: Settings },
    ],
  },
];

const adminSystemTools: NavItem[] = [
  { href: '/admin/backup', label: 'Backup', icon: ShieldCheck },
  { href: '/admin/system-update', label: 'Update', icon: HardDrive },
  { href: '/admin/diagnostics', label: 'Diagnose', icon: Activity },
  { href: '/admin/logs', label: 'Protokoll', icon: FileText },
  { href: '/chat', label: 'Team-Funk', icon: MessageSquare },
  { href: '/admin/docs', label: 'Handbuch', icon: BookOpen },
];

const nonAdminLinks: Record<string, NavItem[]> = {
  WAITER: [
    { href: '/waiter', label: 'Bedienung (Tischübersicht)', icon: Smartphone },
    { href: '/chat', label: 'Team-Funk & Notrufe', icon: MessageSquare },
  ],
  POS_CASHIER: [
    { href: '/pos', label: 'Bonkasse (Thekenverkauf)', icon: CreditCard },
    { href: '/chat', label: 'Team-Funk & Notrufe', icon: MessageSquare },
  ],
  KITCHEN: [
    { href: '/kitchen', label: 'Küchenmonitor', icon: ChefHat },
    { href: '/chat', label: 'Team-Funk & Notrufe', icon: MessageSquare },
  ],
};

function shouldHideNavbar(pathname: string): boolean {
  return (
    pathname.startsWith('/waiter') ||
    pathname.startsWith('/kiosk') ||
    pathname.startsWith('/guest') ||
    pathname.startsWith('/receipt') ||
    pathname.startsWith('/setup')
  );
}

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { isConnected, socket } = useSocket();
  const { theme, setTheme } = useTheme();
  const [isOpen, setIsOpen] = useState(false);
  const [role, setRole] = useState('WAITER');
  const [trainingMode, setTrainingMode] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinTarget, setPinTarget] = useState<'ADMIN' | 'POS' | 'KITCHEN' | 'WAITER'>('ADMIN');
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [isOnline, setIsOnline] = useState(true);
  const [hasUnreadChat, setHasUnreadChat] = useState(false);
  const [posStationName, setPosStationName] = useState('Bonkasse 1');
  const [posLowStock, setPosLowStock] = useState<string | null>(null);
  const [kdsCount, setKdsCount] = useState<number>(0);
  const [serverTimeOffset, setServerTimeOffset] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<Date | null>(null);
  const [isInternetOnline, setIsInternetOnline] = useState<boolean | null>(null);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    inventory: true,
    finance: true,
    hardware: false,
    system: true,
  });

  const themePickerRef = useRef<HTMLDivElement>(null);
  const hidden = shouldHideNavbar(pathname);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setPosStationName(localStorage.getItem('openbon_pos_name') || 'Bonkasse 1');

    const onStationChange = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      setPosStationName(detail || localStorage.getItem('openbon_pos_name') || 'Bonkasse 1');
    };
    const onLowStock = (e: Event) => {
      setPosLowStock((e as CustomEvent<string | null>).detail || null);
    };
    const onKdsCount = (e: Event) => {
      const detail = (e as CustomEvent<number>).detail;
      if (typeof detail === 'number') setKdsCount(detail);
    };
    const onOpenMenu = () => setIsOpen(true);

    window.addEventListener('openbon:pos_station_changed', onStationChange);
    window.addEventListener('openbon:pos_low_stock', onLowStock);
    window.addEventListener('openbon:kds_active_count', onKdsCount);
    window.addEventListener('openbon:open_menu', onOpenMenu);

    return () => {
      window.removeEventListener('openbon:pos_station_changed', onStationChange);
      window.removeEventListener('openbon:pos_low_stock', onLowStock);
      window.removeEventListener('openbon:kds_active_count', onKdsCount);
      window.removeEventListener('openbon:open_menu', onOpenMenu);
    };
  }, []);

  // Theme Popover bei Klick außerhalb schließen
  useEffect(() => {
    if (!showThemePicker) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (themePickerRef.current && !themePickerRef.current.contains(e.target as Node)) {
        setShowThemePicker(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showThemePicker]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  useEffect(() => {
    if (hidden) return;
    const getSessionStart = () => {
      if (typeof window === 'undefined') return 0;
      let sessionStart = Number(sessionStorage.getItem('openbon_session_start') || 0);
      if (!sessionStart) {
        sessionStart = Date.now();
        sessionStorage.setItem('openbon_session_start', String(sessionStart));
      }
      return sessionStart;
    };

    const checkUnread = (msgs?: Array<{ isRead?: boolean; createdAt?: string }>) => {
      const sessionStart = getSessionStart();
      const lastReadLocal =
        typeof window !== 'undefined' ? Number(localStorage.getItem('openbon_chat_last_read') || 0) : 0;
      const effectiveCutoff = Math.max(lastReadLocal, sessionStart);

      if (pathname === '/chat') {
        if (typeof window !== 'undefined') {
          localStorage.setItem('openbon_chat_last_read', String(Date.now()));
        }
        setHasUnreadChat(false);
        return;
      }
      if (Array.isArray(msgs)) {
        const unread = msgs.some((m) => !m.isRead && m.createdAt && new Date(m.createdAt).getTime() > effectiveCutoff);
        setHasUnreadChat(unread);
      }
    };

    fetch('/api/chat')
      .then((r) => (r.ok ? r.json() : []))
      .then((msgs) => checkUnread(msgs))
      .catch(() => {});

    const handleReadEvent = () => setHasUnreadChat(false);
    window.addEventListener('openbon:chat_read', handleReadEvent);

    if (!socket) {
      return () => window.removeEventListener('openbon:chat_read', handleReadEvent);
    }

    const handleChat = (msg: { createdAt?: string }) => {
      if (pathname === '/chat') {
        localStorage.setItem('openbon_chat_last_read', String(Date.now()));
        setHasUnreadChat(false);
      } else {
        const sessionStart = getSessionStart();
        const msgTime = msg?.createdAt ? new Date(msg.createdAt).getTime() : Date.now();
        if (msgTime >= sessionStart) setHasUnreadChat(true);
      }
    };
    socket.on('chat:incoming', handleChat);
    socket.on('chat:message', handleChat);
    return () => {
      window.removeEventListener('openbon:chat_read', handleReadEvent);
      socket.off('chat:incoming', handleChat);
      socket.off('chat:message', handleChat);
    };
  }, [socket, pathname, hidden]);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    let unsub = () => {};
    try {
      const { subscribeToOutbox } = require('@/lib/offline/outbox');
      unsub = subscribeToOutbox((count: number, failed: number, pausedAuth = 0) =>
        setPendingOutboxCount(count + failed + pausedAuth)
      );
    } catch {}

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsub();
    };
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('openbon_admin_open_groups');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') setOpenGroups(parsed);
      }
    } catch {}
  }, []);

  const toggleGroup = (groupId: string) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [groupId]: !prev[groupId] };
      try {
        localStorage.setItem('openbon_admin_open_groups', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    const savedRole = localStorage.getItem('pos_user_role') || 'WAITER';
    setRole(savedRole);

    fetch('/api/config/public')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        if (data.serverTimestamp) setServerTimeOffset(data.serverTimestamp - Date.now());
        if (data.trainingMode !== undefined) setTrainingMode(Boolean(data.trainingMode));
      })
      .catch(() => {});
  }, [pathname]);

  useEffect(() => {
    if (!pathname.startsWith('/admin')) return;
    setCurrentTime(new Date(Date.now() + serverTimeOffset));
    const timer = setInterval(() => {
      setCurrentTime(new Date(Date.now() + serverTimeOffset));
    }, 1000);
    return () => clearInterval(timer);
  }, [serverTimeOffset, pathname]);

  useEffect(() => {
    if (!pathname.startsWith('/admin')) {
      setIsInternetOnline(null);
      return;
    }
    let mounted = true;
    const checkInternet = async () => {
      try {
        const res = await fetch('/api/system/internet', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (mounted) setIsInternetOnline(Boolean(data.online));
        }
      } catch {
        if (mounted) setIsInternetOnline(false);
      }
    };
    void checkInternet();
    const interval = setInterval(checkInternet, 60000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [pathname]);

  const minBirth16 = calculateMinBirthdate(16);
  const minBirth18 = calculateMinBirthdate(18);

  const getAdminTitle = (path: string) => {
    if (path === '/admin' || path === '/admin/dashboard') return 'Leitstand';
    if (path.startsWith('/admin/products')) return 'Artikel & Karte';
    if (path.startsWith('/admin/inventory') || path.startsWith('/admin/stock-units') || path.startsWith('/admin/procurement'))
      return 'Warenwirtschaft';
    if (path.startsWith('/admin/reports')) return 'Berichte & Z-Bon';
    if (path.startsWith('/admin/cashbook') || path.startsWith('/admin/tokens')) return 'Kassenbuch';
    if (path.startsWith('/admin/settle')) return 'Abrechnung';
    if (path.startsWith('/admin/fiscal') || path.startsWith('/admin/accounting')) return 'Exporte';
    if (path.startsWith('/admin/devices') || path.startsWith('/admin/qr-codes')) return 'Geräte & QR';
    if (path.startsWith('/admin/tables')) return 'Tischplan';
    if (path.startsWith('/admin/printers') || path.startsWith('/admin/virtual-printer')) return 'Drucker';
    if (path.startsWith('/admin/settings')) return 'Einstellungen';
    if (path.startsWith('/admin/diagnostics')) return 'Diagnose';
    if (path.startsWith('/admin/backup')) return 'Backup';
    if (path.startsWith('/admin/system-update')) return 'Update';
    if (path.startsWith('/admin/logs')) return 'Protokoll';
    if (path.startsWith('/admin/docs')) return 'Handbuch';
    return 'Leitstand';
  };

  const getOtherPageTitle = (path: string) => {
    if (path === '/chat') return 'Team-Funk';
    if (path === '/taps') return 'Schankmonitor';
    if (path === '/virtual-printer') return 'Drucker-Monitor';
    if (path === '/') return 'Stationen';
    return 'OpenBon';
  };

  const handleRoleSelection = (targetRole: string) => {
    setIsOpen(false);
    if (targetRole === role) return;

    const dirtyHandler = (window as unknown as { __openbon_dirty_handler?: (p: string) => boolean }).__openbon_dirty_handler;
    if (dirtyHandler) {
      const targetPath =
        targetRole === 'WAITER'
          ? '/waiter'
          : targetRole === 'POS_CASHIER'
          ? '/pos'
          : targetRole === 'KITCHEN'
          ? '/kitchen'
          : '/admin/dashboard';
      if (dirtyHandler(targetPath)) return;
    }

    if (targetRole === 'ADMIN') setPinTarget('ADMIN');
    else if (targetRole === 'POS_CASHIER') setPinTarget('POS');
    else if (targetRole === 'KITCHEN') setPinTarget('KITCHEN');
    else setPinTarget('WAITER');
    setShowPinModal(true);
  };

  const applyRole = (newRole: string) => {
    localStorage.setItem('pos_user_role', newRole);
    setRole(newRole);
    setIsOpen(false);
    if (newRole === 'WAITER') router.push('/waiter');
    else if (newRole === 'POS_CASHIER') router.push('/pos');
    else if (newRole === 'KITCHEN') router.push('/kitchen');
    else if (newRole === 'ADMIN' && !pathname.startsWith('/admin')) {
      router.push('/admin/dashboard');
    }
  };

  const handlePinSuccess = () => {
    setShowPinModal(false);
    if (pinTarget === 'ADMIN') applyRole('ADMIN');
    else if (pinTarget === 'POS') applyRole('POS_CASHIER');
    else if (pinTarget === 'KITCHEN') applyRole('KITCHEN');
    else applyRole('WAITER');
  };

  const handleLogout = async () => {
    setIsOpen(false);
    try {
      await fetch('/api/auth/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'LOGOUT' }),
      });
    } catch {}
    try {
      sessionStorage.removeItem('admin_pin_verified');
      localStorage.removeItem('pos_user_role');
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_AUTH_CACHE' });
      }
    } catch {}
    setRole('WAITER');
    router.push('/');
  };

  const formattedServerTime = currentTime
    ? currentTime.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '';
  const formattedServerDate = currentTime
    ? currentTime.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })
    : '';

  // Keine Staff-Navbar auf mobilen Bedien- oder öffentlichen Kunden-/Kiosk-Seiten
  if (hidden) {
    return trainingMode ? (
      <div className="bg-amber-500 text-black px-3 py-1 text-center text-[11px] font-black tracking-wider uppercase flex items-center justify-center gap-1.5 shadow-sm safe-top print:hidden">
        <GraduationCap className="w-3.5 h-3.5 shrink-0" />
        <span>Übungsmodus aktiv (Keine echten Buchungen)</span>
      </div>
    ) : null;
  }

  return (
    <>
      {trainingMode && (
        <div className="bg-amber-500 text-black px-3 py-1 text-center text-[11px] font-black tracking-wider uppercase flex items-center justify-center gap-1.5 shadow-sm print:hidden">
          <GraduationCap className="w-3.5 h-3.5 shrink-0" />
          <span>Übungsmodus aktiv (Keine echten Buchungen)</span>
        </div>
      )}

      <header className="sticky top-0 z-50 min-h-[48px] flex-none flex items-center justify-between gap-2 px-2.5 sm:px-3 bg-slate-900 text-white border-b border-slate-800 shadow-sm select-none safe-top print:hidden">
        {/* Links: Menü (>=44px) · OpenBon · Seitenname */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition active:scale-95 touch-manipulation flex items-center justify-center shrink-0 relative"
            title="Menü öffnen"
            aria-label="Menü öffnen"
          >
            {isOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            {hasUnreadChat && (
              <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-rose-500 rounded-full ring-2 ring-slate-900 animate-pulse" />
            )}
          </button>

          <Link
            href="/"
            className="hidden sm:flex items-center gap-1.5 font-extrabold text-[15px] tracking-tight text-white hover:opacity-90 shrink-0"
          >
            <span>OpenBon</span>
          </Link>
          <span className="hidden sm:inline text-slate-600 shrink-0 select-none">/</span>

          {pathname === '/pos' ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-sm text-white truncate max-w-[110px] sm:max-w-[180px]">{posStationName}</span>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('openbon:open_station_modal'))}
                className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 underline shrink-0 px-1 py-1"
                title="Kassenname ändern"
              >
                Ändern
              </button>
            </div>
          ) : pathname === '/kitchen' ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-sm text-white truncate">Küche</span>
              <span className="text-[11px] font-bold text-slate-300 bg-slate-800 px-2 py-0.5 rounded-full border border-slate-700 shrink-0">
                {kdsCount} aktiv
              </span>
            </div>
          ) : pathname.startsWith('/admin') ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-sm text-white truncate">{getAdminTitle(pathname)}</span>
              <span className="hidden md:inline text-[11px] font-semibold text-slate-400 bg-slate-800 px-2 py-0.5 rounded-full border border-slate-700 shrink-0">
                v{APP_VERSION}
                {APP_IS_BETA ? ' Beta' : ''}
              </span>
            </div>
          ) : (
            <span className="font-bold text-sm text-white truncate">{getOtherPageTitle(pathname)}</span>
          )}
        </div>

        {/* Mitte: kontextuelle Info (erst ab md/lg) */}
        <div className="flex-1 flex items-center justify-end gap-2.5 min-w-0">
          {pathname === '/pos' && (
            <div className="hidden xl:flex items-center gap-3 shrink-0">
              {posLowStock && (
                <span className="text-[12px] font-bold text-amber-300 flex items-center gap-1.5 bg-amber-950/60 border border-amber-800 px-2.5 py-1 rounded-lg">
                  <Package className="w-3.5 h-3.5 text-amber-400" />
                  <span>{posLowStock}</span>
                </span>
              )}
              <span className="font-mono text-[12px] text-slate-300 flex items-center gap-1.5 px-2 select-none">
                <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>
                  16 <b className="text-amber-400 font-bold">≤{minBirth16.formattedDate}</b>
                </span>
                <span>
                  18 <b className="text-rose-400 font-bold">≤{minBirth18.formattedDate}</b>
                </span>
              </span>
            </div>
          )}

          {pathname.startsWith('/admin') && (
            <div className="hidden md:flex items-center gap-2 shrink-0">
              {formattedServerTime && (
                <div
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-800 text-slate-200 font-mono font-bold text-xs select-none"
                  title={`Serverzeit: ${formattedServerDate}, ${formattedServerTime} Uhr`}
                >
                  <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>{formattedServerTime}</span>
                </div>
              )}
              {isInternetOnline !== null && (
                <div
                  className={`flex items-center justify-center w-9 h-9 rounded-lg border ${
                    isInternetOnline
                      ? 'bg-emerald-950/70 border-emerald-800 text-emerald-300'
                      : 'bg-amber-950/70 border-amber-800 text-amber-300'
                  }`}
                  title={isInternetOnline ? 'Internetverbindung aktiv' : 'Kein Internet (reiner LAN-Betrieb)'}
                  aria-label={isInternetOnline ? 'Internet online' : 'Kein Internet'}
                >
                  <Globe className="w-4 h-4" />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Rechts: Kompakt & überlauffrei ab 360px */}
        <div className="flex items-center gap-1.5 shrink-0">
          {(!isOnline || pendingOutboxCount > 0) && (
            <div
              className={`flex items-center gap-1 px-2 h-9 rounded-lg border font-bold text-[11px] ${
                !isOnline
                  ? 'bg-rose-950/80 border-rose-700 text-rose-300'
                  : 'bg-amber-950/80 border-amber-700 text-amber-300'
              }`}
              title={!isOnline ? 'Offline' : `${pendingOutboxCount} Vorgänge in Outbox`}
            >
              <span className={`w-2 h-2 rounded-full ${!isOnline ? 'bg-rose-500' : 'bg-amber-400'}`} />
              <span className="hidden sm:inline">{!isOnline ? 'Offline' : `${pendingOutboxCount}`}</span>
            </div>
          )}

          {/* 4-Theme Picker Popover */}
          <div className="relative" ref={themePickerRef}>
            <button
              type="button"
              onClick={() => setShowThemePicker((v) => !v)}
              className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition active:scale-95 flex items-center justify-center"
              title="Farbschema wählen"
              aria-label="Farbschema wählen"
            >
              {theme === 'light' || theme === 'speed-light' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : theme === 'speed' ? (
                <Zap className="w-4 h-4 text-blue-400" />
              ) : (
                <Moon className="w-4 h-4 text-blue-400" />
              )}
            </button>

            {showThemePicker && (
              <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-2 z-[70] animate-in fade-in zoom-in-95 duration-100">
                <div className="px-2.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400">
                  Darstellung (Theme)
                </div>
                <div className="space-y-1">
                  {AVAILABLE_THEMES.map((opt) => {
                    const active = theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setTheme(opt.id as Theme);
                          setShowThemePicker(false);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs font-bold transition min-h-[42px] ${
                          active
                            ? 'bg-blue-600 text-white shadow'
                            : 'text-slate-200 hover:bg-slate-800'
                        }`}
                      >
                        <div>
                          <div>{opt.label}</div>
                          <div className={`text-[10px] font-normal ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                            {opt.description}
                          </div>
                        </div>
                        {active && <Check className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <FullscreenButton className="hidden sm:flex w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition active:scale-95 touch-manipulation items-center justify-center" />

          {/* Server-Verbindungsstatus */}
          <div
            className={`h-10 px-2.5 rounded-xl border text-[12px] font-bold flex items-center gap-1.5 select-none ${
              !isConnected
                ? 'bg-rose-950/80 text-rose-300 border-rose-700'
                : 'bg-slate-800 text-slate-200 border-slate-700'
            }`}
            title={isConnected ? 'Kassen-Server verbunden' : 'Verbindung getrennt'}
          >
            <span className={`w-2.5 h-2.5 rounded-full ${isConnected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-500'}`} />
            <span className="hidden md:inline">{isConnected ? 'Online' : 'Getrennt'}</span>
          </div>

          {/* ADMIN Shortcut */}
          <button
            type="button"
            onClick={() => {
              if (role === 'ADMIN') {
                router.push('/admin/dashboard');
              } else {
                setPinTarget('ADMIN');
                setShowPinModal(true);
              }
            }}
            className="h-10 px-2.5 sm:px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-[11px] sm:text-[12px] tracking-[0.05em] flex items-center justify-center transition active:scale-95"
            title="Zum Admin-Leitstand (PIN-geschützt)"
          >
            ADMIN
          </button>
        </div>
      </header>

      {/* Slide-out Navigation Drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-[70] flex animate-in fade-in duration-150">
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={() => setIsOpen(false)} />

          <div className="relative w-80 max-w-[85vw] bg-slate-900 text-white h-full shadow-2xl flex flex-col z-10 border-r border-slate-700 animate-in slide-in-from-left duration-200 overscroll-contain safe-top safe-bottom">
            {/* Drawer Header */}
            <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-black text-lg text-white">OpenBon</h3>
                  <span className="text-[11px] font-semibold text-slate-400 bg-slate-800 px-2 py-0.5 rounded-full border border-slate-700">
                    v{APP_VERSION}
                  </span>
                </div>
                <div className="mt-1.5 inline-flex bg-blue-950 text-blue-300 border border-blue-700 px-2.5 py-0.5 rounded-lg font-bold uppercase tracking-wider text-[10px]">
                  {role === 'WAITER' ? 'Bedienung' : role === 'POS_CASHIER' ? 'Bonkasse' : role === 'KITCHEN' ? 'Küche' : 'Admin'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="w-10 h-10 flex items-center justify-center text-slate-400 hover:text-white rounded-xl bg-slate-800"
                aria-label="Menü schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Station Switcher */}
            <div className="p-3 bg-slate-950 border-b border-slate-800">
              <div className="text-[11px] uppercase font-bold text-slate-400 tracking-wider mb-2">
                Station wechseln (PIN)
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'WAITER', label: 'Bedienung' },
                  { id: 'POS_CASHIER', label: 'Bonkasse' },
                  { id: 'KITCHEN', label: 'Küche' },
                  { id: 'ADMIN', label: 'Admin' },
                ].map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleRoleSelection(r.id)}
                    className={`min-h-[40px] py-2 px-2 rounded-xl text-xs font-bold transition text-center border ${
                      role === r.id
                        ? 'bg-blue-600 text-white border-blue-500 shadow'
                        : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-800'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Navigation Links */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3 overscroll-contain">
              {role === 'ADMIN' ? (
                <>
                  {adminGroups.map((group) => {
                    const isExpanded = Boolean(openGroups[group.id]);
                    const GroupIcon = group.icon;
                    return (
                      <div key={group.id} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => toggleGroup(group.id)}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider text-slate-400 hover:text-white transition"
                        >
                          <div className="flex items-center gap-2">
                            <GroupIcon className="w-4 h-4 text-blue-400" />
                            <span>{group.label}</span>
                          </div>
                          <ChevronDown className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                        </button>

                        {isExpanded && (
                          <div className="space-y-1 pl-2 border-l-2 border-slate-800 ml-2">
                            {group.items.map((link) => {
                              const Icon = link.icon;
                              const isActive = pathname === link.href || pathname.startsWith(`${link.href}/`);
                              return (
                                <Link
                                  key={link.href}
                                  href={link.href}
                                  onClick={() => setIsOpen(false)}
                                  className={`flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold transition ${
                                    isActive
                                      ? 'bg-blue-600 text-white shadow'
                                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                                  }`}
                                >
                                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                                  <span className="flex-1">{link.label}</span>
                                </Link>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Kompakte System-Werkzeuge */}
                  <div className="pt-2 border-t border-slate-800">
                    <div className="px-2 pb-2 text-[10px] font-black uppercase tracking-wider text-slate-500">
                      System &amp; Hilfe
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {adminSystemTools.map((tool) => {
                        const Icon = tool.icon;
                        const isActive = pathname === tool.href;
                        return (
                          <Link
                            key={tool.href}
                            href={tool.href}
                            onClick={() => setIsOpen(false)}
                            className={`flex flex-col items-center justify-center gap-1 p-2 min-h-[54px] rounded-xl text-[11px] font-bold border transition relative ${
                              isActive
                                ? 'bg-blue-600 text-white border-blue-500'
                                : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                            <span className="truncate max-w-full">{tool.label}</span>
                            {tool.href === '/chat' && hasUnreadChat && (
                              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-1">
                  <div className="px-3 py-1 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    Funktionen ({role === 'WAITER' ? 'Bedienung' : role === 'POS_CASHIER' ? 'Bonkasse' : 'Küche'})
                  </div>
                  {(nonAdminLinks[role] || []).map((link) => {
                    const Icon = link.icon;
                    const isActive = pathname === link.href;
                    return (
                      <Link
                        key={link.href}
                        href={link.href}
                        onClick={() => setIsOpen(false)}
                        className={`flex items-center gap-3 px-3.5 py-3 min-h-[46px] rounded-xl text-sm font-semibold transition ${
                          isActive
                            ? 'bg-blue-600 text-white shadow'
                            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                        <span className="flex-1">{link.label}</span>
                        {link.href === '/chat' && hasUnreadChat && (
                          <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse ml-auto" />
                        )}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer mit Abmelden */}
            <div className="p-3 border-t border-slate-800 bg-slate-950 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 font-semibold">OpenBon v{APP_VERSION}</span>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl bg-slate-800 hover:bg-rose-950/60 text-slate-300 hover:text-rose-300 border border-slate-700 text-xs font-bold transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Abmelden</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <PinModal
        isOpen={showPinModal}
        title={
          pinTarget === 'ADMIN'
            ? 'Administrator-PIN eingeben'
            : pinTarget === 'POS'
            ? 'Bonkassen-PIN eingeben'
            : pinTarget === 'KITCHEN'
            ? 'Küchen-PIN eingeben'
            : 'Bedienungs-PIN eingeben'
        }
        stationType={pinTarget}
        onSuccess={handlePinSuccess}
        onCancel={() => setShowPinModal(false)}
      />
    </>
  );
}
