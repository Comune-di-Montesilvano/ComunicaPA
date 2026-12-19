// Tema chiaro/scuro del backoffice. Preferenza per browser (non per utente: vale
// già sulla pagina di login) in localStorage: Automatico (segue il sistema), Chiaro,
// Scuro. Il tema effettivo va su <html> come data-theme + color-scheme.
// Prima del primo paint lo applica public/theme-init.js, che duplica a mano
// readThemeMode/resolveTheme: se cambi la logica qui, cambiala anche lì.
import { useCallback, useEffect, useState } from 'react';
import { withViewTransition } from './view-transition';

export type ThemeMode = 'auto' | 'light' | 'dark';
export type EffectiveTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'comunicapa:theme';

const DARK_QUERY = '(prefers-color-scheme: dark)';

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function isThemeMode(v: unknown): v is ThemeMode {
  return v === 'auto' || v === 'light' || v === 'dark';
}

/** Preferenza salvata; valore sconosciuto, storage assente o che lancia → 'auto'. */
export function readThemeMode(storage: Pick<Storage, 'getItem'> | null = defaultStorage()): ThemeMode {
  try {
    const raw = storage?.getItem(THEME_STORAGE_KEY);
    return isThemeMode(raw) ? raw : 'auto';
  } catch {
    return 'auto';
  }
}

/** Salva la preferenza; storage pieno o disabilitato: nessuna eccezione. */
export function saveThemeMode(mode: ThemeMode, storage: Pick<Storage, 'setItem'> | null = defaultStorage()): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    /* la preferenza vale solo per questa sessione di pagina */
  }
}

export function resolveTheme(mode: ThemeMode, systemDark: boolean): EffectiveTheme {
  if (mode === 'auto') return systemDark ? 'dark' : 'light';
  return mode;
}

export function applyTheme(theme: EffectiveTheme, root?: HTMLElement): void {
  const el = root ?? (typeof document === 'undefined' ? null : document.documentElement);
  if (!el) return;
  el.dataset.theme = theme;
  el.style.colorScheme = theme;
}

function darkQuery(): MediaQueryList | null {
  try {
    return typeof window === 'undefined' || typeof window.matchMedia !== 'function'
      ? null
      : window.matchMedia(DARK_QUERY);
  } catch {
    return null;
  }
}

/** Preferenza, tema effettivo e cambio di preferenza (con transizione). In Automatico segue il sistema dal vivo. */
export function useTheme(): { mode: ThemeMode; theme: EffectiveTheme; setMode: (m: ThemeMode) => void } {
  const [mode, setModeState] = useState<ThemeMode>(() => readThemeMode());
  const [systemDark, setSystemDark] = useState<boolean>(() => darkQuery()?.matches ?? false);

  useEffect(() => {
    const mq = darkQuery();
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent): void => setSystemDark(e.matches);
    setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const theme = resolveTheme(mode, systemDark);
  useEffect(() => { applyTheme(theme); }, [theme]);

  const setMode = useCallback((m: ThemeMode): void => {
    saveThemeMode(m);
    withViewTransition(() => {
      setModeState(m);
      applyTheme(resolveTheme(m, darkQuery()?.matches ?? false));
    });
  }, []);

  return { mode, theme, setMode };
}
