import { describe, it, expect } from 'vitest';
import type { TransitionEnv } from '../src/lib/view-transition';
import {
  THEME_STORAGE_KEY, applyTheme, createThemeChanger, inkRadius, themeKeyTarget, themeModeFromStorageEvent, readThemeMode, resolveTheme, saveThemeMode, subscribeTheme, themeOf,
} from '../src/lib/theme';

function memoryStorage(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(THEME_STORAGE_KEY, initial);
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
  };
}

const throwingStorage = {
  getItem: (): string | null => { throw new Error('SecurityError'); },
  setItem: (): void => { throw new Error('QuotaExceededError'); },
};

function fakeRoot() {
  return { dataset: {} as Record<string, string>, style: { colorScheme: '' } };
}

describe('readThemeMode', () => {
  it('legge la preferenza salvata', () => {
    expect(THEME_STORAGE_KEY).toBe('comunicapa:theme');
    expect(readThemeMode(memoryStorage('dark'))).toBe('dark');
    expect(readThemeMode(memoryStorage('light'))).toBe('light');
    expect(readThemeMode(memoryStorage('auto'))).toBe('auto');
  });

  it('nulla, valore sconosciuto o JSON vecchio → auto', () => {
    expect(readThemeMode(memoryStorage())).toBe('auto');
    expect(readThemeMode(memoryStorage('blue'))).toBe('auto');
    expect(readThemeMode(memoryStorage('{"x":1}'))).toBe('auto');
  });

  it('storage che lancia o assente → auto', () => {
    expect(readThemeMode(throwingStorage)).toBe('auto');
    expect(readThemeMode(null)).toBe('auto');
  });
});

describe('saveThemeMode', () => {
  it('scrive la scelta sulla chiave comunicapa:theme', () => {
    const st = memoryStorage();
    saveThemeMode('light', st);
    expect(st.data.get('comunicapa:theme')).toBe('light');
  });

  it('storage che lancia o assente → nessuna eccezione', () => {
    expect(() => saveThemeMode('dark', throwingStorage)).not.toThrow();
    expect(() => saveThemeMode('dark', null)).not.toThrow();
  });
});

