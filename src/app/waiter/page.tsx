'use client';

import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useSocket } from '@/components/providers/socket-provider';
import { formatCurrency, formatCents } from '@/lib/utils';
import {
  PlusCircle,
  CreditCard,
  RefreshCw,
  Search,
  UserCheck,
  LogOut,
  Edit3,
  Repeat,
  Receipt,
  Ban,
  FileBarChart,
  X,
  AlertTriangle,
  CheckCircle2,
  ArrowRightLeft,
  GitMerge,
  Bell,
  Hash,
  Delete,
  ArrowRight,
  History,
  Volume2,
  VolumeX,
  Wallet,
  Coins,
  Printer,
  Sparkles,
  FileText,
  Clock,
  Banknote,
  Wifi,
  WifiOff,
  PauseCircle,
  Menu,
} from 'lucide-react';
import { VOID_REASONS, type OrderDTO } from '@/types/domain';
import { playConfirm, playVoidAlert, playOrderReadyChime } from '@/lib/audio-feedback';
import { triggerHapticFeedback, isAudioMuted, setAudioMuted } from '@/lib/socket-client';
import { WaiterOrderHistoryModal } from '@/components/waiter/waiter-order-history-modal';
import { useToast } from '@/components/ui/toast';
import StationGate from '@/components/auth/station-gate';
interface TableData {
  id: string;
  tableNumber: number;
  label: string;
  section?: string;
  gridX: number;
  gridY: number;
  status: string;
  activeWaiterName: string | null;
  openGrossAmount: number;
  openItemCount: number;
  orders: OrderDTO[];
}

interface RepeatLine {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  deposit: number;
  taxRate: number;
  variantName: string | null;
  selectedOptions: string[];
  customizationText: string | null;
  isSoldOut: boolean;
}

