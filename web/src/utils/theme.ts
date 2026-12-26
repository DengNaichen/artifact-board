import { useSyncExternalStore } from 'react';

export type ThemeMode = 'dark' | 'light';
const STORAGE_KEY = 'ab_theme';
let currentTheme: ThemeMode = 'light';
let initialized = false;
const listeners = new Set<() => void>();

const parseTheme = (raw: string | null | undefined): ThemeMode | null => {
  const v = raw?.trim().toLowerCase();
  return v === 'light' || v === 'dark' ? v : null;
};

export function resolveInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const q = parseTheme(new URLSearchParams(window.location.search).get('theme'));
  if (q) return q;
  try { return parseTheme(window.localStorage.getItem(STORAGE_KEY)) ?? 'light'; } catch { return 'light'; }
}

function applyTheme(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function initTheme(): ThemeMode {
  if (!initialized) { currentTheme = resolveInitialTheme(); initialized = true; }
  applyTheme(currentTheme);
  return currentTheme;
}

export const getTheme = (): ThemeMode => (initialized ? currentTheme : initTheme());

export function setTheme(next: ThemeMode, persist = true): void {
  const changed = currentTheme !== next || !initialized;
  currentTheme = next;
  initialized = true;
  applyTheme(next);
  if (persist && typeof window !== 'undefined') {
    try { window.localStorage.setItem(STORAGE_KEY, next); } catch {}
  }
  if (changed) listeners.forEach((fn) => fn());
}

export const toggleTheme = (): ThemeMode => { const next = getTheme() === 'dark' ? 'light' : 'dark'; setTheme(next); return next; };

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function useTheme() {
  const theme = useSyncExternalStore<ThemeMode>(subscribe, getTheme, () => 'dark');
  return { theme, setTheme: (next: ThemeMode) => setTheme(next, true), toggleTheme };
}