describe('resolveTheme', () => {
  it('auto segue il sistema, chiaro/scuro forzati lo ignorano', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('inkRadius (macchia d\'inchiostro fino all\'angolo più lontano)', () => {
  it('da un angolo copre la diagonale', () => {
    expect(inkRadius(0, 0, 1000, 800)).toBeCloseTo(Math.hypot(1000, 800));
    expect(inkRadius(1000, 800, 1000, 800)).toBeCloseTo(Math.hypot(1000, 800));
  });

  it('dal centro: metà diagonale', () => {
    expect(inkRadius(500, 400, 1000, 800)).toBeCloseTo(Math.hypot(500, 400));
  });

  it('icona in alto a destra: angolo in basso a sinistra', () => {
    expect(inkRadius(900, 50, 1000, 800)).toBeCloseTo(Math.hypot(900, 750));
  });
});

describe('applyTheme', () => {
  it('imposta data-theme e color-scheme sulla radice', () => {
    const root = fakeRoot();
    applyTheme('dark', root as unknown as HTMLElement);
    expect(root.dataset.theme).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
    applyTheme('light', root as unknown as HTMLElement);
    expect(root.dataset.theme).toBe('light');
    expect(root.style.colorScheme).toBe('light');
  });
});

describe('themeOf (tema effettivo letto dalla pagina)', () => {
  it('scuro solo con data-theme="dark"; assente, sconosciuto o senza radice: chiaro', () => {
    const root = fakeRoot();
    expect(themeOf(root as unknown as HTMLElement)).toBe('light');
    applyTheme('dark', root as unknown as HTMLElement);
    expect(themeOf(root as unknown as HTMLElement)).toBe('dark');
    root.dataset.theme = 'blue';
    expect(themeOf(root as unknown as HTMLElement)).toBe('light');
    expect(themeOf(null)).toBe('light');
  });
});

describe('subscribeTheme (store esterno di useEffectiveTheme)', () => {
  it('osserva solo data-theme sulla radice, avvisa a ogni cambio e si disiscrive', () => {
    const root = fakeRoot();
    const seen: { target?: unknown; options?: MutationObserverInit; disconnected: boolean; fire?: () => void } = { disconnected: false };
    class FakeObserver {
      constructor(cb: () => void) { seen.fire = cb; }
      observe(target: Node, options: MutationObserverInit) { seen.target = target; seen.options = options; }
      disconnect() { seen.disconnected = true; }
    }
    const themes: string[] = [];
    const el = root as unknown as HTMLElement;
    const unsubscribe = subscribeTheme(() => themes.push(themeOf(el)), el, FakeObserver);
    expect(seen.target).toBe(root);
    expect(seen.options).toEqual({ attributes: true, attributeFilter: ['data-theme'] });
    applyTheme('dark', el);
    seen.fire?.();
    applyTheme('light', el);
    seen.fire?.();
    expect(themes).toEqual(['dark', 'light']);
    unsubscribe();
    expect(seen.disconnected).toBe(true);
  });

  it('senza radice o MutationObserver: nessun errore, disiscrizione vuota', () => {
    expect(() => subscribeTheme(() => {}, null)()).not.toThrow();
    expect(() => subscribeTheme(() => {}, fakeRoot() as unknown as HTMLElement, undefined)()).not.toThrow();
  });
});

describe('public/theme-init.js (prima del primo paint)', () => {
  type Fs = { readFileSync(p: URL, enc: 'utf8'): string };

  async function runInit(opts: { storage: unknown; matchMedia?: (q: string) => { matches: boolean } }) {
    // tsconfig dei test senza tipi Node: import dinamico tipizzato a mano (come no-native-dialogs.spec)
    const fs = (await import('node:fs' as string)) as Fs;
    const src = fs.readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8');
    const root = fakeRoot();
    const win: Record<string, unknown> = {};
    if (opts.matchMedia) win.matchMedia = opts.matchMedia;
    const doc = { documentElement: root };
    new Function('window', 'document', 'localStorage', src)(win, doc, opts.storage);
    return root;
  }

  const darkSystem = (q: string) => ({ matches: q === '(prefers-color-scheme: dark)' });
  const lightSystem = () => ({ matches: false });

  it("con 'dark' salvato → data-theme dark anche con sistema chiaro", async () => {
    const root = await runInit({ storage: memoryStorage('dark'), matchMedia: lightSystem });
    expect(root.dataset.theme).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
  });

  it("con 'light' salvato → light anche con sistema scuro", async () => {
    const root = await runInit({ storage: memoryStorage('light'), matchMedia: darkSystem });
    expect(root.dataset.theme).toBe('light');
  });

  it('storage che lancia e sistema scuro → dark', async () => {
    const root = await runInit({ storage: throwingStorage, matchMedia: darkSystem });
    expect(root.dataset.theme).toBe('dark');
  });

  it('valore sconosciuto e sistema scuro → dark (auto)', async () => {
    const root = await runInit({ storage: memoryStorage('blue'), matchMedia: darkSystem });
    expect(root.dataset.theme).toBe('dark');
  });

  it('matchMedia che lancia → light, senza eccezioni', async () => {
    const throwingMatchMedia = (): { matches: boolean } => { throw new Error('boom'); };
    const root = await runInit({ storage: memoryStorage(), matchMedia: throwingMatchMedia });
    expect(root.dataset.theme).toBe('light');
    expect(root.style.colorScheme).toBe('light');
  });

  it('senza matchMedia → light', async () => {
    const root = await runInit({ storage: memoryStorage() });
    expect(root.dataset.theme).toBe('light');
    expect(root.style.colorScheme).toBe('light');
  });
});

describe('createThemeChanger (cambio tema con transizione)', () => {
  function setup(initial: 'auto' | 'light' | 'dark', systemDark: boolean, opts: { reducedMotion?: boolean } = {}) {
    const state = { systemDark };
    const applied: string[] = [];
    const saved: string[] = [];
    const origins: Array<{ x: number; y: number }> = [];
    const pending: Array<() => void> = [];
    const transition: TransitionEnv = {
      prefersReducedMotion: opts.reducedMotion ?? false,
      flushSync: (fn) => fn(),
      // Come il browser: il callback parte più tardi (dopo la cattura del frame)
      startViewTransition: (cb) => { pending.push(cb); },
    };
    const changer = createThemeChanger(initial, {
      systemDark: () => state.systemDark,
      apply: (t) => applied.push(t),
      save: (m) => saved.push(m),
      setInkOrigin: (o) => origins.push(o),
      transition: () => transition,
    });
    const flush = (): void => { pending.splice(0).forEach((cb) => cb()); };
    return { changer, state, applied, saved, origins, pending, flush };
  }

  const o = { x: 10, y: 20 };

  it('cambio con origine: transizione, origine impostata, tema applicato nel callback', () => {
    const t = setup('light', false);
    t.changer.setMode('dark', o);
    expect(t.saved).toEqual(['dark']);
    expect(t.origins).toEqual([o]);
    expect(t.applied).toEqual([]);
    t.flush();
    expect(t.applied).toEqual(['dark']);
  });

  it('cambi rapidi (Automatico→Scuro→Chiaro) prima che parta la transizione: finisce chiaro', () => {
    const t = setup('light', true);
    t.changer.setMode('auto', o); // light → dark, in attesa
    t.changer.setMode('dark', o); // stesso tema richiesto: nessuna nuova transizione
    expect(t.pending).toHaveLength(1);
    t.changer.setMode('light', o); // dark → light
    expect(t.pending).toHaveLength(2);
    t.pending[0]();
    expect(t.applied[t.applied.length - 1]).toBe('light'); // la prima applica la preferenza corrente
    t.flush();
    expect(t.applied[t.applied.length - 1]).toBe('light');
    expect(t.changer.mode).toBe('light');
  });

  it('stesso tema effettivo: niente transizione né origine', () => {
    const t = setup('auto', true);
    t.changer.setMode('dark', o);
    expect(t.pending).toHaveLength(0);
    expect(t.origins).toEqual([]);
    expect(t.saved).toEqual(['dark']);
  });

  it('movimento ridotto: tema subito, origine non impostata', () => {
    const t = setup('light', false, { reducedMotion: true });
    t.changer.setMode('dark', o);
    expect(t.applied).toEqual(['dark']);
    expect(t.origins).toEqual([]);
  });

  it('preferenza cambiata in un\'altra scheda: tema applicato subito, senza risalvarla né macchia', () => {
    const t = setup('light', false);
    t.changer.init();
    t.changer.storageChanged('dark');
    expect(t.changer.mode).toBe('dark');
    expect(t.applied).toEqual(['light', 'dark']);
    expect(t.saved).toEqual([]);
    expect(t.pending).toHaveLength(0);
    expect(t.origins).toEqual([]);
    // poi Automatico con sistema chiaro: torna chiaro; un cambio del sistema ora conta
    t.changer.storageChanged('auto');
    expect(t.applied[t.applied.length - 1]).toBe('light');
    t.state.systemDark = true;
    t.changer.systemChanged();
    expect(t.applied[t.applied.length - 1]).toBe('dark');
  });

  it('sistema che cambia: Automatico segue, Chiaro forzato no', () => {
    const t = setup('auto', false);
    t.changer.init();
    t.state.systemDark = true;
    t.changer.systemChanged();
    expect(t.applied).toEqual(['light', 'dark']);
    t.changer.setMode('light', o);
    t.flush();
    t.state.systemDark = false;
    t.changer.systemChanged();
    t.state.systemDark = true;
    t.changer.systemChanged();
    expect(t.applied[t.applied.length - 1]).toBe('light');
  });
});

describe('themeKeyTarget (tastiera del selettore, radiogroup APG)', () => {
  it('destra/giù: successiva, sinistra/su: precedente, a giro', () => {
    expect(themeKeyTarget('ArrowRight', 0, 3)).toBe(1);
    expect(themeKeyTarget('ArrowDown', 2, 3)).toBe(0);
    expect(themeKeyTarget('ArrowLeft', 0, 3)).toBe(2);
    expect(themeKeyTarget('ArrowUp', 1, 3)).toBe(0);
  });

  it('Home: prima, End: ultima', () => {
    expect(themeKeyTarget('Home', 2, 3)).toBe(0);
    expect(themeKeyTarget('End', 0, 3)).toBe(2);
  });

  it('altri tasti: nessuna scelta', () => {
    expect(themeKeyTarget('Enter', 1, 3)).toBeNull();
    expect(themeKeyTarget('a', 1, 3)).toBeNull();
  });
});

describe('themeModeFromStorageEvent (altre schede)', () => {
  it('solo la chiave del tema; valore rimosso o sconosciuto → auto', () => {
    expect(themeModeFromStorageEvent({ key: THEME_STORAGE_KEY, newValue: 'dark' })).toBe('dark');
    expect(themeModeFromStorageEvent({ key: THEME_STORAGE_KEY, newValue: null })).toBe('auto');
    expect(themeModeFromStorageEvent({ key: THEME_STORAGE_KEY, newValue: 'blue' })).toBe('auto');
  });

  it('storage svuotato (key null) → auto; altre chiavi → null', () => {
    expect(themeModeFromStorageEvent({ key: null, newValue: null })).toBe('auto');
    expect(themeModeFromStorageEvent({ key: 'altro', newValue: 'dark' })).toBeNull();
  });
});
