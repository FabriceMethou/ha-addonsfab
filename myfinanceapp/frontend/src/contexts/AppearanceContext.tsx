/**
 * Each person's look (2.32.0): Classic (the default, unchanged) or New, and for
 * the new look a theme: same as the device, light or dark.
 *
 * Saved with the account (GET/PUT /api/auth/appearance), remembered on this
 * browser so the next visit starts in the right look (public/appearance-boot.js),
 * and applied as <html data-look="new" data-theme="light|dark">, which is all
 * src/styles/new-look.css needs. Pages that have a new layout ask `isNew`.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authAPI } from '../services/api';
import { useAuth } from './AuthContext';

export type Look = 'classic' | 'new';
export type Theme = 'device' | 'light' | 'dark';
interface Appearance { look: Look; theme: Theme }

interface AppearanceContextValue extends Appearance {
  /** True when the new look is on: pages with a new layout use it. */
  isNew: boolean;
  /** The theme actually shown: the device's when the theme is 'device'. */
  resolvedTheme: 'light' | 'dark';
  /** Saves the choice to the account; the page changes at once. */
  setAppearance: (next: Appearance) => Promise<void>;
}

const STORAGE_KEY = 'appearance';
const DEFAULT: Appearance = { look: 'classic', theme: 'device' };

function readSaved(): Appearance {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && (saved.look === 'classic' || saved.look === 'new')
        && ['device', 'light', 'dark'].includes(saved.theme)) {
      return saved;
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
        const next = response.data as Appearance;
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
  const isNew = appearance.look === 'new';

  useEffect(() => {
    const root = document.documentElement;
    if (isNew) {
      root.setAttribute('data-look', 'new');
      root.setAttribute('data-theme', resolvedTheme);
    } else {
      root.removeAttribute('data-look');
      root.removeAttribute('data-theme');
    }
  }, [isNew, resolvedTheme]);

  const setAppearance = useCallback(async (next: Appearance) => {
    const previous = appearance;
    setLocal(next);
    remember(next);
    try {
      await authAPI.setAppearance(next);
    } catch (error) {
      setLocal(previous);
      remember(previous);
      throw error;
    }
  }, [appearance]);

  const value = useMemo(
    () => ({ ...appearance, isNew, resolvedTheme, setAppearance }),
    [appearance, isNew, resolvedTheme, setAppearance],
  );
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useAppearance(): AppearanceContextValue {
  const context = useContext(AppearanceContext);
  if (!context) throw new Error('useAppearance must be used inside AppearanceProvider');
  return context;
}
