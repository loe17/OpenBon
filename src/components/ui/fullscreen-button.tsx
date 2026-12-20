'use client';

import React, { useState, useEffect } from 'react';
import { Maximize2, Minimize2, Share, X } from 'lucide-react';

export default function FullscreenButton({ className }: { className?: string } = {}) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [showIosTip, setShowIosTip] = useState(false);

  useEffect(() => {
    const checkIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as unknown as { MSStream?: unknown }).MSStream;
    setIsIos(checkIos);

    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!showIosTip) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIosTip(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showIosTip]);

  const toggleFullscreen = () => {
    if (isIos) {
      setShowIosTip(true);
      return;
    }

    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {
        setShowIosTip(true);
      });
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={toggleFullscreen}
        className={
          className ||
          'w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition active:scale-95 touch-manipulation flex items-center justify-center'
        }
        title={isFullscreen ? 'Vollbild beenden' : 'Vollbildmodus aktivieren'}
        aria-label={isFullscreen ? 'Vollbild beenden' : 'Vollbild aktivieren'}
      >
        {isFullscreen ? (
          <Minimize2 className="w-4 h-4 text-amber-400" />
        ) : (
          <Maximize2 className="w-4 h-4 text-blue-400" />
        )}
      </button>

      {showIosTip && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-sm max-h-[92dvh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-3xl p-5 shadow-2xl text-white">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-3">
              <div className="flex items-center gap-2 font-bold text-base">
                <Share className="w-4 h-4 text-blue-400" />
                <span>Vollbild auf Apple iOS</span>
              </div>
              <button
                type="button"
                onClick={() => setShowIosTip(false)}
                className="w-10 h-10 flex items-center justify-center text-slate-400 hover:text-white rounded-xl bg-slate-800"
                aria-label="Schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed mb-4">
              Apple Safari unterstützt Vollbild direkt als <strong>Web-App</strong>:
            </p>

            <ol className="text-xs text-slate-300 space-y-2 mb-4 bg-slate-950 p-3 rounded-2xl border border-slate-800 list-decimal list-inside">
              <li>
                Tippe unten in Safari auf das <strong>Teilen-Symbol</strong>.
              </li>
              <li>
                Wähle <strong>„Zum Home-Bildschirm“</strong>.
              </li>
              <li>
                Öffne <strong>OpenBon</strong> über das neue App-Icon auf deinem Homescreen.
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIosTip(false)}
              className="w-full py-3 min-h-[44px] bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-bold shadow-lg"
            >
              Verstanden
            </button>
          </div>
        </div>
      )}
    </>
  );
}
