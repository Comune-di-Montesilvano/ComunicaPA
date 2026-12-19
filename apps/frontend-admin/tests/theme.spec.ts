import { describe, it, expect } from 'vitest';
import {
  THEME_STORAGE_KEY, applyTheme, inkRadius, readThemeMode, resolveTheme, saveThemeMode,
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
