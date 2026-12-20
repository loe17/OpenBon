'use client';

import React, { useEffect, useState } from 'react';
import { useSocket } from '@/components/providers/socket-provider';
import { triggerHapticFeedback } from '@/lib/socket-client';
import {
  Users,
  UserCheck,
  Smartphone,
  Battery,
  BatteryCharging,
  Clock,
  Volume2,
  LogOut,
  ShieldCheck,
  RefreshCw,
  Search,
  Wifi,
  Sparkles,
  Edit2,
  Check,
  X,
  AlertTriangle,
  QrCode,
} from 'lucide-react';

import { useToast } from '@/components/ui/toast';
import { QrJoinPanel } from '@/components/admin/devices/qr-join-panel';

interface DeviceItem {
  id: string;
  name: string;
  waiterName?: string | null;
  role: string;
  ipAddress: string;
  userAgent?: string;
  batteryLevel?: number;
  isCharging?: boolean;
  status: string;
  connectedAt: string;
  lastSeenAt: string;
}

export default function AdminDevicesPage() {
  const { success, error } = useToast();
  const { socket } = useSocket();
  const [activeTab, setActiveTab] = useState<'devices' | 'qr'>('devices');
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t === 'qr') setActiveTab('qr');
    }
  }, []);

  const switchTab = (tab: 'devices' | 'qr') => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState(null, '', url.toString());
    }
  };

  const handleSaveName = async (deviceId: string) => {
    if (!editName.trim()) return;
    try {
      await fetch('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SET_NAME', targetDeviceId: deviceId, newName: editName.trim() }),
      });
      setEditingId(null);
      fetchDevices();
    } catch (e) {
      console.error(e);
    }
  };

  const fetchDevices = async () => {
    try {
      const res = await fetch('/api/devices');
      const data = await res.json();
      if (Array.isArray(data)) {
        setDevices(data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDevices();

    if (socket) {
      socket.on('device:update', (updatedList: DeviceItem[]) => {
        setDevices(updatedList);
      });
    }

    return () => {
      if (socket) {
        socket.off('device:update');
      }
    };
  }, [socket]);

  // Ping target smartphone with loud acoustic sound
  const handlePingDevice = async (deviceId: string) => {
    triggerHapticFeedback();
    try {
      await fetch('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'PING', targetDeviceId: deviceId }),
      });
    } catch (e) {
      console.error(e);
    }
  };

  // Force logout
  const handleKickDevice = async (deviceId: string) => {
    try {
      await fetch('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'KICK', targetDeviceId: deviceId }),
      });
      success('Gerät erfolgreich abgemeldet');
      fetchDevices();
    } catch (e) {
      error('Fehler beim Abmelden des Geräts');
    }
  };

  // Change Role
  const handleChangeRole = async (deviceId: string, newRole: string) => {
    try {
      await fetch('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SET_ROLE', targetDeviceId: deviceId, newRole }),
      });
      fetchDevices();
    } catch (e) {
      console.error(e);
    }
  };

  const calculateUptime = (connectedAt: string) => {
    if (!connectedAt) return '0m';
    const timestamp = new Date(connectedAt).getTime();
    if (isNaN(timestamp)) return '0m';
    const diff = Math.max(0, Date.now() - timestamp);
    const hours = Math.floor(diff / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    if (hours > 0) return `${hours}h ${mins}m`;
    return `${mins}m`;
  };

  const filtered = devices.filter((d) =>
    d.name.toLowerCase().includes(search.toLowerCase()) ||
    (Boolean(d.waiterName) && String(d.waiterName).toLowerCase().includes(search.toLowerCase())) ||
    d.ipAddress?.includes(search) ||
    d.role.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto bg-slate-950 text-white p-3 sm:p-6 max-w-7xl mx-auto w-full">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-800 print:hidden">
        <div className="flex items-center gap-3">
          <div className="bg-cyan-600 text-white p-2.5 rounded-2xl">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black">Geräte &amp; QR-Beitritt</h1>
            <p className="text-xs text-slate-400">
              Live-Monitor für Smartphones/Tablets, Akkustände &amp; QR-Beitrittscodes für Stationen
            </p>
          </div>
        </div>

        {activeTab === 'devices' && (
          <button
            type="button"
            onClick={fetchDevices}
            className="min-h-[42px] flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 rounded-xl text-xs font-semibold text-slate-300 transition"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Aktualisieren</span>
          </button>
        )}
      </div>

      {/* 2-Tab Navigation */}
      <div className="flex items-center gap-2 mb-5 overflow-x-auto no-scrollbar print:hidden">
        <button
          type="button"
          onClick={() => switchTab('devices')}
          className={`min-h-[46px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap transition shrink-0 ${
            activeTab === 'devices'
              ? 'bg-cyan-600 text-white shadow-lg shadow-cyan-950/40'
              : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
          }`}
        >
          <Smartphone className="w-4 h-4" />
          <span>Aktive Geräte ({devices.length})</span>
        </button>
        <button
          type="button"
          onClick={() => switchTab('qr')}
          className={`min-h-[46px] px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap transition shrink-0 ${
            activeTab === 'qr'
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-950/40'
              : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
          }`}
        >
          <QrCode className="w-4 h-4" />
          <span>QR-Beitritt &amp; Links</span>
        </button>
      </div>

      {activeTab === 'qr' ? (
        <QrJoinPanel />
      ) : (
        <>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
          <div className="text-xs text-slate-400 font-semibold mb-1">Verbundene Geräte</div>
          <div className="text-2xl font-black text-white">{devices.length}</div>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
          <div className="text-xs text-slate-400 font-semibold mb-1">Live Online</div>
          <div className="text-2xl font-black text-emerald-400">
            {devices.filter((d) => d.status === 'ONLINE').length}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
          <div className="text-xs text-slate-400 font-semibold mb-1">Bedienungen</div>
          <div className="text-2xl font-black text-blue-400">
            {devices.filter((d) => d.role === 'WAITER').length}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
          <div className="text-xs text-slate-400 font-semibold mb-1">Akku-Warnungen (&lt;20%)</div>
          <div className="text-2xl font-black text-rose-400">
            {devices.filter((d) => (d.batteryLevel || 100) <= 20).length}
          </div>
        </div>
      </div>

      {/* Powerbank-Alarm Banner bei kritischem Akkustand <= 20% und nicht ladend */}
      {(() => {
        const lowBatteryDevices = devices.filter(
          (d) => (d.batteryLevel !== undefined ? d.batteryLevel : 100) <= 20 && !d.isCharging
        );
        if (lowBatteryDevices.length === 0) return null;
        return (
          <div className="mb-6 p-4 rounded-2xl bg-rose-950/60 border-2 border-rose-600/80 shadow-xl shadow-rose-950/40 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="p-3 bg-rose-600 text-white rounded-xl shrink-0 shadow-md">
                <AlertTriangle className="w-6 h-6 animate-bounce" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-black text-rose-200 flex items-center gap-2">
                  <span>Powerbank-Alarm: {lowBatteryDevices.length} Gerät{lowBatteryDevices.length > 1 ? 'e' : ''} mit kritischem Akkustand (&le; 20%)!</span>
                </h2>
                <p className="text-xs text-rose-300/80 mt-0.5">
                  Bitte zeitnah Powerbank oder Ladekabel bereitstellen, um Verbindungsausfälle im laufenden Betrieb zu vermeiden.
                </p>
                <div className="flex flex-wrap gap-2 mt-2.5">
                  {lowBatteryDevices.map((d) => (
                    <div
                      key={d.id}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-900/70 border border-rose-600/70 text-xs text-white font-bold"
                    >
                      <span>
                        {d.name} {d.waiterName ? `(Bedienung: ${d.waiterName})` : ''}: <strong className="text-rose-300">{d.batteryLevel}%</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => handlePingDevice(d.id)}
                        className="px-2 py-0.5 bg-rose-700 hover:bg-rose-600 active:scale-95 text-white rounded-lg text-[10px] font-black flex items-center gap-1 transition shadow"
                        title="Akustischen Suchton auf Smartphone abspielen"
                      >
                        <Volume2 className="w-3 h-3" />
                        PING
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Search Filter */}
      <div className="mb-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Gerät, Bedienung oder IP filtern..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-10 pr-4 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500"
          />
        </div>
      </div>

      {/* Devices List / Grid */}
      {loading ? (
        <div className="flex items-center justify-center h-48 text-slate-400">
          <RefreshCw className="w-6 h-6 animate-spin mr-2" />
          <span>Lade Geräte...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 text-slate-500 bg-slate-900/50 rounded-2xl border border-slate-800">
          Aktuell sind keine externen Geräte registriert.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((device) => {
            const isOnline = device.status === 'ONLINE';
            const batteryLvl = device.batteryLevel !== undefined ? device.batteryLevel : 100;
            const isLowBattery = batteryLvl <= 20;

            return (
              <div
                key={device.id}
                className="p-4 rounded-2xl bg-slate-900 border border-slate-800 hover:border-slate-700 transition flex flex-col justify-between shadow-lg"
              >
                <div>
                  {/* Top Bar of Card */}
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0 pr-2">
                      <div className="w-10 h-10 rounded-xl bg-slate-800 flex items-center justify-center text-slate-200 shrink-0">
                        <Smartphone className="w-5 h-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        {editingId === device.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="bg-slate-950 border border-blue-500 rounded-lg px-2 py-0.5 text-xs text-white w-full"
                              autoFocus
                            />
                            <button
                              onClick={() => handleSaveName(device.id)}
                              className="p-1 bg-emerald-600 hover:bg-emerald-500 rounded text-white"
                              title="Speichern"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setEditingId(null)}
                              className="p-1 bg-slate-800 hover:bg-slate-700 rounded text-slate-400"
                              title="Abbrechen"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 group">
                            <h4 className="font-bold text-base text-white truncate">{device.name}</h4>
                            <button
                              onClick={() => {
                                setEditingId(device.id);
                                setEditName(device.name);
                              }}
                              className="p-1 text-slate-500 hover:text-blue-400 transition opacity-80 group-hover:opacity-100"
                              title="Bedienungsname ändern (Live-Sync)"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                        <span className="text-xs font-mono text-slate-400 block">{device.ipAddress}</span>
                        {device.role === 'WAITER' && (
                          <div className="mt-1.5 flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-blue-950/70 border border-blue-800/80 text-[11px] text-blue-300 font-semibold w-fit">
                            <UserCheck className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                            <span>
                              Angemeldet als: <strong className="text-white">{device.waiterName || 'Kein Name'}</strong>
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Online Status Pill */}
                    <span
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                        isOnline
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                      <span>{isOnline ? 'Online' : 'Offline'}</span>
                    </span>
                  </div>

                  {/* Device Info Badges */}
                  <div className="space-y-2 mb-4 bg-slate-950 p-3 rounded-xl border border-slate-800 text-xs">
                    {/* Waiter Name in Badges if role is WAITER */}
                    {device.role === 'WAITER' && (
                      <div className="flex justify-between items-center pb-2 mb-1 border-b border-slate-800">
                        <span className="text-slate-400">Aktive Bedienung:</span>
                        <span className="font-bold text-blue-300 flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 text-blue-400" />
                          <span>{device.waiterName || 'Nicht angemeldet'}</span>
                        </span>
                      </div>
                    )}

                    {/* Battery */}
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400">Akkustand:</span>
                      <div
                        className={`flex items-center gap-1 font-bold ${
                          isLowBattery ? 'text-rose-400' : 'text-slate-200'
                        }`}
                      >
                        {device.isCharging ? (
                          <BatteryCharging className="w-4 h-4 text-amber-400" />
                        ) : (
                          <Battery className="w-4 h-4" />
                        )}
                        <span>{batteryLvl}%</span>
                        {isLowBattery && <span className="text-[10px] bg-rose-900 px-1 rounded">Laden!</span>}
                      </div>
                    </div>

                    {/* Uptime */}
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400">Schicht-Uptime:</span>
                      <span className="font-mono text-slate-200 font-semibold flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-blue-400" />
                        {calculateUptime(device.connectedAt)}
                      </span>
                    </div>

                    {/* Role Selector */}
                    <div className="flex justify-between items-center pt-1 border-t border-slate-800">
                      <span className="text-slate-400">Rolle:</span>
                      <select
                        value={device.role}
                        onChange={(e) => handleChangeRole(device.id, e.target.value)}
                        className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-0.5 text-xs text-blue-300 font-bold focus:outline-none"
                      >
                        <option value="WAITER">Bedienung</option>
                        <option value="POS_CASHIER">Bonkasse</option>
                        <option value="KITCHEN">Küchenmonitor</option>
                        <option value="ADMIN">Administrator</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Remote Action Buttons */}
                <div className="flex items-center gap-2 pt-2 border-t border-slate-800">
                  {/* Ping Find My Device */}
                  <button
                    onClick={() => handlePingDevice(device.id)}
                    className="pos-touch-btn flex-1 flex items-center justify-center gap-1.5 py-2 bg-amber-600 hover:bg-amber-500 text-black font-bold rounded-xl text-xs shadow transition"
                    title="Spielt einen lauten Suchton auf dem Smartphone ab"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>Suchton</span>
                  </button>

                  {/* Force Logout */}
                  <button
                    onClick={() => handleKickDevice(device.id)}
                    className="pos-touch-btn p-2 bg-slate-800 hover:bg-rose-600 text-slate-400 hover:text-white rounded-xl text-xs transition"
                    title="Gerät abmelden"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
}
