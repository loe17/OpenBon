'use client';

import React, { useEffect } from 'react';
import { X, ShieldAlert, Info } from 'lucide-react';
import { EU_ALLERGENS, GASTRONOMY_ADDITIVES } from '@/lib/compliance';
import type { ProductDTO } from '@/types/domain';

interface AllergenInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Optional: zeige Allergene/Zusatzstoffe eines einzelnen Artikels hervorgehoben an */
  product?: ProductDTO | null;
}

function parseCodes(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
}

export function AllergenInfoModal({ isOpen, onClose, product }: AllergenInfoModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const productAllergens = new Set(parseCodes(product?.allergens));
  const productAdditives = new Set(parseCodes(product?.additives));

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-2xl max-h-[92dvh] bg-slate-900 border border-slate-700 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-white">
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-600/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-base sm:text-lg text-white truncate">
                {product ? `Allergene & Zusatzstoffe: ${product.name}` : '14 EU-Allergene & Zusatzstoffe (LMIV)'}
              </h3>
              <p className="text-xs text-slate-400">
                Gesetzliche Kennzeichnung nach EU-Verordnung Nr. 1169/2011
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 min-h-0">
          {product && productAllergens.size === 0 && productAdditives.size === 0 && (
            <div className="p-3.5 rounded-2xl bg-emerald-950/60 border border-emerald-700 text-emerald-300 text-xs font-bold flex items-center gap-2">
              <Info className="w-4 h-4 shrink-0" />
              <span>Für diesen Artikel sind keine deklarationspflichtigen Allergene oder Zusatzstoffe hinterlegt.</span>
            </div>
          )}

          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-400 mb-2.5">
              14 EU-Hauptallergene
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {EU_ALLERGENS.map((al) => {
                const highlighted = productAllergens.has(al.code);
                return (
                  <div
                    key={al.code}
                    className={`p-3 rounded-2xl border text-xs ${
                      highlighted
                        ? 'bg-amber-950/70 border-amber-500 text-amber-100'
                        : 'bg-slate-950/70 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-bold mb-0.5">
                      <span>{al.name}</span>
                      {highlighted && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-600 text-white text-[10px] font-black">
                          ENTHALTEN
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">{al.description}</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-400 mb-2.5">
              Zusatzstoffe
            </h4>
            <div className="flex flex-wrap gap-2">
              {GASTRONOMY_ADDITIVES.map((add) => {
                const highlighted = productAdditives.has(add.code);
                return (
                  <span
                    key={add.code}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold ${
                      highlighted
                        ? 'bg-blue-600 border-blue-400 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-300'
                    }`}
                  >
                    {add.name}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-slate-800 bg-slate-950 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-sm"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
}

export default AllergenInfoModal;