function WaiterTablesContent() {
  const router = useRouter();
  const { socket } = useSocket();
  const globalToast = useToast();
  const [tables, setTables] = useState<TableData[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('openbon_cached_tables');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
    }
    return [];
  });
  const [selectedTable, setSelectedTable] = useState<TableData | null>(null);
  const selectedTableRef = useRef<TableData | null>(selectedTable);
  useEffect(() => {
    selectedTableRef.current = selectedTable;
  }, [selectedTable]);
  const [filter, setFilter] = useState<'ALL' | 'MY_TABLES' | 'OCCUPIED' | 'FREE'>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  // Spec 6.4 / 6.6 / 6.7 / 6.10
  const [showVoidModal, setShowVoidModal] = useState(false);
  const [voidPin, setVoidPin] = useState('');
  const [voidReason, setVoidReason] = useState<string>(VOID_REASONS[0]);
  const [voidItemIds, setVoidItemIds] = useState<string[]>([]);
  const [voidMarkUnpaid, setVoidMarkUnpaid] = useState(false);
  const [tableOrders, setTableOrders] = useState<OrderDTO[]>([]);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [transferSearch, setTransferSearch] = useState('');

  const [config, setConfig] = useState<any>(null);
  const [now, setNow] = useState(Date.now());
  const [serverTimeOffset, setServerTimeOffset] = useState<number>(0);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loadPublicConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/config/public', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data && !data.error) {
          setConfig(data);
          return data;
        }
      }
    } catch {
      // ignore
    }
    return null;
  }, []);

  const refreshSelectedTableOrders = useCallback(async (tableId: string) => {
    try {
      // Frische Bestellungen abfragen: /api/orders?tableId=${selectedTable.id}
      const res = await fetch(`/api/orders?tableId=${tableId}`, { cache: 'no-store' });
      if (res.ok) {
        const orders = await res.json();
        if (Array.isArray(orders)) {
          const fetchTime = Date.now();
          const stamped = orders.map((o: any) => ({ ...o, _fetchedAt: fetchTime }));
          setSelectedTable((prev) => (prev && prev.id === tableId ? { ...prev, orders: stamped } : prev));
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // Synchronisiere selectedTable, wenn sich tables im Hintergrund aktualisieren
  useEffect(() => {
    if (selectedTable) {
      const updated = tables.find((t) => t.id === selectedTable.id);
      if (updated && updated !== selectedTable) {
        setSelectedTable((prev) => (prev ? { ...updated, orders: updated.orders ?? prev.orders } : updated));
      }
    }
  }, [tables]);

  // Wenn ein Tisch geöffnet wird, frische Bestellungen direkt vom Server laden
  useEffect(() => {
    if (!selectedTable?.id) return;
    refreshSelectedTableOrders(selectedTable.id);
  }, [selectedTable?.id, refreshSelectedTableOrders]);

  const activeDelayedOrder = useMemo(() => {
    if (!config?.enableOrderPrintDelay || !selectedTable?.orders) return null;
    const delaySec = config.orderPrintDelaySeconds || 60;
    const active = (selectedTable.orders || [])
      .filter((o: any) => o.status !== 'CANCELLED')
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    if (active.length === 0) return null;

    for (const order of active) {
      // 1. Wenn der Server direkt delayRemainingSeconds berechnet hat (völlig unabhängig von der Handyuhr)
      if (typeof order.delayRemainingSeconds === 'number' && order.delayRemainingSeconds > 0) {
        const elapsedSec = Math.max(0, Math.floor((now - (order._fetchedAt || now)) / 1000));
        const remainingSeconds = Math.max(0, order.delayRemainingSeconds - elapsedSec);
        if (remainingSeconds > 0) {
          return { order, remainingSeconds };
        }
      }

      // 2. Fallback über createdAt (falls ohne delayRemainingSeconds)
      const createdMs = new Date(order.createdAt).getTime();
      if (!isNaN(createdMs)) {
        const ageMs = Math.max(0, now - createdMs);
        if (ageMs < delaySec * 1000) {
          const remainingSeconds = Math.max(0, Math.ceil((delaySec * 1000 - ageMs) / 1000));
          if (remainingSeconds > 0) {
            return { order, remainingSeconds };
          }
        }
      }
    }

    return null;
  }, [config?.enableOrderPrintDelay, config?.orderPrintDelaySeconds, selectedTable?.orders, now]);

  const isStornoEnabled = Boolean(config?.enableOrderPrintDelay && activeDelayedOrder && activeDelayedOrder.remainingSeconds > 0);


  // Spec 5: Tisch umbuchen & zusammenlegen
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferMode, setTransferMode] = useState<'TRANSFER' | 'MERGE'>('TRANSFER');
  const [targetTableId, setTargetTableId] = useState('');

  // Waiter Identification
  const [waiterName, setWaiterName] = useState('Bedienung');
  const [showWaiterPrompt, setShowWaiterPrompt] = useState(false);
  const [showLogoutConfirmModal, setShowLogoutConfirmModal] = useState(false);
  const [inputWaiterName, setInputWaiterName] = useState('');
  const [availableWaiters, setAvailableWaiters] = useState<string[]>([]);
  const [waiterError, setWaiterError] = useState('');

  // Direkte Tischnummer-Eingabe & Keypad-Modal
  const [directTableNumber, setDirectTableNumber] = useState('');
  const [showTableKeypadModal, setShowTableKeypadModal] = useState(false);
  const [keypadTableNumber, setKeypadTableNumber] = useState('');
  const [isCreatingTable, setIsCreatingTable] = useState(false);
  const [autoReopenKeypad, setAutoReopenKeypad] = useState(true);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedKeypad = localStorage.getItem('openbon_auto_open_table_keypad');
      const isAuto = savedKeypad === null ? true : savedKeypad === '1';
      setAutoReopenKeypad(isAuto);

      const savedWaiter = localStorage.getItem('pos_waiter_name')?.trim();
      const hasValidWaiter = !!savedWaiter && savedWaiter !== '' && savedWaiter !== 'Bedienung';

      if (hasValidWaiter) {
        setWaiterName(savedWaiter);
        if (isAuto) {
          setShowTableKeypadModal(true);
        }
      } else {
        setWaiterName('Bedienung');
        setShowWaiterPrompt(true);
        setShowTableKeypadModal(false);
      }
    }
  }, []);

  // Bestellverlauf & Stummschaltung
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [tableHistoryTarget, setTableHistoryTarget] = useState<{ id: string; label: string } | null>(null);
  const [soundMuted, setSoundMuted] = useState(false);

  // WLAN-Empfangs-Ampel (Offline / Online Status)
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    const updateOnlineState = () => {
      const socketConn = socket ? socket.connected : true;
      setIsOnline(navigator.onLine && socketConn);
    };

    window.addEventListener('online', updateOnlineState);
    window.addEventListener('offline', updateOnlineState);

    if (socket) {
      socket.on('connect', updateOnlineState);
      socket.on('disconnect', updateOnlineState);
    }

    updateOnlineState();

    return () => {
      window.removeEventListener('online', updateOnlineState);
      window.removeEventListener('offline', updateOnlineState);
      if (socket) {
        socket.off('connect', updateOnlineState);
        socket.off('disconnect', updateOnlineState);
      }
    };
  }, [socket]);

  // X-Bon (Zwischenstand)
  const [showXBonModal, setShowXBonModal] = useState(false);
  const [xBonData, setXBonData] = useState<any>(null);
  const [loadingXBon, setLoadingXBon] = useState(false);
  const [printingXBon, setPrintingXBon] = useState(false);
  const [xBonPrinters, setXBonPrinters] = useState<Array<{ id: string; name: string; ipAddress?: string | null; isVirtual?: boolean; isActive?: boolean }>>([]);
  const [xBonTarget, setXBonTarget] = useState<string>('pdf');

  // Auto-Lock nach Inaktivität
  const autoLockTimerRef = useRef<NodeJS.Timeout | null>(null);
  const autoLockMinutesRef = useRef<number>(0);

  const resetInactivityTimer = useCallback(() => {
    if (autoLockTimerRef.current) clearTimeout(autoLockTimerRef.current);
    if (autoLockMinutesRef.current > 0) {
      autoLockTimerRef.current = setTimeout(() => {
        sessionStorage.removeItem('openbon_station_pin_WAITER');
        window.location.reload();
      }, autoLockMinutesRef.current * 60 * 1000);
    }
  }, []);

  useEffect(() => {
    if (config?.waiterAutoLockMinutes && config.waiterAutoLockMinutes > 0) {
      autoLockMinutesRef.current = config.waiterAutoLockMinutes;
      resetInactivityTimer();
    } else {
      autoLockMinutesRef.current = 0;
      if (autoLockTimerRef.current) clearTimeout(autoLockTimerRef.current);
    }
  }, [config?.waiterAutoLockMinutes, resetInactivityTimer]);

  useEffect(() => {
    const events = ['mousedown', 'mousemove', 'touchstart', 'scroll', 'keydown'];
    events.forEach((ev) => window.addEventListener(ev, resetInactivityTimer, { passive: true }));

    return () => {
      if (autoLockTimerRef.current) clearTimeout(autoLockTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetInactivityTimer));
    };
  }, [resetInactivityTimer]);

  const handleOpenXBon = async () => {
    triggerHapticFeedback();
    setLoadingXBon(true);
    setShowXBonModal(true);
    try {
      const [resReport, resPrinters] = await Promise.all([
        fetch(`/api/reports/x-bon?waiterName=${encodeURIComponent(waiterName)}`),
        fetch('/api/printers').catch(() => null),
      ]);
      if (resReport && resReport.ok) {
        const data = await resReport.json();
        setXBonData(data);
      } else {
        throw new Error();
      }
      if (resPrinters && resPrinters.ok) {
        const printerList = await resPrinters.json();
        if (Array.isArray(printerList)) {
          setXBonPrinters(printerList);
          const activePrinters = printerList.filter((p) => p.isActive);
          if (activePrinters.length > 0 && xBonTarget === 'pdf') {
            // keep existing target or user preference
          }
        }
      }
    } catch {
      showToast('err', 'Fehler beim Laden des Zwischenstands');
    } finally {
      setLoadingXBon(false);
    }
  };

  const handlePrintXBon = async (targetPrinterId?: string) => {
    const printerIdToUse = targetPrinterId || xBonTarget;
    if (printerIdToUse === 'pdf') {
      handlePrintBrowserXBon();
      return;
    }
    triggerHapticFeedback();
    setPrintingXBon(true);
    try {
      const res = await fetch('/api/reports/x-bon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waiterName, printerId: printerIdToUse }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('err', data.error || 'Fehler beim Drucken des X-Bons');
      } else {
        showToast('ok', `X-Bon gedruckt auf ${data.printedOn || 'Drucker'}`);
      }
    } catch {
      showToast('err', 'Fehler beim Drucken des X-Bons');
    } finally {
      setPrintingXBon(false);
    }
  };

  const handlePrintBrowserXBon = () => {
    if (!xBonData) return;
    const esc = (s: unknown) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const printWindow = window.open('', '_blank', 'width=400,height=600');
    if (!printWindow) {
      window.print();
      return;
    }
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>X-Bon - ${esc(waiterName)}</title>
          <style>
            body { font-family: monospace, sans-serif; padding: 20px; color: #000; font-size: 13px; }
            h2, h3 { text-align: center; margin: 4px 0; }
            .line { border-top: 1px dashed #000; margin: 10px 0; }
            .row { display: flex; justify-content: space-between; margin: 4px 0; }
            .bold { font-weight: bold; }
            .highlight { font-size: 16px; font-weight: bold; margin: 12px 0; }
            .center { text-align: center; }
          </style>
        </head>
        <body>
          <h2>*** X-BON / ZWISCHENSTAND ***</h2>
          <div class="center">Bedienung: ${esc(waiterName)}</div>
          <div class="center">Periode: #${esc(xBonData.periodNumber || 1)} | ${esc(new Date().toLocaleString('de-DE'))}</div>
          <div class="line"></div>
          <div class="row highlight">
            <span>BARGELD-SOLL:</span>
            <span>${formatCurrency(xBonData.totalCash || 0)}</span>
          </div>
          <div class="line"></div>
          <div class="row">
            <span>Gesamtumsatz (Brutto):</span>
            <span class="bold">${formatCurrency(xBonData.totalGross || 0)}</span>
          </div>
          <div class="row">
            <span>Kartenzahlungen:</span>
            <span>${formatCurrency(xBonData.totalCard || 0)}</span>
          </div>
          <div class="row">
            <span>Trinkgeld:</span>
            <span>${formatCurrency(xBonData.totalTips || 0)}</span>
          </div>
          <div class="row">
            <span>Ausbezahltes Pfand:</span>
            <span>${formatCurrency(xBonData.totalDepositReturned || 0)}</span>
          </div>
          <div class="row">
            <span>Abgeschlossene Bons:</span>
            <span>${xBonData.transactionCount || 0}</span>
          </div>
          <div class="line"></div>
          <div class="center" style="font-size: 11px; margin-top: 15px;">
            (Zwischenbericht - Kasse bleibt geöffnet)
          </div>
          <script>
            window.onload = function() { window.print(); };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const openTableFromNumber = async (rawInput: string, targetAction: 'order' | 'payment' = 'order') => {
    const raw = rawInput.trim();
    if (!raw) return;

    triggerHapticFeedback();
    const num = parseInt(raw, 10);

    const target = tables.find(
      (t) =>
        t.tableNumber === num ||
        t.label.toLowerCase() === raw.toLowerCase() ||
        t.label.toLowerCase() === `tisch ${raw}`.toLowerCase()
    );

    if (target) {
      if (targetAction === 'payment' && target.openItemCount === 0) {
        showToast('err', `${target.label} hat aktuell keine offenen Posten zum Kassieren.`);
        return;
      }
      setShowTableKeypadModal(false);
      router.push(
        `/waiter/${targetAction}?tableId=${target.id}&waiterName=${encodeURIComponent(waiterName)}`
      );
      return;
    }

    showToast('err', `Tisch "${raw}" existiert nicht im Tischplan!`);
  };

  const handleDirectTableOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    openTableFromNumber(directTableNumber);
  };

  const fetchTables = async () => {
    try {
      const res = await fetch('/api/tables', { cache: 'no-store' });
      const serverDate = res.headers.get('date');
      if (serverDate) {
        setServerTimeOffset(Date.now() - new Date(serverDate).getTime());
      }
      const data = await res.json();
      if (Array.isArray(data)) {
        const fetchTime = Date.now();
        const stamped = data.map((t: any) => ({
          ...t,
          orders: (t.orders || []).map((o: any) => ({ ...o, _fetchedAt: fetchTime })),
        }));
        setTables(stamped);
        try {
          localStorage.setItem('openbon_cached_tables', JSON.stringify(stamped));
        } catch {}
      }
    } catch (e) {
      console.error(e);
      try {
        const cached = localStorage.getItem('openbon_cached_tables');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setTables(parsed);
          }
        }
      } catch {}
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSoundMuted(isAudioMuted());

    const fetchAvailableWaiters = async () => {
      try {
        const res = await fetch('/api/waiters', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            const rawNames = data
              .map((w: any) => (w.originalWaiterName || w.name || '').trim())
              .filter((n: string) => n && n !== 'Bedienung');
            const unique = Array.from(new Set(rawNames));
            if (unique.length > 0) {
              setAvailableWaiters(unique);
              try {
                localStorage.setItem('openbon_cached_waiters', JSON.stringify(unique));
              } catch {}
            }
          }
        }
      } catch {
        try {
          const cached = localStorage.getItem('openbon_cached_waiters');
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setAvailableWaiters(parsed);
            }
          }
        } catch {}
      }
    };
    fetchAvailableWaiters();

    loadPublicConfig();
    fetchTables();

    const handleTableOrOrderChange = () => {
      fetchTables();
      if (selectedTableRef.current) {
        refreshSelectedTableOrders(selectedTableRef.current.id);
      }
    };

    const handleConfigUpdate = (updated: any) => {
      if (updated && typeof updated === 'object') {
        setConfig((prev: any) => ({ ...(prev || {}), ...updated }));
      }
      loadPublicConfig();
      handleTableOrOrderChange();
    };

    const handleWakeOrFocus = () => {
      loadPublicConfig();
      handleTableOrOrderChange();
    };

    window.addEventListener('focus', handleWakeOrFocus);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleWakeOrFocus();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (socket) {
      socket.on('table:updated', handleTableOrOrderChange);
      socket.on('table:status_changed', handleTableOrOrderChange);
      socket.on('order:new', handleTableOrOrderChange);
      socket.on('order:delayed', handleTableOrOrderChange);
      socket.on('order:delay_completed', handleTableOrOrderChange);
      socket.on('order:voided', handleTableOrOrderChange);
      socket.on('payment:completed', handleTableOrOrderChange);
      socket.on('tables:regenerated', handleTableOrOrderChange);
      socket.on('config:updated', handleConfigUpdate);

      // Automatische Abmeldung wenn die Bedienung abgerechnet wurde
      socket.on('waiter:settled', (data: any) => {
        const currentSaved = localStorage.getItem('pos_waiter_name')?.trim();
        if (
          currentSaved &&
          data?.waiterName &&
          (currentSaved.toLowerCase() === data.waiterName.toLowerCase() ||
            data.waiterName.toLowerCase().startsWith(currentSaved.toLowerCase()))
        ) {
          localStorage.removeItem('pos_waiter_name');
          setWaiterName('Bedienung');
          setInputWaiterName('');
          setShowTableKeypadModal(false);
          setShowWaiterPrompt(true);
          showToast('err', `Schicht von ${data.waiterName} wurde abgerechnet. Bitte neu anmelden.`);
        }
      });

      // Spec 7: Küchen-Fertigmeldung mit Audio-Gong & Banner
      socket.on('order:ready', (data: any) => {
        playOrderReadyChime();
        if (data?.orderNumber) {
          showToast('ok', `Bestellung #${data.orderNumber} für Tisch ${data.tableNumber || data.tableLabel || ''} ist abholbereit!`);
        }
        handleTableOrOrderChange();
      });
    }

    return () => {
      window.removeEventListener('focus', handleWakeOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (socket) {
        socket.off('table:updated', handleTableOrOrderChange);
        socket.off('table:status_changed', handleTableOrOrderChange);
        socket.off('order:new', handleTableOrOrderChange);
        socket.off('order:delayed', handleTableOrOrderChange);
        socket.off('order:delay_completed', handleTableOrOrderChange);
        socket.off('order:voided', handleTableOrOrderChange);
        socket.off('payment:completed', handleTableOrOrderChange);
        socket.off('tables:regenerated', handleTableOrOrderChange);
        socket.off('config:updated', handleConfigUpdate);
        socket.off('order:ready');
        socket.off('waiter:settled');
      }
    };
  }, [socket, loadPublicConfig, refreshSelectedTableOrders]);

  const showToast = (kind: 'ok' | 'err', text: string) => {
    if (kind === 'ok') globalToast.success(text);
    else globalToast.error(text);
  };

  /** Spec 6.6: Gleiche Runde noch einmal */
  const handleRepeatRound = async (table: TableData) => {
    setBusyAction('repeat');
    try {
      const res = await fetch(`/api/orders/repeat?tableId=${table.id}&scope=last`);
      const data = (await res.json()) as { lines?: RepeatLine[]; unavailable?: string[] };
      const lines = (data.lines ?? []).filter((l) => !l.isSoldOut);

      if (lines.length === 0) {
        showToast('err', 'Keine wiederholbare Runde gefunden.');
        return;
      }

      sessionStorage.setItem('openbon_repeat_cart', JSON.stringify(lines));
      playConfirm();
      if (data.unavailable && data.unavailable.length > 0) {
        showToast('err', `Nicht mehr verfügbar: ${data.unavailable.join(', ')}`);
      }
      router.push(
        `/waiter/order?tableId=${table.id}&waiterName=${encodeURIComponent(waiterName)}&repeat=1`
      );
    } catch {
      showToast('err', 'Die letzte Runde konnte nicht geladen werden.');
    } finally {
      setBusyAction(null);
    }
  };

  /** Spec 6.10: Zwischenrechnung für den Gast */
  const handlePreliminaryBill = async (table: TableData) => {
    setBusyAction('bill');
    try {
      const res = await fetch('/api/bills/preliminary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tableId: table.id, waiterName }),
      });
      const data = (await res.json()) as { error?: string };
      if (res.ok) {
        playConfirm();
        showToast('ok', 'Zwischenrechnung wurde gedruckt.');
      } else {
        showToast('err', data.error || 'Druck fehlgeschlagen.');
      }
    } catch {
      showToast('err', 'Drucker nicht erreichbar.');
    } finally {
      setBusyAction(null);
    }
  };

  /** Spec 6.7: X-Bon der eigenen Schicht */
  const handleXBon = async () => {
    setBusyAction('xbon');
    try {
      const res = await fetch('/api/reports/x-bon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waiterName }),
      });
      const data = (await res.json()) as { error?: string };
      if (res.ok) {
        playConfirm();
        showToast('ok', 'X-Bon wurde gedruckt. Die Kasse bleibt geöffnet.');
      } else {
        showToast('err', data.error || 'X-Bon fehlgeschlagen.');
      }
    } catch {
      showToast('err', 'Drucker nicht erreichbar.');
    } finally {
      setBusyAction(null);
    }
  };

  /** Spec 6.4: Storno-Dialog öffnen */
  const openVoidModal = async (table: TableData) => {
    setBusyAction('void');
    try {
      let orders: OrderDTO[] = [];
      const res = await fetch(`/api/orders?tableId=${table.id}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          orders = data;
        }
      }

      // Notfall-Fallback auf table.orders, falls Serverabfrage fehlschlug oder leer war
      if (orders.length === 0 && table.orders && Array.isArray(table.orders)) {
        orders = table.orders;
      }

      let active = orders.filter(
        (o) => o.status !== 'CANCELLED' && (isStornoEnabled ? true : o.status !== 'COMPLETED')
      );

      if (active.length === 0) {
        showToast('err', 'Keine stornierbaren Positionen gefunden.');
        return;
      }

      // Wenn Sofort-Storno aktiv ist: Nur die Artikel der noch nicht gedruckten Bestellung anzeigen
      if (isStornoEnabled) {
        const delayedOrders = active.filter(
          (o: any) => o.id === activeDelayedOrder?.order?.id || (o.delayRemainingSeconds && o.delayRemainingSeconds > 0) || o.isDelayed === true
        );
        if (delayedOrders.length > 0) {
          active = delayedOrders;
        }
      }

      setTableOrders(active);
      const initialItemIds = isStornoEnabled
        ? active.flatMap((o: any) => o.items || []).filter((i: any) => !i.isCancelled).map((i: any) => i.id)
        : [];
      setVoidItemIds(initialItemIds);
      setVoidPin('');
      setVoidReason(isStornoEnabled ? 'Fehleingabe (vor Bondruck)' : VOID_REASONS[0]);
      setVoidMarkUnpaid(false);
      setShowVoidModal(true);
    } catch (err) {
      console.warn('[openVoidModal] Fehler beim Laden, prüfe Fallback:', err);
      if (table.orders && Array.isArray(table.orders)) {
        let active = table.orders.filter(
          (o) => o.status !== 'CANCELLED' && (isStornoEnabled ? true : o.status !== 'COMPLETED')
        );
        if (active.length > 0) {
          if (isStornoEnabled) {
            const delayedOrders = active.filter(
              (o: any) => o.id === activeDelayedOrder?.order?.id || (o.delayRemainingSeconds && o.delayRemainingSeconds > 0) || o.isDelayed === true
            );
            if (delayedOrders.length > 0) {
              active = delayedOrders;
            }
          }

          setTableOrders(active);
          const initialItemIds = isStornoEnabled
            ? active.flatMap((o: any) => o.items || []).filter((i: any) => !i.isCancelled).map((i: any) => i.id)
            : [];
          setVoidItemIds(initialItemIds);
          setVoidPin('');
          setVoidReason(isStornoEnabled ? 'Fehleingabe (vor Bondruck)' : VOID_REASONS[0]);
          setVoidMarkUnpaid(false);
          setShowVoidModal(true);
          return;
        }
      }
      showToast('err', 'Positionen konnten nicht geladen werden.');

    } finally {
      setBusyAction(null);
    }
  };

  const submitVoid = async () => {
    if (voidItemIds.length === 0) {
      showToast('err', 'Bitte mindestens eine Position auswählen.');
      return;
    }
    const targetOrder = tableOrders.find((o) =>
      o.items.some((i) => voidItemIds.includes(i.id))
    );
    const orderId = targetOrder?.id || activeDelayedOrder?.order?.id;
    if (!orderId) return;


    setBusyAction('voidSubmit');
    try {
      const res = await fetch(`/api/orders/${orderId}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: voidPin,
          reason: voidReason,
          cancelledBy: waiterName,
          itemIds: voidItemIds,
          markAsUnpaid: voidMarkUnpaid,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        voidedItems?: number;
        ticketsGenerated?: number;
        refundGrossCents?: number;
        refundAmount?: number;
      };
      if (res.ok) {
        playVoidAlert();
        if (data.refundGrossCents && data.refundGrossCents > 0) {
          showToast(
            'ok',
            `Storno verbucht! Bitte ${formatCents(data.refundGrossCents)} in bar an den Gast auszahlen.`
          );
        } else {
          showToast(
            'ok',
            data.ticketsGenerated && data.ticketsGenerated > 0
              ? `${data.voidedItems} Position(en) storniert. Storno-Bon gedruckt.`
              : `${data.voidedItems} Position(en) vor Druck storniert.`
          );
        }
        setShowVoidModal(false);
        setSelectedTable(null);
        void fetchTables();
      } else {
        showToast('err', data.error || 'Storno fehlgeschlagen.');
      }
    } catch {
      showToast('err', 'Verbindungsfehler beim Storno.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveWaiterName = (name: string) => {
    const finalName = name.trim();
    if (!finalName || finalName.length < 2 || finalName.toLowerCase() === 'bedienung') {
      setWaiterError('Bitte gib deinen Namen ein (mindestens 2 Zeichen).');
      return;
    }
    setWaiterError('');
    localStorage.setItem('pos_waiter_name', finalName);
    setWaiterName(finalName);
    setShowWaiterPrompt(false);

    // Live-Übertragung an Server & Admin-Geräteübersicht
    socket?.emit('device:waiter_update', { waiterName: finalName });

    // Erst NACH erfolgreicher Namenseingabe: Tischnummern-Ziffernblock öffnen (wenn Auto-Öffnen aktiv ist)
    if (autoReopenKeypad) {
      setShowTableKeypadModal(true);
    }

    // Bedienung serverseitig anmelden, damit sie in der Schichtabrechnung und
    // in der Trinkgeldverteilung auftaucht.
    void fetch('/api/waiters/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: finalName }),
    }).catch(() => undefined);
  };

  const handleLogoutWaiter = () => {
    setShowLogoutConfirmModal(true);
  };

  const handlePerformLogout = async (mode: 'PAUSE' | 'FULL') => {
    try {
      if (waiterName && waiterName !== 'Bedienung') {
        await fetch('/api/waiters/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: waiterName, mode }),
        });
      }
    } catch (e) {
      console.error('Logout error:', e);
    }
    localStorage.removeItem('pos_waiter_name');
    setWaiterName('Bedienung');
    setInputWaiterName('');
    socket?.emit('device:waiter_update', { waiterName: null });
    setWaiterError('');
    setShowLogoutConfirmModal(false);
    setShowWaiterPrompt(false);
    if (mode === 'PAUSE') {
      showToast('ok', 'Pause gestartet. Bildschirm gesperrt.');
    } else {
      showToast('ok', 'Schicht beendet und abgemeldet.');
    }
  };

  const myTablesCount = tables.filter(
    (t) => t.activeWaiterName === waiterName || t.orders?.some((o) => o.waiterName === waiterName)
  ).length;

  const filteredTables = tables
    .filter((t) => {
      if (filter === 'OCCUPIED' && t.openItemCount === 0) return false;
      if (filter === 'FREE' && t.openItemCount > 0) return false;
      if (filter === 'MY_TABLES') {
        const isMine =
          t.activeWaiterName === waiterName ||
          t.orders?.some((o) => o.waiterName === waiterName);
        if (!isMine) return false;
      }
      if (search && !t.label.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    })
    .sort((a, b) => {
      if (filter === 'MY_TABLES') {
        const aTime = a.orders?.[0]?.createdAt ? new Date(a.orders[0].createdAt).getTime() : 0;
        const bTime = b.orders?.[0]?.createdAt ? new Date(b.orders[0].createdAt).getTime() : 0;
        return bTime - aTime;
      }
      return a.tableNumber - b.tableNumber;
    });

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden bg-slate-950 safe-top">
      {/* Offline-Warnbanner falls WLAN abbricht */}
      {!isOnline && (
        <div className="bg-rose-600 text-white px-3 py-1.5 text-center text-xs font-black tracking-wide flex items-center justify-center gap-2 shadow-lg animate-pulse shrink-0">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>WLAN getrennt – Keine Verbindung zur Kasse!</span>
        </div>
      )}

      {/* Top Waiter Bar (56px Daumen-Leiste) */}
      <div className="h-14 px-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-1.5 shadow-md shrink-0">
        {/* Menü 44x44 */}
        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new CustomEvent('openbon:open_menu'));
          }}
          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition active:scale-95 shrink-0"
          title="Menü öffnen"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Namensfeld mit WLAN-Status */}
        <button
          type="button"
          onClick={() => {
            setInputWaiterName(waiterName);
            setShowWaiterPrompt(true);
          }}
          className="flex-1 h-11 px-3 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl flex items-center justify-between gap-2 transition active:scale-95 overflow-hidden min-w-0"
          title={`Angemeldet als ${waiterName} (Klicken zum Wechseln)`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <UserCheck className="w-4 h-4 text-blue-400 shrink-0" />
            <span className="font-extrabold text-sm text-slate-100 truncate">{waiterName}</span>
          </div>
          <div className="shrink-0 flex items-center" title={isOnline ? 'WLAN OK' : 'Offline'}>
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
            )}
          </div>
        </button>

        {/* Historie 44x44 */}
        <button
          type="button"
          onClick={() => setShowHistoryModal(true)}
          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-blue-400 hover:text-blue-300 flex items-center justify-center transition active:scale-95 shrink-0 shadow-sm"
          title="Alle vergangenen Bestellungen dieser Bedienung anzeigen"
        >
          <History className="w-5 h-5" />
        </button>

        {/* Abrechnung/Geldbörse (X-Bon) 44x44 */}
        <button
          type="button"
          onClick={handleOpenXBon}
          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-emerald-400 hover:text-emerald-300 flex items-center justify-center transition active:scale-95 shrink-0 shadow-sm"
          title="Aktueller Schicht-Zwischenstand & Bargeld-Soll im Geldbeutel"
        >
          <Wallet className="w-5 h-5" />
        </button>

        {/* Stumm-Knopf 44x44 */}
        <button
          type="button"
          onClick={() => {
            const next = !soundMuted;
            setSoundMuted(next);
            setAudioMuted(next);
            if (!next) {
              setTimeout(() => playConfirm(), 50);
            }
          }}
          className={`w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition active:scale-95 shrink-0 ${
            soundMuted
              ? 'waiter-mute-btn'
              : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
          }`}
          title={soundMuted ? 'Ton ist stummgeschaltet (Klicken zum Einschalten)' : 'Ton ist aktiv (Klicken zum Stummschalten)'}
        >
          {soundMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>
      </div>

      {/* Suche & Filter-Leiste (>=40px Filter-Pills, kein Abschneiden auf 360px) */}
      <div className="p-2 bg-slate-900/60 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center gap-1.5 shrink-0">
        <div className="relative flex-1 min-w-[140px] h-10">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Tisch suchen …"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 font-semibold"
          />
        </div>

        <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => setFilter('ALL')}
            className={`min-h-[38px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition touch-manipulation ${
              filter === 'ALL' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            Alle ({tables.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('MY_TABLES')}
            className={`min-h-[38px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition touch-manipulation ${
              filter === 'MY_TABLES' ? 'bg-purple-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            Meine ({myTablesCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('OCCUPIED')}
            className={`min-h-[38px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition touch-manipulation ${
              filter === 'OCCUPIED' ? 'bg-amber-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            Offen ({tables.filter((t) => t.openItemCount > 0).length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('FREE')}
            className={`min-h-[38px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition touch-manipulation ${
              filter === 'FREE' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            Frei ({tables.filter((t) => t.openItemCount === 0).length})
          </button>
        </div>
      </div>

      {/* Responsives Tischraster: 3 Spalten (5") -> 4 (7"-8") -> 5 (10") -> 6 (12"-13") */}
      <div className="flex-1 overflow-y-auto p-2 sm:p-3 pb-4 min-h-0">
        {loading ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-slate-400">
            <RefreshCw className="w-8 h-8 animate-spin text-blue-500" />
            <p className="text-sm font-semibold">Lade Tischplan …</p>
          </div>
        ) : filteredTables.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-slate-400">
            <p className="text-sm font-semibold">Keine Tische gefunden.</p>
          </div>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2">
            {filteredTables.map((table) => {
              const isOccupied = table.openItemCount > 0;
              return (
                <div
                  key={table.id}
                  onClick={() => setSelectedTable(table)}
                  className={`relative rounded-xl p-2 cursor-pointer transition-all duration-150 active:scale-95 flex flex-col justify-between h-[92px] min-h-[92px] border ${
                    isOccupied
                      ? 'waiter-table-open shadow-sm'
                      : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <h3 className="font-extrabold text-[13px] sm:text-sm text-slate-100 truncate leading-tight">
                      {table.label}
                    </h3>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isOccupied ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'
                      }`}
                    />
                  </div>

                  {table.activeWaiterName && (
                    <p className="text-[10px] text-slate-400 truncate -mt-1">
                      {table.activeWaiterName}
                    </p>
                  )}

                  <div className="pt-1 border-t border-slate-800/60 flex items-center justify-between mt-auto">
                    {isOccupied ? (
                      <>
                        <span className="text-[10px] font-bold text-amber-400/90">
                          {table.openItemCount} Pos.
                        </span>
                        <span className="text-xs font-black text-amber-300 font-mono">
                          {formatCents(table.openGrossAmount)}
                        </span>
                      </>
                    ) : (
                      <span className="text-[10px] font-bold text-emerald-400">Frei</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Tischnummern-Schnellwahl im Flex-Flow mit Safe-Area */}
      <div className="flex-none p-2 sm:p-2.5 bg-slate-900/95 backdrop-blur-md border-t border-slate-800 shadow-[0_-6px_16px_rgba(0,0,0,0.45)] flex justify-center safe-bottom">
        <button
          type="button"
          onClick={() => {
            triggerHapticFeedback();
            setKeypadTableNumber(directTableNumber || '');
            setShowTableKeypadModal(true);
          }}
          className="w-full max-w-xl min-h-[52px] px-4 bg-blue-600 hover:bg-blue-500 active:scale-[0.98] touch-manipulation text-white font-extrabold text-base rounded-2xl shadow-lg flex items-center justify-center gap-2.5 transition"
        >
          <Hash className="w-5 h-5" />
          <span>Tischnummer eingeben</span>
        </button>
      </div>

      {/* Table Action Bottom Sheet / Modal */}
      {selectedTable && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="bg-slate-900 border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-3xl p-5 w-full max-w-lg max-h-[92dvh] overflow-y-auto shadow-2xl space-y-4 animate-in slide-in-from-bottom duration-150 safe-bottom">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div>
                <span className="text-xs font-mono text-slate-400">
                  Tischnummer #{selectedTable.tableNumber}
                </span>
                <h3 className="text-xl font-black text-white">{selectedTable.label}</h3>
              </div>
              <button
                onClick={() => setSelectedTable(null)}
                className="touch-target p-2 text-slate-400 hover:text-white rounded-xl bg-slate-800 flex items-center justify-center"
                aria-label="Schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Table Financial Summary */}
            <div className="bg-slate-950 rounded-xl p-4 border border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-400 block font-semibold">Offener Betrag:</span>
                <span className="text-2xl font-black text-white">
                  {formatCents(selectedTable.openGrossAmount)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-400 block font-semibold">Offene Positionen:</span>
                <span className="text-lg font-black text-amber-400">
                  {selectedTable.openItemCount} Artikel
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                onClick={() => router.push(`/waiter/payment?tableId=${selectedTable.id}&waiterName=${encodeURIComponent(waiterName)}`)}
                className={`h-14 rounded-[14px] font-black text-sm flex items-center justify-center gap-2 transition ${
                  selectedTable.openItemCount > 0
                    ? 'bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white shadow-lg shadow-emerald-950/50'
                    : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                }`}
                disabled={selectedTable.openItemCount === 0}
              >
                <CreditCard className="w-5 h-5" />
                <span>Kassieren</span>
              </button>

              <button
                onClick={() => router.push(`/waiter/order?tableId=${selectedTable.id}&waiterName=${encodeURIComponent(waiterName)}`)}
                className="h-14 bg-blue-600 hover:bg-blue-500 active:scale-95 text-white rounded-[14px] font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-950/50 transition"
              >
                <PlusCircle className="w-5 h-5" />
                <span>Bestellen</span>
              </button>
            </div>

            {/* Spec 6.4 / 6.6 / 6.7 / 6.10: Schnellfunktionen am Tisch */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleRepeatRound(selectedTable)}
                disabled={busyAction !== null || selectedTable.openItemCount === 0}
                className="touch-target min-h-[48px] bg-slate-800 border border-slate-700 hover:border-emerald-500 text-slate-100 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition active:scale-95 disabled:opacity-40"
                title="Letzte Runde noch einmal bestellen"
              >
                <Repeat className="w-4 h-4 text-emerald-400" />
                <span>Gleiche Runde</span>
              </button>

              <button
                type="button"
                onClick={() => void handlePreliminaryBill(selectedTable)}
                disabled={busyAction !== null || selectedTable.openItemCount === 0}
                className="touch-target min-h-[48px] bg-slate-800 border border-slate-700 hover:border-amber-500 text-slate-100 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition active:scale-95 disabled:opacity-40"
                title="Zwischenrechnung für den Gast drucken"
              >
                <Receipt className="w-4 h-4 text-amber-400" />
                <span>Zwischenrechnung</span>
              </button>

              <button
                type="button"
                onClick={() => void openVoidModal(selectedTable)}
                disabled={busyAction !== null || !isStornoEnabled}
                className={`touch-target min-h-[48px] rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed ${
                  isStornoEnabled
                    ? 'bg-rose-600 hover:bg-rose-500 text-white border border-rose-400 shadow'
                    : 'bg-rose-950/60 border border-rose-800 text-rose-200'
                }`}
                title={
                  !config?.enableOrderPrintDelay
                    ? 'Storno deaktiviert (Bestellverzögerung nicht aktiv)'
                    : !activeDelayedOrder || activeDelayedOrder.remainingSeconds <= 0
                    ? 'Stornozeitfenster abgelaufen (Bon bereits im Druck)'
                    : `Storno möglich (${activeDelayedOrder.remainingSeconds}s verbleibend)`
                }
              >
                <Ban className="w-4 h-4" />
                <span>
                  {activeDelayedOrder && activeDelayedOrder.remainingSeconds > 0
                    ? `Storno (${activeDelayedOrder.remainingSeconds}s)`
                    : 'Storno'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTransferMode('TRANSFER');
                  setTargetTableId('');
                  setTransferSearch('');
                  setShowTransferModal(true);
                }}
                disabled={busyAction !== null || selectedTable.openItemCount === 0}
                className="touch-target min-h-[48px] bg-slate-800 border border-slate-700 hover:border-blue-500 text-slate-100 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition active:scale-95 disabled:opacity-40"
              >
                <ArrowRightLeft className="w-4 h-4 text-blue-400" />
                <span>Umbuchen</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTransferMode('MERGE');
                  setTargetTableId('');
                  setTransferSearch('');
                  setShowTransferModal(true);
                }}
                disabled={busyAction !== null || selectedTable.openItemCount === 0}
                className="touch-target min-h-[48px] bg-slate-800 border border-slate-700 hover:border-amber-500 text-slate-100 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition active:scale-95 disabled:opacity-40"
              >
                <GitMerge className="w-4 h-4 text-amber-400" />
                <span>Zusammenlegen</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTableHistoryTarget({ id: selectedTable.id, label: selectedTable.label });
                }}
                className="touch-target min-h-[48px] bg-slate-800 border border-slate-700 hover:border-blue-500 text-slate-100 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition active:scale-95"
              >
                <History className="w-4 h-4 text-blue-400" />
                <span>Bestellverlauf</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Spec 5: Tisch Umbuchung / Zusammenlegung Modal */}
      {showTransferModal && selectedTable && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/85 backdrop-blur-sm animate-in fade-in">
          <div className="bg-slate-900 border-t sm:border border-slate-700 rounded-t-2xl sm:rounded-2xl p-5 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-blue-600/20 text-blue-400 rounded-xl border border-blue-700">
                  {transferMode === 'TRANSFER' ? <ArrowRightLeft className="w-5 h-5" /> : <GitMerge className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="font-black text-lg text-white">
                    {transferMode === 'TRANSFER' ? 'Tisch umbuchen (Umzug)' : 'Tische zusammenlegen (Merge)'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Von: {selectedTable.label} ({selectedTable.openItemCount} offene Posten)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowTransferModal(false)}
                className="touch-target p-2 text-slate-400 rounded-xl bg-slate-800 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              <label className="text-xs text-slate-400 font-bold block">Zieltisch antippen:</label>
              <input
                type="text"
                value={transferSearch}
                onChange={(e) => setTransferSearch(e.target.value)}
                placeholder="Tischnummer filtern …"
                className="w-full min-h-[42px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-semibold"
              />
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-[42dvh] overflow-y-auto pr-0.5">
                {tables
                  .filter(
                    (t) =>
                      t.id !== selectedTable.id &&
                      (!transferSearch.trim() ||
                        String(t.tableNumber).includes(transferSearch.trim()) ||
                        t.label.toLowerCase().includes(transferSearch.trim().toLowerCase()))
                  )
                  .map((t) => {
                    const active = targetTableId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          triggerHapticFeedback();
                          setTargetTableId(t.id);
                        }}
                        className={`min-h-[52px] p-2 rounded-xl border text-center flex flex-col items-center justify-center transition touch-manipulation ${
                          active
                            ? 'bg-blue-600 border-blue-400 text-white shadow'
                            : t.openItemCount > 0
                            ? 'bg-amber-950/50 border-amber-700 text-amber-200'
                            : 'bg-slate-950 border-slate-800 text-slate-200 hover:border-slate-600'
                        }`}
                      >
                        <span className="font-black text-xs leading-tight truncate max-w-full">{t.label}</span>
                        <span className={`text-[10px] ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                          {t.openItemCount > 0 ? `${t.openItemCount} Pos.` : 'Frei'}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setShowTransferModal(false)}
                className="px-4 py-2.5 rounded-xl text-slate-400 hover:text-white text-xs font-bold"
              >
                Abbrechen
              </button>
              <button
                onClick={async () => {
                  if (!targetTableId) {
                    showToast('err', 'Bitte einen Zieltisch auswählen.');
                    return;
                  }
                  setBusyAction('transfer');
                  try {
                    const endpoint = transferMode === 'TRANSFER' ? '/api/tables/transfer' : '/api/tables/merge';
                    const res = await fetch(endpoint, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        sourceTableId: selectedTable.id,
                        targetTableId,
                        waiterName,
                      }),
                    });
                    const data = await res.json();
                    if (res.ok) {
                      playConfirm();
                      showToast('ok', data.message || 'Aktion erfolgreich durchgeführt.');
                      setShowTransferModal(false);
                      setSelectedTable(null);
                      setTargetTableId('');
                      fetchTables();
                    } else {
                      showToast('err', data.error || 'Aktion fehlgeschlagen.');
                    }
                  } catch {
                    showToast('err', 'Verbindung zum Server fehlgeschlagen.');
                  } finally {
                    setBusyAction(null);
                  }
                }}
                disabled={!targetTableId || busyAction !== null}
                className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-black px-5 py-2.5 rounded-xl text-xs transition shadow"
              >
                {transferMode === 'TRANSFER' ? 'Jetzt umbuchen' : 'Jetzt zusammenlegen'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Spec 6.4: Storno-Dialog mit PIN und Pflicht-Stornogrund */}
      {showVoidModal && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/85 backdrop-blur-sm">
          <div className="bg-slate-900 border-t sm:border border-rose-900 rounded-t-2xl sm:rounded-2xl p-5 w-full max-w-lg shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-rose-600/20 text-rose-400 rounded-xl border border-rose-700">
                  <Ban className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-lg text-white">
                    {isStornoEnabled ? 'Sofort-Storno (vor Druck)' : 'Positionen stornieren'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {isStornoEnabled
                      ? `Noch ${activeDelayedOrder?.remainingSeconds ?? 0}s bis zum Bondruck – keine Admin-PIN nötig`
                      : 'Erzeugt einen Storno-Bon in der Station'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowVoidModal(false)}
                className="touch-target p-2 text-slate-400 rounded-xl bg-slate-800 flex items-center justify-center"
                aria-label="Schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isStornoEnabled && (
              <div className="p-3 bg-blue-950/60 border border-blue-800 rounded-2xl flex items-center justify-between text-xs font-bold text-blue-200">
                <span className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>Wähle die fehlerhaften Artikel zum Stornieren aus:</span>
                </span>
                <span className="px-2 py-0.5 bg-blue-600 rounded-lg text-white font-mono shrink-0">
                  {activeDelayedOrder?.remainingSeconds ?? 0}s verbleibend
                </span>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-extrabold text-slate-400 uppercase tracking-wider">
                Zu stornierende Positionen
              </div>
              {tableOrders.flatMap((o) => o.items).filter((i) => !i.isCancelled).length === 0 ? (
                <p className="text-sm text-slate-500 font-semibold py-4 text-center">
                  Keine stornierbaren Positionen.
                </p>
              ) : (
                tableOrders.map((order) =>
                  order.items
                    .filter((i) => !i.isCancelled)
                    .map((item) => {
                      const checked = voidItemIds.includes(item.id);
                      const locked = !isStornoEnabled && item.paidQuantity > 0;
                      return (
                        <button
                          key={item.id}
                          disabled={locked}
                          onClick={() =>
                            setVoidItemIds((prev) =>
                              prev.includes(item.id)
                                ? prev.filter((x) => x !== item.id)
                                : [...prev, item.id]
                            )
                          }
                          className={`w-full text-left p-3 rounded-2xl border-2 flex items-center justify-between transition ${
                            locked
                              ? 'bg-slate-950 border-slate-800 opacity-40 cursor-not-allowed'
                              : checked
                                ? 'bg-rose-950/60 border-rose-500'
                                : 'bg-slate-950 border-slate-800'
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block font-bold text-sm text-white truncate">
                              {item.quantity}x {item.productName}
                            </span>
                            <span className="block text-[11px] text-slate-400 font-semibold">
                              Bon #{order.orderNumber}
                              {locked
                                ? ' · bereits kassiert'
                                : item.paidQuantity > 0
                                ? ` · Bar-Erstattung an Gast: ${formatCents((item.unitPriceCents + (item.depositCents || 0)) * item.quantity)}`
                                : ''}
                            </span>
                          </span>
                          {checked && <CheckCircle2 className="w-5 h-5 text-rose-400 shrink-0" />}
                        </button>
                      );
                    })
                )
              )}
            </div>

            <div>
              <label className="text-xs font-extrabold text-slate-400 uppercase tracking-wider block mb-1.5">
                Stornogrund (Pflicht)
              </label>
              <div className="grid grid-cols-2 gap-2">
                {VOID_REASONS.map((r) => (
                  <button
                    key={r}
                    onClick={() => setVoidReason(r)}
                    className={`touch-target rounded-2xl text-xs font-bold border px-2 ${
                      voidReason === r
                        ? 'bg-rose-600 text-white border-rose-500'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center justify-between p-3 bg-slate-950 rounded-2xl border border-slate-800">
              <span className="text-xs font-bold text-slate-300">
                Als „Nicht bezahlt“ für Schwund-Statistik buchen
              </span>
              <input
                type="checkbox"
                checked={voidMarkUnpaid}
                onChange={(e) => setVoidMarkUnpaid(e.target.checked)}
                className="w-5 h-5 rounded bg-slate-800 border-slate-700"
              />
            </label>

            {!isStornoEnabled && (
              <div>
                <label className="text-xs font-extrabold text-slate-400 uppercase tracking-wider block mb-1.5">
                  Admin- oder Kassen-PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  value={voidPin}
                  onChange={(e) => setVoidPin(e.target.value)}
                  placeholder="••••"
                  className="w-full bg-slate-950 border border-slate-700 rounded-2xl px-4 py-3 text-lg font-mono font-bold text-white tracking-[0.4em] text-center focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
            )}

            {(() => {
              const selectedRefundCents = tableOrders
                .flatMap((o) => o.items || [])
                .filter((i: any) => voidItemIds.includes(i.id) && i.paidQuantity > 0)
                .reduce((sum: number, i: any) => sum + (i.unitPriceCents + (i.depositCents || 0)) * Math.min(i.paidQuantity, i.quantity), 0);

              if (selectedRefundCents <= 0) return null;
              return (
                <div className="p-3 bg-amber-950/70 border-2 border-amber-500/80 rounded-2xl flex items-center justify-between text-xs font-bold text-amber-200 shadow-lg shadow-amber-950/50">
                  <span className="flex items-center gap-2">
                    <Banknote className="w-5 h-5 text-amber-400 shrink-0" />
                    <span>Bar an den Gast auszahlen:</span>
                  </span>
                  <span className="px-3 py-1 bg-amber-400 text-slate-950 font-black rounded-xl text-base font-mono">
                    {formatCents(selectedRefundCents)}
                  </span>
                </div>
              );
            })()}

            <button
              onClick={() => void submitVoid()}
              disabled={busyAction === 'voidSubmit' || voidItemIds.length === 0 || (!isStornoEnabled && !voidPin)}
              className="w-full h-14 bg-rose-600 hover:bg-rose-500 text-white rounded-2xl font-black text-sm flex items-center justify-center gap-2 disabled:bg-slate-800 disabled:text-slate-500 transition shadow-lg shadow-rose-950/50"
            >
              <AlertTriangle className="w-5 h-5" />
              <span>
                {busyAction === 'voidSubmit'
                  ? 'Storniere...'
                  : (() => {
                      const refundCents = tableOrders
                        .flatMap((o) => o.items || [])
                        .filter((i: any) => voidItemIds.includes(i.id) && i.paidQuantity > 0)
                        .reduce((sum: number, i: any) => sum + (i.unitPriceCents + (i.depositCents || 0)) * Math.min(i.paidQuantity, i.quantity), 0);
                      return refundCents > 0
                        ? `Stornieren & ${formatCents(refundCents)} auszahlen`
                        : `${voidItemIds.length} Position(en) ${isStornoEnabled ? 'vor Druck ' : ''}stornieren`;
                    })()}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Einheitliches globales Toast-System aktiv (kein lokaler Überlappungs-Toast) */}

      {/* Waiter Name Prompt Modal */}
      {showWaiterPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 max-w-sm w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-blue-600/20 text-blue-400 rounded-xl border border-blue-500/30">
                  <UserCheck className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-extrabold text-lg text-white">Bedienungsname</h3>
                  <p className="text-xs text-slate-400">Wer bedient gerade an diesem Smartphone?</p>
                </div>
              </div>
              {waiterName !== 'Bedienung' && (
                <button
                  type="button"
                  onClick={() => {
                    setWaiterError('');
                    setShowWaiterPrompt(false);
                  }}
                  className="p-2 text-slate-400 hover:text-white rounded-xl bg-slate-800 hover:bg-slate-700 transition"
                  title="Schließen"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>

            {waiterName && waiterName !== 'Bedienung' && (
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-blue-950/70 border border-blue-800/80 text-xs text-blue-300">
                <span className="flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-blue-400" />
                  <span>Aktuell aktiv: <strong className="text-white">{waiterName}</strong></span>
                </span>
                <span className="text-[10px] text-blue-400/80 font-semibold uppercase tracking-wider">Schicht läuft</span>
              </div>
            )}

            <div>
              <input
                type="text"
                autoFocus
                placeholder="z. B. Lisa, Johannes, Max"
                value={inputWaiterName}
                onChange={(e) => {
                  setInputWaiterName(e.target.value);
                  if (waiterError) setWaiterError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveWaiterName(inputWaiterName);
                }}
                className="w-full bg-slate-950 border border-slate-700 rounded-2xl px-4 py-3 text-sm text-white font-bold placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {waiterError && (
                <p className="text-xs font-bold text-rose-400 mt-2 flex items-center gap-1.5 animate-in fade-in">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{waiterError}</span>
                </p>
              )}
            </div>

            {/* Quick Suggestions & Registered Waiters */}
            <div>
              <p className="text-[11px] font-bold text-slate-400 mb-2 uppercase tracking-wider">
                {availableWaiters.length > 0 ? 'Mitarbeiter auswählen:' : 'Schnellauswahl:'}
              </p>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                {(availableWaiters.length > 0
                  ? availableWaiters
                  : ['Lisa', 'Max', 'Johannes', 'Anna', 'Thomas', 'Sophie']
                ).map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      setInputWaiterName(name);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 border ${
                      name === waiterName
                        ? 'bg-blue-600 text-white border-blue-400 shadow-md'
                        : 'bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-200 border-slate-700 hover:border-blue-500'
                    }`}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              {waiterName && waiterName !== 'Bedienung' && (
                <button
                  type="button"
                  onClick={() => setShowLogoutConfirmModal(true)}
                  className="h-12 px-3.5 bg-slate-800 hover:bg-rose-950/60 text-slate-300 hover:text-rose-300 border border-slate-700 hover:border-rose-800 active:scale-95 rounded-2xl font-bold text-xs transition flex items-center justify-center gap-1.5 shrink-0"
                  title="Schicht beenden oder Bildschirmsperre für Pause aktivieren"
                >
                  <LogOut className="w-4 h-4 text-rose-400" />
                  <span>Abmelden</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSaveWaiterName(inputWaiterName)}
                className="flex-1 h-12 bg-blue-600 hover:bg-blue-500 active:scale-95 text-white rounded-2xl font-black text-sm shadow-lg shadow-blue-950/50 transition flex items-center justify-center gap-2"
              >
                <UserCheck className="w-4 h-4" />
                <span>{waiterName && waiterName !== 'Bedienung' ? 'Wechseln & Weiter' : 'Anmelden & Weiter'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Abmelde-Auswahl Modal (Pause vs. Schicht beenden) */}
      {showLogoutConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 max-w-sm w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-amber-500/20 text-amber-400 rounded-xl border border-amber-500/30">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-base text-white">Abmelden oder Pause?</h3>
                  <p className="text-xs text-slate-400">Bedienung: <strong className="text-white">{waiterName}</strong></p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLogoutConfirmModal(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-xl bg-slate-800 hover:bg-slate-700 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {/* Option 1: Kurze Pause */}
              <button
                type="button"
                onClick={() => handlePerformLogout('PAUSE')}
                className="w-full p-4 rounded-2xl bg-slate-950 hover:bg-amber-950/40 border border-slate-800 hover:border-amber-600 text-left transition group active:scale-95"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-amber-500/10 group-hover:bg-amber-500/20 text-amber-400 rounded-xl border border-amber-500/30 shrink-0">
                    <PauseCircle className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-black text-sm text-white group-hover:text-amber-300">
                      Kurze Pause (Nur sperren)
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5 leading-snug">
                      Sperrt das Gerät. Schicht-ID und Arbeitszeit laufen weiter.
                    </div>
                  </div>
                </div>
              </button>

              {/* Option 2: Schicht ganz beenden */}
              <button
                type="button"
                onClick={() => handlePerformLogout('FULL')}
                className="w-full p-4 rounded-2xl bg-slate-950 hover:bg-rose-950/40 border border-slate-800 hover:border-rose-600 text-left transition group active:scale-95"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-rose-500/10 group-hover:bg-rose-500/20 text-rose-400 rounded-xl border border-rose-500/30 shrink-0">
                    <LogOut className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-black text-sm text-white group-hover:text-rose-300">
                      Schicht beenden (Ganz abmelden)
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5 leading-snug">
                      Speichert Abmeldezeit. Bei Neuanmeldung wird eine neue Schicht-ID angelegt.
                    </div>
                  </div>
                </div>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowLogoutConfirmModal(false)}
              className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition"
            >
              Abbrechen (Weiterarbeiten)
            </button>
          </div>
        </div>
      )}

      {/* Touch-Keypad Modal für Tischnummern (0-9) mit Bestellen & Kassieren */}
      {showTableKeypadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-4 sm:p-5 max-w-sm w-full max-h-[92dvh] overflow-y-auto shadow-2xl space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800 gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Hash className="w-5 h-5 text-blue-400 shrink-0" />
                <h3 className="font-extrabold text-sm sm:text-base text-white truncate">Tischnummer</h3>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const next = !autoReopenKeypad;
                    setAutoReopenKeypad(next);
                    localStorage.setItem('openbon_auto_open_table_keypad', next ? '1' : '0');
                  }}
                  className={`px-2.5 min-h-[36px] rounded-xl text-[11px] font-bold border flex items-center gap-1 transition ${
                    autoReopenKeypad
                      ? 'bg-blue-600/30 text-blue-300 border-blue-500/80'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                  title="Automatisch nach Bestellung/Kassieren wieder öffnen"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                  <span>Auto: {autoReopenKeypad ? 'AN' : 'AUS'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowTableKeypadModal(false)}
                  className="w-10 h-10 rounded-xl bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center"
                  aria-label="Schließen"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="bg-slate-950 border-2 border-blue-500 rounded-2xl p-3 text-center">
              <span className="text-[11px] text-slate-400 font-bold block">Ausgewählter Tisch</span>
              <div className="text-2xl sm:text-3xl font-black font-mono text-amber-300 min-h-[34px]">
                {keypadTableNumber ? `Tisch ${keypadTableNumber}` : '—'}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => {
                    triggerHapticFeedback();
                    if (keypadTableNumber.length < 4) {
                      setKeypadTableNumber((prev) => `${prev}${digit}`);
                    }
                  }}
                  className="min-h-[48px] sm:min-h-[54px] rounded-xl bg-slate-800 hover:bg-slate-700 active:bg-blue-600 text-white font-mono font-black text-xl sm:text-2xl shadow transition active:scale-95 touch-manipulation flex items-center justify-center border border-slate-700"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  triggerHapticFeedback();
                  setKeypadTableNumber('');
                }}
                className="min-h-[48px] sm:min-h-[54px] rounded-xl bg-slate-800/60 hover:bg-slate-800 text-rose-400 font-bold text-sm transition active:scale-95 touch-manipulation flex items-center justify-center border border-slate-700"
              >
                C
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHapticFeedback();
                  if (keypadTableNumber.length < 4) {
                    setKeypadTableNumber((prev) => `${prev}0`);
                  }
                }}
                className="min-h-[48px] sm:min-h-[54px] rounded-xl bg-slate-800 hover:bg-slate-700 active:bg-blue-600 text-white font-mono font-black text-xl sm:text-2xl shadow transition active:scale-95 touch-manipulation flex items-center justify-center border border-slate-700"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHapticFeedback();
                  setKeypadTableNumber((prev) => prev.slice(0, -1));
                }}
                className="min-h-[48px] sm:min-h-[54px] rounded-xl bg-slate-800/60 hover:bg-slate-800 text-amber-400 font-bold transition active:scale-95 touch-manipulation flex items-center justify-center border border-slate-700"
                aria-label="Letzte Ziffer löschen"
              >
                <Delete className="w-5 h-5 text-amber-400" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!keypadTableNumber || isCreatingTable}
                onClick={() => void openTableFromNumber(keypadTableNumber, 'order')}
                className="min-h-[52px] bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-600 text-white rounded-2xl font-black text-sm shadow transition active:scale-95 touch-manipulation flex items-center justify-center gap-1.5"
              >
                <PlusCircle className="w-4 h-4 shrink-0" />
                <span>Bestellen</span>
              </button>
              <button
                type="button"
                disabled={!keypadTableNumber || isCreatingTable}
                onClick={() => void openTableFromNumber(keypadTableNumber, 'payment')}
                className="min-h-[52px] bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-600 text-white rounded-2xl font-black text-sm shadow transition active:scale-95 touch-manipulation flex items-center justify-center gap-1.5"
              >
                <CreditCard className="w-4 h-4 shrink-0" />
                <span>Kassieren</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* X-Bon (Zwischenstand) Modal */}
      {showXBonModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Wallet className="w-5 h-5 text-emerald-400" />
                <h3 className="font-bold text-lg text-white">Mein Zwischenstand (X-Bon)</h3>
              </div>
              <button
                onClick={() => setShowXBonModal(false)}
                className="p-2 text-slate-400 hover:text-white rounded-xl bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingXBon ? (
              <div className="py-8 text-center text-slate-400 text-sm flex flex-col items-center gap-2">
                <RefreshCw className="w-6 h-6 animate-spin text-emerald-500" />
                <span>Berechne aktuellen Zwischenstand...</span>
              </div>
            ) : !xBonData ? (
              <div className="py-6 text-center text-slate-400 text-sm">
                Keine Daten für diesen Abrechnungszeitraum vorhanden.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-400 bg-slate-950 p-3 rounded-2xl border border-slate-800">
                  <span>Bedienung: <strong className="text-white">{waiterName}</strong></span>
                  <span>Schicht-Periode: <strong className="text-white">#{xBonData.periodNumber || 1}</strong></span>
                </div>

                {/* Großes Bar-Soll Highlight */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-950/80 to-slate-900 border border-emerald-500/60 shadow-lg text-center space-y-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                    Bargeld-Soll im Geldbeutel
                  </div>
                  <div className="text-3xl font-black font-mono text-emerald-300">
                    {formatCurrency(xBonData.totalCash || 0)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Dieser Betrag muss sich aktuell in bar bei Ihnen befinden.
                  </div>
                </div>

                {/* Kennzahlen Grid */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                    <span className="text-slate-400 block mb-0.5">Gesamtumsatz (Brutto)</span>
                    <span className="font-bold text-white font-mono text-sm">
                      {formatCurrency(xBonData.totalGross || 0)}
                    </span>
                  </div>

                  <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                    <span className="text-slate-400 block mb-0.5">Kartenzahlungen</span>
                    <span className="font-bold text-blue-400 font-mono text-sm">
                      {formatCurrency(xBonData.totalCard || 0)}
                    </span>
                  </div>

                  <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                    <span className="text-slate-400 block mb-0.5">Trinkgeld erhalten</span>
                    <span className="font-bold text-amber-400 font-mono text-sm">
                      {formatCurrency(xBonData.totalTips || 0)}
                    </span>
                  </div>

                  <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                    <span className="text-slate-400 block mb-0.5">Ausbezahltes Pfand</span>
                    <span className="font-bold text-rose-400 font-mono text-sm">
                      {formatCurrency(xBonData.totalDepositReturned || 0)}
                    </span>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 bg-slate-950/60 p-2.5 rounded-xl border border-slate-800 text-center">
                  Abgeschlossene Kassiervorgänge: <strong>{xBonData.transactionCount || 0}</strong> · X-Bon schließt die Kasse nicht ab.
                </div>

                {/* Druckziel / Format-Auswahl */}
                <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800 space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                    <Printer className="w-3.5 h-3.5 text-emerald-400" />
                    Ausgabe wählen (Netzwerkdrucker oder PDF):
                  </label>
                  <select
                    value={xBonTarget}
                    onChange={(e) => setXBonTarget(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-medium focus:ring-1 focus:ring-emerald-500"
                  >
                    <option value="pdf">📄 PDF-Druckansicht (im Browser öffnen & drucken)</option>
                    {xBonPrinters
                      .filter((p) => p.isActive)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          🖨️ {p.name} {p.ipAddress ? `(${p.ipAddress})` : ''} {p.isVirtual ? '[Virtuell]' : ''}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowXBonModal(false)}
                    className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-bold"
                  >
                    Schließen
                  </button>
                  {xBonTarget !== 'pdf' && (
                    <button
                      type="button"
                      onClick={handlePrintBrowserXBon}
                      className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-blue-300 border border-slate-700 hover:border-blue-500 rounded-xl text-xs font-bold shadow flex items-center gap-1.5"
                      title="Als PDF / Druckansicht im Browser öffnen"
                    >
                      <FileText className="w-3.5 h-3.5 text-blue-400" />
                      <span>PDF-Vorschau</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={printingXBon}
                    onClick={() => handlePrintXBon()}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Printer className={`w-3.5 h-3.5 ${printingXBon ? 'animate-spin' : ''}`} />
                    <span>
                      {printingXBon
                        ? 'Druckt...'
                        : xBonTarget === 'pdf'
                        ? 'PDF / Druckansicht öffnen'
                        : 'Auf Drucker drucken'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bestellverlauf je Bedienung Modal (Schreibgeschützt) */}
      <WaiterOrderHistoryModal
        isOpen={showHistoryModal}
        onClose={() => setShowHistoryModal(false)}
        waiterName={waiterName}
      />

      {/* Bestellverlauf je Tisch (kellnerübergreifend) */}
      <WaiterOrderHistoryModal
        isOpen={Boolean(tableHistoryTarget)}
        onClose={() => setTableHistoryTarget(null)}
        tableId={tableHistoryTarget?.id}
        tableLabel={tableHistoryTarget?.label}
      />
    </div>
  );
}

/**
 * Session-Gate: prueft beim Laden, ob an dieser Station eine gueltige
 * Anmeldung besteht, und zeigt sonst sofort das PIN-Pad.
 */
export default function WaiterTablesPage() {
  return (
    <StationGate station="WAITER" label="Bedienung (Tische)" allow={['WAITER']}>
      <WaiterTablesContent />
    </StationGate>
  );
}
