// Tema chiaro/scuro del backoffice. Preferenza per browser (non per utente: vale
// già sulla pagina di login) in localStorage: Automatico (segue il sistema), Chiaro,
// Scuro. Il tema effettivo va su <html> come data-theme + color-scheme.
// Prima del primo paint lo applica public/theme-init.js, che duplica a mano
// readThemeMode/resolveTheme: se cambi la logica qui, cambiala anche lì.
import { useCallback, useEffect, useRef, useState } from 'react';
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

/** Raggio della macchia d'inchiostro: distanza dal punto (x, y) all'angolo più lontano della finestra. */
export function inkRadius(x: number, y: number, width: number, height: number): number {
  return Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
}

/** Punto da cui si allarga il tema nuovo (coordinate della finestra). */
export interface InkOrigin { x: number; y: number }

function setInkOrigin(origin: InkOrigin): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const s = document.documentElement.style;
  s.setProperty('--vt-x', `${origin.x}px`);
  s.setProperty('--vt-y', `${origin.y}px`);
  s.setProperty('--vt-r', `${inkRadius(origin.x, origin.y, window.innerWidth, window.innerHeight)}px`);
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

/**
 * Preferenza, tema effettivo e cambio di preferenza. Il selettore si aggiorna subito;
 * solo i colori della pagina cambiano dentro la transizione. In Automatico segue il
 * sistema dal vivo. Il tema su <html> lo applicano solo il cambio di preferenza e il
 * cambio del sistema (non un effetto sul render: arriverebbe prima della transizione).
 */
export function useTheme(): {
  mode: ThemeMode;
  theme: EffectiveTheme;
  setMode: (m: ThemeMode, origin?: InkOrigin) => void;
} {
  const [mode, setModeState] = useState<ThemeMode>(() => readThemeMode());
  const [systemDark, setSystemDark] = useState<boolean>(() => darkQuery()?.matches ?? false);
  const modeRef = useRef(mode);

  useEffect(() => {
    const mq = darkQuery();
    applyTheme(resolveTheme(modeRef.current, mq?.matches ?? false));
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent): void => {
      setSystemDark(e.matches);
      if (modeRef.current === 'auto') applyTheme(resolveTheme('auto', e.matches));
    };
    setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const setMode = useCallback((m: ThemeMode, origin?: InkOrigin): void => {
    modeRef.current = m;
    saveThemeMode(m);
    setModeState(m);
    const next = resolveTheme(m, darkQuery()?.matches ?? false);
    // Stesso tema effettivo (es. Automatico con sistema scuro → Scuro): niente transizione.
    if (typeof document !== 'undefined' && document.documentElement.dataset.theme === next) {
      applyTheme(next);
      return;
    }
    // Con un punto d'origine il tema nuovo si allarga da lì come una macchia d'inchiostro
    // (motion.css, html.vt-theme); senza, la dissolvenza standard.
    if (origin) setInkOrigin(origin);
    withViewTransition(() => applyTheme(next), origin ? { rootClass: 'vt-theme' } : {});
  }, []);

  return { mode, theme: resolveTheme(mode, systemDark), setMode };
}
