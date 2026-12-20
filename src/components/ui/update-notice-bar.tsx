'use client';

import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { APP_VERSION } from '@/lib/version';

const DISMISS_KEY = 'openbon_update_notice_dismissed_version';
const POLL_INTERVAL_MS = 10 * 60 * 1000;

/**
 * "Neue Version verfuegbar"-Leiste im normalen Layoutfluss (nicht fixed),
 * damit sie niemals Kassieren-Buttons am unteren Rand ueberdeckt.
 */
export default function UpdateNoticeBar() {
  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/config/public', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (typeof data?.appVersion === 'string') {
          setServerVersion(data.appVersion);
          try {
            setDismissedVersion(localStorage.getItem(DISMISS_KEY));
          } catch {}
        }
      } catch {
        /* offline: kein Hinweis */
      }
    };

    void load();
    const timer = setInterval(load, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  const updateAvailable =
    serverVersion !== null && serverVersion !== APP_VERSION && dismissedVersion !== serverVersion;

  if (!updateAvailable) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="relative z-[55] flex-none flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 text-xs font-bold text-white bg-blue-700 shadow-sm safe-x print:hidden"
    >
      <Download className="w-4 h-4 shrink-0" />
      <span>
        Neue Version v{serverVersion} verfügbar (aktuell: v{APP_VERSION})
      </span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex items-center gap-1 bg-white/20 hover:bg-white/30 px-2.5 py-1 min-h-[32px] rounded-lg transition"
      >
        Aktualisieren
      </button>
      <button
        type="button"
        onClick={() => {
          try {
            localStorage.setItem(DISMISS_KEY, serverVersion ?? '');
          } catch {}
          setDismissedVersion(serverVersion);
        }}
        className="inline-flex items-center px-2 py-1 min-h-[32px] rounded-lg hover:bg-white/20 transition text-white/85"
      >
        Später
      </button>
    </div>
  );
}
