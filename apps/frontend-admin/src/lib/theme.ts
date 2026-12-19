// Tema chiaro/scuro del backoffice. Preferenza per browser (non per utente: vale
// già sulla pagina di login) in localStorage: Automatico (segue il sistema), Chiaro,
// Scuro. Il tema effettivo va su <html> come data-theme + color-scheme.
// Prima del primo paint lo applica public/theme-init.js, che duplica a mano
// readThemeMode/resolveTheme: se cambi la logica qui, cambiala anche lì.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { browserTransitionEnv, withViewTransition, type TransitionEnv } from './view-transition';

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

/**
 * Preferenza portata da un evento `storage` (cambiata in un'altra scheda): chiave
 * del tema → la nuova preferenza (rimossa o sconosciuta: auto); storage svuotato
 * (key null) → auto; altre chiavi → null.
 */
export function themeModeFromStorageEvent(e: { key: string | null; newValue: string | null }): ThemeMode | null {
  if (e.key !== null && e.key !== THEME_STORAGE_KEY) return null;
  return isThemeMode(e.newValue) ? e.newValue : 'auto';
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

/**
 * Scelta raggiunta da un tasto nel selettore (radiogroup, APG): frecce destra/giù
 * avanti e sinistra/su indietro, a giro; Home la prima, End l'ultima. Altri tasti: null.
 */
export function themeKeyTarget(key: string, index: number, count: number): number | null {
  switch (key) {
    case 'ArrowRight': case 'ArrowDown': return (index + 1) % count;
    case 'ArrowLeft': case 'ArrowUp': return (index - 1 + count) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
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

export interface ThemeChangerEnv {
  systemDark(): boolean;
  apply(theme: EffectiveTheme): void;
  save(mode: ThemeMode): void;
  setInkOrigin(origin: InkOrigin): void;
  /** Letto a ogni cambio: movimento ridotto e supporto possono cambiare a pagina aperta. */
  transition(): TransitionEnv;
}

export interface ThemeChanger {
  readonly mode: ThemeMode;
  /** Applica il tema della preferenza corrente (montaggio). */
  init(): void;
  /** Il sistema è passato a chiaro/scuro: in Automatico il tema segue subito. */
  systemChanged(): void;
  /** Nuova preferenza; con `origin` il tema nuovo si allarga da lì (macchia d'inchiostro). */
  setMode(mode: ThemeMode, origin?: InkOrigin): void;
  /** Preferenza cambiata in un'altra scheda: già salvata, tema applicato subito. */
  storageChanged(mode: ThemeMode): void;
}

/**
 * Logica del cambio tema, senza React né DOM (testabile). La transizione applica il
 * tema della preferenza CORRENTE quando parte davvero (un frame dopo): due cambi
 * rapidi finiscono sempre sull'ultimo. «Niente da cambiare» si decide sull'ultimo
 * tema richiesto, non su data-theme (che una transizione in corso non ha ancora toccato).
 */
export function createThemeChanger(initialMode: ThemeMode, env: ThemeChangerEnv): ThemeChanger {
  let mode = initialMode;
  const current = (): EffectiveTheme => resolveTheme(mode, env.systemDark());
  let requested = current();
  return {
    get mode() { return mode; },
    init() {
      requested = current();
      env.apply(requested);
    },
    systemChanged() {
      if (mode !== 'auto') return;
      requested = current();
      env.apply(requested);
    },
    storageChanged(m) {
      mode = m;
      requested = current();
      env.apply(requested);
    },
    setMode(m, origin) {
      mode = m;
      env.save(m);
      const next = current();
      if (next === requested) return; // es. Automatico con sistema scuro → Scuro
      requested = next;
      const t = env.transition();
      const animates = !!t.startViewTransition && !t.prefersReducedMotion;
      if (origin && animates) env.setInkOrigin(origin);
      withViewTransition(() => env.apply(current()), origin ? { rootClass: 'vt-theme' } : {}, t);
    },
  };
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
  const [changer] = useState<ThemeChanger>(() => createThemeChanger(mode, {
    systemDark: () => darkQuery()?.matches ?? false,
    apply: (t) => applyTheme(t),
    save: (m) => saveThemeMode(m),
    setInkOrigin,
    transition: browserTransitionEnv,
  }));

  useEffect(() => {
    changer.init();
    const mq = darkQuery();
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent): void => {
      setSystemDark(e.matches);
      changer.systemChanged();
    };
    setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [changer]);

  // Le altre schede aperte seguono la preferenza (evento storage: solo dalle altre)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (e: StorageEvent): void => {
      const m = themeModeFromStorageEvent(e);
      if (m === null || m === changer.mode) return;
      changer.storageChanged(m);
      setModeState(m);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [changer]);

  const setMode = useCallback((m: ThemeMode, origin?: InkOrigin): void => {
    changer.setMode(m, origin);
    setModeState(m);
  }, [changer]);

  return { mode, theme: resolveTheme(mode, systemDark), setMode };
}

/** Tema effettivo scritto su un elemento (data-theme); senza valore valido: chiaro. */
export function themeOf(el: HTMLElement | null | undefined): EffectiveTheme {
  return el?.dataset.theme === 'dark' ? 'dark' : 'light';
}

type ThemeObserver = { observe(target: Node, options: MutationObserverInit): void; disconnect(): void };
type ThemeObserverCtor = new (callback: () => void) => ThemeObserver;

/**
 * Avvisa a ogni cambio di data-theme sulla radice; restituisce la disiscrizione.
 * Senza radice o MutationObserver (test, SSR): nessun avviso.
 */
export function subscribeTheme(
  onChange: () => void,
  root: HTMLElement | null = typeof document === 'undefined' ? null : document.documentElement,
  Observer: ThemeObserverCtor | undefined = typeof MutationObserver === 'undefined' ? undefined : MutationObserver,
): () => void {
  if (!root || !Observer) return () => {};
  const mo = new Observer(onChange);
  mo.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  return () => mo.disconnect();
}

const subscribePageTheme = (onChange: () => void): (() => void) => subscribeTheme(onChange);
const readPageTheme = (): EffectiveTheme => themeOf(typeof document === 'undefined' ? null : document.documentElement);

/**
 * Tema effettivo della pagina per chi deve solo seguirlo (data-color-mode di
 * MDEditor): legge data-theme da <html> come store esterno, così segue il
 * selettore della topbar e il sistema senza un secondo stato della preferenza.
 * useSyncExternalStore aggiorna in modo sincrono: l'editor ha già il tema nuovo
 * quando la transizione fotografa la pagina (niente lampo nella macchia).
 */
export function useEffectiveTheme(): EffectiveTheme {
  return useSyncExternalStore(subscribePageTheme, readPageTheme, () => 'light');
}
