'use client';

import React from 'react';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  id?: string;
}

/**
 * Einheitlicher, barrierefreier Touch-Schalter (>=44px Klickfläche) für Admin & Stationen.
 */
export function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  id,
}: ToggleSwitchProps) {
  return (
    <label
      htmlFor={id}
      className={`flex items-center justify-between gap-3 min-h-[44px] select-none ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      }`}
    >
      {(label || description) && (
        <span className="min-w-0 flex-1">
          {label && <span className="block text-sm font-bold text-slate-100 leading-snug">{label}</span>}
          {description && <span className="block text-xs text-slate-400 leading-snug mt-0.5">{description}</span>}
        </span>
      )}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 touch-manipulation ${
          checked ? 'bg-emerald-600 border-emerald-500' : 'bg-slate-700 border-slate-600'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </label>
  );
}

export default ToggleSwitch;
