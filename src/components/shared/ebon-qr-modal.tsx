'use client';

import React, { useEffect, useState } from 'react';
import { X, QrCode, ExternalLink, Copy, Check } from 'lucide-react';
import QRCode from 'qrcode';

interface EbonQrModalProps {
  isOpen: boolean;
  receiptUrl: string | null;
  invoiceNumber?: string | null;
  onClose: () => void;
}

export function EbonQrModal({ isOpen, receiptUrl, invoiceNumber, onClose }: EbonQrModalProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen || !receiptUrl) {
      setDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(receiptUrl, { width: 280, margin: 2, color: { dark: '#0f172a', light: '#ffffff' } })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, receiptUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen || !receiptUrl) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(receiptUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-sm max-h-[92dvh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-3xl p-5 shadow-2xl text-white flex flex-col items-center">
        <div className="w-full flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-emerald-400" />
            <h3 className="font-black text-base">Digitaler Beleg (eBon)</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {invoiceNumber && (
          <div className="text-xs font-mono font-bold text-slate-400 mb-3">Beleg-Nr. {invoiceNumber}</div>
        )}

        <div className="bg-white p-3 rounded-2xl shadow-lg mb-4">
          {dataUrl ? (
            <img src={dataUrl} alt="QR-Code für digitalen Beleg" className="w-52 h-52 sm:w-60 sm:h-60 object-contain" />
          ) : (
            <div className="w-52 h-52 flex items-center justify-center text-slate-500 text-xs font-bold">
              QR-Code wird erzeugt …
            </div>
          )}
        </div>

        <p className="text-xs text-slate-400 text-center mb-4">
          Gast kann den QR-Code mit der Smartphone-Kamera scannen, um den Beleg direkt anzuzeigen.
        </p>

        <div className="grid grid-cols-2 gap-2 w-full">
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 border border-slate-700"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Kopiert!' : 'Link kopieren'}</span>
          </button>
          <a
            href={receiptUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-4 h-4" />
            <span>Öffnen</span>
          </a>
        </div>
      </div>
    </div>
  );
}

export default EbonQrModal;
