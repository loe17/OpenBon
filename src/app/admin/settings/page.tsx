'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Settings,
  Building2,
  Printer,
  Lock,
  Percent,
  Sparkles,
  Save,
  Search,
  RefreshCw,
  CheckCircle,
  Receipt,
  CreditCard,
  AlertTriangle,
} from 'lucide-react';
import { triggerHapticFeedback } from '@/lib/socket-client';
import { useToast } from '@/components/ui/toast';
import type { EventConfigDTO } from '@/types/domain';
import { GeneralTab } from './tabs/GeneralTab';
import { SecurityTab } from './tabs/SecurityTab';
import { FiscalTab } from './tabs/FiscalTab';
import { ReceiptTab } from './tabs/ReceiptTab';
import { CardPaymentTab } from './tabs/CardPaymentTab';

type SettingsTab = 'GENERAL' | 'RECEIPT' | 'CARDS' | 'SECURITY' | 'FISCAL';

export default function AdminSettingsPage() {
  const router = useRouter();
  const { success, error } = useToast();
  const [activeTab, setActiveTab] = useState<SettingsTab>('GENERAL');
  const [config, setConfig] = useState<EventConfigDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [printers, setPrinters] = useState<any[]>([]);
  const [autostartInfo, setAutostartInfo] = useState<any>(null);
  const [togglingAutostart, setTogglingAutostart] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  // N3.4: Basis-Snapshot gegen ungespeicherte Änderungen schützen
  const baselineRef = useRef<string | null>(null);

  const fetchConfig = async () => {
    try {
      const [cfgRes, autoRes, printRes] = await Promise.all([
        fetch('/api/config'),
        fetch('/api/system/autostart'),
        fetch('/api/printers'),
      ]);
      const data = await cfgRes.json();
      const autoData = await autoRes.json();
      const printData = await printRes.json();

      setConfig(data);
      try {
        baselineRef.current = JSON.stringify(data);
      } catch {}
      setAutostartInfo(autoData);
      if (Array.isArray(printData)) setPrinters(printData);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConfig();
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab')?.toUpperCase();
      if (tabParam === 'PRINTERS') {
        router.replace('/admin/printers?tab=options');
        return;
      }
      if (tabParam === 'SNAPSHOTS') {
        router.replace('/admin/backup?tab=templates');
        return;
      }
      if (tabParam && ['GENERAL', 'RECEIPT', 'CARDS', 'SECURITY', 'FISCAL'].includes(tabParam)) {
        setActiveTab(tabParam as SettingsTab);
      }
    }
  }, [router]);

  const handleConfigUpdate = (updates: Partial<EventConfigDTO>) => {
    setConfig((prev) => (prev ? { ...prev, ...updates } : null));
  };

  const isDirty = Boolean(
    config && baselineRef.current !== null && JSON.stringify(config) !== baselineRef.current
  );

  const [pendingTab, setPendingTab] = useState<SettingsTab | null>(null);
  const [pendingNavUrl, setPendingNavUrl] = useState<string | null>(null);
  const [showDirtyModal, setShowDirtyModal] = useState(false);

  // Browser- und In-App-Navigation abfangen, wenn Einstellungen ungespeichert sind
  useEffect(() => {
    if (!isDirty) {
      if (typeof window !== 'undefined') {
        (window as any).__openbon_dirty_handler = null;
      }
      return;
    }

    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', warn);

    // Globaler Callback für Stationswechsel & Menünavigation (z.B. Navbar)
    if (typeof window !== 'undefined') {
      (window as any).__openbon_dirty_handler = (destUrl: string) => {
        setPendingNavUrl(destUrl);
        setPendingTab(null);
        setShowDirtyModal(true);
        return true;
      };
    }

    // Fängt alle Klicks auf interne Links (<a> / <Link>) im Admin-Bereich und der Navbar ab
    const handleDocumentClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const anchor = target.closest('a');
      if (!anchor || !anchor.href) return;
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;

      try {
        const dest = new URL(anchor.href, window.location.href);
        if (dest.origin === window.location.origin) {
          const currentUrl = window.location.pathname + window.location.search;
          const targetUrl = dest.pathname + dest.search;
          if (targetUrl !== currentUrl && !dest.pathname.endsWith('/admin/settings')) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            setPendingNavUrl(targetUrl);
            setPendingTab(null);
            setShowDirtyModal(true);
          }
        }
      } catch {}
    };

    const handlePopState = () => {
      window.history.pushState(null, '', window.location.href);
      setShowDirtyModal(true);
    };

    document.addEventListener('click', handleDocumentClick, { capture: true });
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', handleDocumentClick, { capture: true });
      window.removeEventListener('popstate', handlePopState);
      if (typeof window !== 'undefined') {
        (window as any).__openbon_dirty_handler = null;
      }
    };
  }, [isDirty]);

  const handleSave = async () => {
    if (!config || saving) return;
    setSaving(true);
    triggerHapticFeedback();
    const snapshot = (() => {
      try {
        return JSON.stringify(config);
      } catch {
        return null;
      }
    })();
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (snapshot !== null) {
          baselineRef.current = snapshot;
        }
        success('Einstellungen erfolgreich gespeichert!');
      } else {
        error(data.error || data.message || data.details || 'Fehler beim Speichern der Einstellungen');
      }
    } catch (err) {
      error(err instanceof Error ? err.message : 'Netzwerkfehler beim Speichern');
    } finally {
      setSaving(false);
    }
  };

  const handleTabClick = (tabId: SettingsTab) => {
    triggerHapticFeedback();
    if (tabId === activeTab) return;
    if (isDirty) {
      setPendingTab(tabId);
      setPendingNavUrl(null);
      setShowDirtyModal(true);
      return;
    }
    setActiveTab(tabId);
  };

  const handleSaveAndSwitch = async () => {
    await handleSave();
    if (pendingNavUrl) {
      const dest = pendingNavUrl;
      setPendingNavUrl(null);
      setPendingTab(null);
      setShowDirtyModal(false);
      router.push(dest);
    } else if (pendingTab) {
      setActiveTab(pendingTab);
      setPendingTab(null);
      setShowDirtyModal(false);
    } else {
      setShowDirtyModal(false);
    }
  };

  const handleDiscardAndSwitch = () => {
    if (baselineRef.current) {
      try {
        setConfig(JSON.parse(baselineRef.current));
      } catch {}
    }
    if (pendingNavUrl) {
      const dest = pendingNavUrl;
      setPendingNavUrl(null);
      setPendingTab(null);
      setShowDirtyModal(false);
      router.push(dest);
    } else if (pendingTab) {
      setActiveTab(pendingTab);
      setPendingTab(null);
      setShowDirtyModal(false);
    } else {
      setShowDirtyModal(false);
    }
  };

  const handleToggleAutostart = async () => {
    triggerHapticFeedback();
    setTogglingAutostart(true);
    try {
      const nextVal = !autostartInfo?.autostartEnabled;
      const res = await fetch('/api/system/autostart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enable: nextVal }),
      });
      const data = await res.json();
      setAutostartInfo(data);
      success(data.message || (nextVal ? 'Autostart aktiviert' : 'Autostart deaktiviert'));
    } catch {
      error('Fehler beim Ändern des Autostarts');
    } finally {
      setTogglingAutostart(false);
    }
  };

  if (loading || !config) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[400px] text-slate-400">
        <RefreshCw className="w-8 h-8 animate-spin text-blue-500 mr-2" />
        <span>Lade Einstellungen...</span>
      </div>
    );
  }

  const tabs: { id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'GENERAL', label: 'Allgemein', icon: Building2 },
    { id: 'RECEIPT', label: 'Bonlayout', icon: Receipt },
    { id: 'CARDS', label: 'Kartenzahlung', icon: CreditCard },
    { id: 'SECURITY', label: 'Sicherheit & PINs', icon: Lock },
    { id: 'FISCAL', label: 'Steuern & DATEV', icon: Percent },
  ];

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto bg-slate-950 text-white p-3 sm:p-6 max-w-6xl mx-auto w-full space-y-6">
      {/* Top Header & Save Button */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="bg-blue-600 text-white p-2.5 rounded-2xl shadow">
            <Settings className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black">Systemeinstellungen</h1>
            <p className="text-xs text-slate-400">
              Veranstaltungsdaten, Bonlayout, Kartenzahlung, PINs &amp; Steuern
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving || !isDirty}
          className={`min-h-[48px] px-6 py-2.5 rounded-xl text-white font-black text-sm transition active:scale-95 touch-manipulation shadow-lg flex items-center gap-2 ${
            isDirty && !saving
              ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-950/40'
              : 'bg-slate-700 opacity-60 cursor-not-allowed'
          }`}
        >
          <Save className="w-4 h-4" />
          <span>
            {saving
              ? 'Wird gespeichert...'
              : isDirty
                ? 'Änderungen speichern •'
                : 'Keine Änderungen'}
          </span>
        </button>
      </div>

      {/* Touch-Friendly Tab Navigation Bar (min 48px height) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-800 scrollbar-none">
        {tabs.map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => handleTabClick(t.id)}
              className={`min-h-[48px] px-4 py-2.5 rounded-2xl font-bold text-xs sm:text-sm flex items-center gap-2 transition active:scale-95 touch-manipulation whitespace-nowrap ${
                isActive
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/30'
                  : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      <div className="animate-in fade-in">
        {activeTab === 'GENERAL' && (
          <GeneralTab
            config={config}
            onChange={handleConfigUpdate}
            autostartInfo={autostartInfo}
            onToggleAutostart={handleToggleAutostart}
            togglingAutostart={togglingAutostart}
          />
        )}
        {activeTab === 'RECEIPT' && <ReceiptTab config={config} onChange={handleConfigUpdate} printers={printers} />}
        {activeTab === 'CARDS' && <CardPaymentTab config={config} onChange={handleConfigUpdate} />}
        {activeTab === 'SECURITY' && (
          <SecurityTab config={config} onChange={handleConfigUpdate} />
        )}
        {activeTab === 'FISCAL' && (
          <FiscalTab config={config} onChange={handleConfigUpdate} />
        )}
      </div>

      {/* Unsaved Changes Confirmation Modal (Rein internes In-App Modal) */}
      {showDirtyModal && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 text-white">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-2xl bg-amber-500/20 text-amber-400">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-black">Ungespeicherte Änderungen</h3>
            </div>
            <p className="text-slate-300 text-sm leading-relaxed">
              Sie haben Einstellungen geändert, die noch nicht gespeichert wurden.
              {pendingNavUrl
                ? ' Möchten Sie diese Änderungen vor dem Verlassen der Einstellungen speichern?'
                : ' Wie möchten Sie beim Wechsel verfahren?'}
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowDirtyModal(false);
                  setPendingTab(null);
                  setPendingNavUrl(null);
                }}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs"
              >
                Hier bleiben
              </button>
              <button
                type="button"
                onClick={handleDiscardAndSwitch}
                className="px-4 py-2.5 rounded-xl border border-rose-800/80 bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 font-bold text-xs"
              >
                Verwerfen & wechseln
              </button>
              <button
                type="button"
                onClick={handleSaveAndSwitch}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-lg shadow-emerald-950/50"
              >
                Speichern & wechseln
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
