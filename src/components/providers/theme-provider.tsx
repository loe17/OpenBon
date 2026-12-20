'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';

export type Theme = 'dark' | 'light' | 'speed' | 'speed-light';

export interface ThemeOption {
  id: Theme;
  label: string;
  description: string;
}

export const AVAILABLE_THEMES: ThemeOption[] = [
  { id: 'dark', label: 'Dunkel', description: 'Tiefer Kontrast für Festzelt und Abendbetrieb' },
  { id: 'light', label: 'Hell', description: 'Sonnenlichttaugliche helle Oberfläche' },
  { id: 'speed', label: 'Kompakt Dunkel', description: 'Scharfe Kanten & maximale Kacheldichte (dunkel)' },
  { id: 'speed-light', label: 'Kompakt Hell', description: 'Scharfe Kanten & maximale Kacheldichte (hell)' },
];

const VALID_THEMES: Theme[] = ['dark', 'light', 'speed', 'speed-light'];

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: 'dark',
  setTheme: () => {},
});

function applyThemeToDocument(t: Theme) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', t);
  document.documentElement.classList.remove(
    'dark',
    'light',
    'speed',
    'speed-light',
    'contrast',
    'tradition',
    'modern',
    'minimal',
    'plain',
    'klassisch'
  );
  document.documentElement.classList.add(t);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', t === 'light' || t === 'speed-light' ? '#f1f5f9' : '#020617');
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('dark');

  useEffect(() => {
    try {
      const saved = localStorage.getItem('openbon_theme') as Theme | null;
      if (saved && VALID_THEMES.includes(saved)) {
        setThemeState(saved);
        applyThemeToDocument(saved);
        return;
      }
    } catch {}

    fetch('/api/config/public')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.activeTheme && VALID_THEMES.includes(data.activeTheme)) {
          setThemeState(data.activeTheme);
          applyThemeToDocument(data.activeTheme);
        } else {
          setThemeState('dark');
          applyThemeToDocument('dark');
        }
      })
      .catch(() => {
        setThemeState('dark');
        applyThemeToDocument('dark');
      });
  }, []);

  const setTheme = (newTheme: Theme) => {
    const safeTheme = VALID_THEMES.includes(newTheme) ? newTheme : 'dark';
    setThemeState(safeTheme);
    try {
      localStorage.setItem('openbon_theme', safeTheme);
    } catch {}
    applyThemeToDocument(safeTheme);
  };

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
