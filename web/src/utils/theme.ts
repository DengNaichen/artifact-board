import { useSyncExternalStore } from 'react';

export type ThemeMode = 'dark' | 'light';

const STORAGE_KEY = 'ab_theme';

let currentTheme: ThemeMode = 'light';
let initialized = false;
const listeners = new Set<() => void>();

function parseThemeValue(raw: string | null | undefined): ThemeMode | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'light') return 'light';
  if (normalized === 'dark') return 'dark';
  return null;
}

export function resolveInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const params = new URLSearchParams(window.location.search);
  const fromQuery = parseThemeValue(params.get('theme'));
  if (fromQuery) return fromQuery;

  try {
    const fromStorage = parseThemeValue(window.localStorage.getItem(STORAGE_KEY));
    if (fromStorage) return fromStorage;
  } catch {
    // Ignore storage restrictions
  }
  return 'light';
}

function applyThemeToDom(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function initTheme(): ThemeMode {
  if (!initialized) {
    currentTheme = resolveInitialTheme();
    initialized = true;
  }
  applyThemeToDom(currentTheme);
  return currentTheme;
}

export function getTheme(): ThemeMode {
  if (!initialized) {
    initTheme();
  }
  return currentTheme;
}

export function setTheme(next: ThemeMode, persist = true): void {
  const changed = currentTheme !== next || !initialized;
  currentTheme = next;
  initialized = true;
  applyThemeToDom(next);

  if (persist && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage restrictions
    }
  }

  if (changed) {
    for (const listener of listeners) {
      listener();
    }
  }
}

export function toggleTheme(): ThemeMode {
  const next: ThemeMode = getTheme() === 'dark' ? 'light' : 'dark';
  setTheme(next, true);
  return next;
}

function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTheme(): {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
} {
  const theme = useSyncExternalStore<ThemeMode>(subscribeTheme, getTheme, () => 'dark');
  return {
    theme,
    setTheme: (next: ThemeMode) => setTheme(next, true),
    toggleTheme,
  };
}
