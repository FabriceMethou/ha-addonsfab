/**
 * Each person's theme: same as the device, light or dark. (Until 2.52.0 there
 * was also a classic look; the server still stores `look`, always 'new' now.)
 *
 * Saved with the account (GET/PUT /api/auth/appearance), remembered on this
 * browser so the next visit starts in the right theme (public/appearance-boot.js),
 * and applied as <html data-theme="light|dark"> (data-look="new" is fixed in
 * index.html), which is all src/styles/new-look.css needs.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authAPI } from '../services/api';
import { useAuth } from './AuthContext';

export type Theme = 'device' | 'light' | 'dark';
interface Appearance { theme: Theme }

interface AppearanceContextValue extends Appearance {
  /** The theme actually shown: the device's when the theme is 'device'. */
  resolvedTheme: 'light' | 'dark';
  /** Saves the choice to the account; the page changes at once. */
  setAppearance: (next: Appearance) => Promise<void>;
}

const STORAGE_KEY = 'appearance';
const DEFAULT: Appearance = { theme: 'device' };

function readSaved(): Appearance {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && ['device', 'light', 'dark'].includes(saved.theme)) {
      return { theme: saved.theme };
    }
  } catch {
    // fall through to the default
  }
  return DEFAULT;
}

function remember(appearance: Appearance) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
  } catch {
    // still applied for this visit
  }
}

function deviceIsDark(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia
    && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

const AppearanceContext = createContext<AppearanceContextValue | undefined>(undefined);

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth();
  const [appearance, setLocal] = useState<Appearance>(readSaved);
  const [systemDark, setSystemDark] = useState(deviceIsDark);

  // Follow the device when it switches between light and dark.
  useEffect(() => {
    if (!window.matchMedia) return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(query.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, []);

  // The account's choice wins over what this browser remembered.
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    authAPI.getAppearance()
      .then((response) => {
        if (cancelled) return;
        const next: Appearance = { theme: response.data.theme };
        setLocal(next);
        remember(next);
      })
      .catch(() => {
        // Keep what this browser remembered.
      });
    return () => { cancelled = true; };
  }, [isAuthenticated]);

  const resolvedTheme: 'light' | 'dark' =
    appearance.theme === 'dark' || (appearance.theme === 'device' && systemDark) ? 'dark' : 'light';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
  }, [resolvedTheme]);

  const setAppearance = useCallback(async (next: Appearance) => {
    const previous = appearance;
    setLocal(next);
    remember(next);
    try {
      await authAPI.setAppearance({ look: 'new', theme: next.theme });
    } catch (error) {
      setLocal(previous);
      remember(previous);
      throw error;
    }
  }, [appearance]);

  const value = useMemo(
    () => ({ ...appearance, resolvedTheme, setAppearance }),
    [appearance, resolvedTheme, setAppearance],
  );
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useAppearance(): AppearanceContextValue {
  const context = useContext(AppearanceContext);
  if (!context) throw new Error('useAppearance must be used inside AppearanceProvider');
  return context;
}
