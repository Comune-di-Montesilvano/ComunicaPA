import { describe, it, expect } from 'vitest';

// Token di colore per ruolo (src/assets/css/theme.css): valori chiari = colori
// di oggi (salvo quelli scuriti per WCAG AA), valori scuri = palette approvata
// nello spec, contrasti AA calcolati dai valori dei token in entrambi i temi.

type Fs = { readFileSync(p: URL, enc: 'utf8'): string };
type Vars = Record<string, string>;
type Blocks = { selectors: string; vars: Vars }[];

async function readCss(rel: string): Promise<string> {
  // tsconfig dei test senza tipi Node: import dinamico tipizzato a mano (come resend-scan.spec)
  const fs = (await import('node:fs' as string)) as Fs;
  return fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
}

function parseBlocks(css: string): Blocks {
  const out: Blocks = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const vars: Vars = {};
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[d[1]] = d[2].trim();
    out.push({ selectors: (m[1].split(';').pop() ?? '').trim(), vars }); // senza @import prima del blocco
  }
  return out;
}

function blockFor(blocks: Blocks, selector: string): { selectors: string; vars: Vars } {
  const b = blocks.find((x) => x.selectors.split(',').map((s) => s.trim()).includes(selector));
  if (!b) throw new Error(`blocco ${selector} mancante`);
  return b;
}

function resolve(value: string, scope: Vars, base: Vars, depth = 0): string {
  const m = /^var\((--[\w-]+)\)$/.exec(value);
  if (!m) return value;
  if (depth > 5) throw new Error(`var() circolare: ${value}`);
  const next = scope[m[1]] ?? base[m[1]];
  if (next === undefined) throw new Error(`variabile non definita: ${m[1]}`);
  return resolve(next, scope, base, depth + 1);
}

function luminance(hex: string): number {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`colore non opaco/esadecimale: ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (la + 0.05) / (lb + 0.05);
}

async function themes() {
  const blocks = parseBlocks(await readCss('../src/assets/css/theme.css'));
  const base = blockFor(parseBlocks(await readCss('../src/assets/css/tokens.css')), ':root').vars;
  const light = blockFor(blocks, '[data-theme="light"]');
  const dark = blockFor(blocks, '[data-theme="dark"]');
  return { blocks, base, light, dark };
}

// Testo normale: 4.5:1 [testo, fondo]
const TEXT_PAIRS: Array<[string, string]> = [
  ['--bo-ink-1', '--bo-bg'], ['--bo-ink-1', '--bo-surface'], ['--bo-ink-1', '--bo-surface-soft'],
  ['--bo-ink-2', '--bo-bg'], ['--bo-ink-2', '--bo-surface'], ['--bo-ink-2', '--bo-surface-soft'],
  ['--bo-ink-1', '--bo-input'],
  ['--bo-ink-3', '--bo-surface'],
  ['--bo-link', '--bo-surface'],
  ['--bo-on-accent', '--bo-accent'],
  ['--bo-on-accent', '--bo-accent-hover'],
  ['--bo-on-danger-soft', '--bo-danger-soft'],
  ['--bo-on-success-soft', '--bo-success-soft'],
  ['--bo-on-warning-soft', '--bo-warning-soft'],
  ['--bo-on-info-soft', '--bo-info-soft'],
  ['--bo-danger', '--bo-surface'],
  ['--bo-success', '--bo-surface'],
  ['--bo-warning', '--bo-surface'],
  ['--bo-info', '--bo-surface'],
  ['--bo-sidebar-text', '--bo-sidebar-bg'],
  ['--bo-sidebar-text', '--bo-sidebar-active'],
  ['--bo-sidebar-muted', '--bo-sidebar-bg'],
];
// Bordi dei campi e componenti: 3:1
const BORDER_PAIRS: Array<[string, string]> = [
  ['--bo-field-border', '--bo-input'],
  ['--bo-field-border', '--bo-surface'],
  ['--bo-field-border', '--bo-surface-soft'],
];

const ROLES = [
  '--bo-bg', '--bo-surface', '--bo-surface-soft', '--bo-input',
  '--bo-ink-1', '--bo-ink-2', '--bo-ink-3', '--bo-border', '--bo-border-strong', '--bo-field-border',
  '--bo-accent', '--bo-accent-hover', '--bo-on-accent', '--bo-link', '--bo-row-hover', '--bo-shadow',
  '--bo-sidebar-bg', '--bo-sidebar-text', '--bo-sidebar-muted', '--bo-sidebar-active', '--bo-sidebar-accent',
  '--bo-danger', '--bo-danger-soft', '--bo-on-danger-soft',
  '--bo-success', '--bo-success-soft', '--bo-on-success-soft',
  '--bo-warning', '--bo-warning-soft', '--bo-on-warning-soft',
  '--bo-info', '--bo-info-soft', '--bo-on-info-soft',
  '--bo-neutral', '--bo-overlay', '--bo-focus',
];

// Colori di oggi (backoffice-shell.css :root e tabella dello spec); i valori
// scuriti per AA sono annotati con il valore precedente.
const LIGHT_TODAY: Vars = {
  '--bo-bg': '#f4f6fa',
  '--bo-surface': '#ffffff',
  '--bo-surface-soft': '#f8fafc',
  '--bo-input': '#ffffff',
  '--bo-ink-1': '#0f1b2d',
  '--bo-ink-2': '#38465b',
  '--bo-ink-3': '#69778d', // era #6b7a90 (4.36:1 su bianco)
  '--bo-border': '#e2e7ee',
  '--bo-border-strong': '#c9d1dc',
  '--bo-field-border': '#7594b7', // era #b8c8da (.form-control, 1.7:1 su bianco)
  '--bo-accent': 'var(--bi-navy)',
  '--bo-accent-hover': 'var(--bi-navy-h)',
  '--bo-on-accent': '#ffffff',
  '--bo-link': 'var(--bi-navy)',
  '--bo-row-hover': '#f0f6ff',
  '--bo-shadow': '0 4px 16px rgba(23, 50, 77, 0.10)',
  '--bo-sidebar-bg': 'var(--bi-navy)',
  '--bo-sidebar-text': '#d5dce5',
  '--bo-sidebar-muted': '#8ea0b8',
  '--bo-sidebar-active': 'var(--bi-navy-h)',
  '--bo-sidebar-accent': 'var(--bi-primary)',
  '--bo-danger': '#D9364F',
  '--bo-danger-soft': '#fdecef',
  '--bo-success': '#1B7F3B',
  '--bo-success-soft': '#e3f4e8',
  '--bo-warning-soft': '#fff4d6',
  '--bo-on-warning-soft': '#7a5600',
};

const DARK_SPEC: Vars = {
  '--bo-bg': '#0e1621',
  '--bo-surface': '#16212e',
  '--bo-surface-soft': '#1b2836',
  '--bo-input': '#111b27',
  '--bo-ink-1': '#e6edf5',
  '--bo-ink-2': '#b8c4d3',
  '--bo-ink-3': '#8a9ab0',
  '--bo-border': '#263445',
  '--bo-border-strong': '#34465b',
  '--bo-accent': '#4f8fd9',
  '--bo-on-accent': '#0b1420',
  '--bo-link': '#7fb2ee',
  '--bo-sidebar-bg': '#0a111a',
  '--bo-sidebar-text': '#c9d3df',
  '--bo-sidebar-muted': '#7d8ea5',
  '--bo-sidebar-active': '#17263a',
  '--bo-danger': '#ef5a70',
  '--bo-danger-soft': '#3a1d24',
  '--bo-success': '#4cc07a',
  '--bo-success-soft': '#173323',
  '--bo-warning-soft': '#3a3012',
  '--bo-on-warning-soft': '#f0cd6e',
  '--bo-row-hover': '#1c2a3b',
  '--bo-shadow': '0 4px 18px rgba(0, 0, 0, 0.45)',
};

describe('theme.css: struttura', () => {
  it(':root e [data-theme="light"] sono lo stesso blocco (anteprime del cittadino)', async () => {
    const { blocks, light } = await themes();
    expect(blockFor(blocks, ':root')).toBe(light);
  });

  it('ogni ruolo ha un valore chiaro e uno scuro', async () => {
    const { light, dark } = await themes();
    for (const role of ROLES) {
      expect(light.vars[role], `${role} chiaro`).toBeTruthy();
      expect(dark.vars[role], `${role} scuro`).toBeTruthy();
    }
    expect(Object.keys(dark.vars).sort()).toEqual(Object.keys(light.vars).sort());
  });
});

describe('theme.css: valori', () => {
  it('tema chiaro = colori di oggi (salvo quelli scuriti per AA)', async () => {
    const { light } = await themes();
    for (const [k, v] of Object.entries(LIGHT_TODAY)) expect(light.vars[k], k).toBe(v);
  });

  it('tema scuro = palette approvata dello spec', async () => {
    const { dark } = await themes();
    for (const [k, v] of Object.entries(DARK_SPEC)) expect(dark.vars[k], k).toBe(v);
  });
});

describe('theme.css: contrasto WCAG AA', () => {
  for (const name of ['light', 'dark'] as const) {
    it(`testo ≥ 4.5:1 in ${name}`, async () => {
      const t = await themes();
      const { vars } = t[name];
      const low = TEXT_PAIRS
        .map(([fg, bg]) => [fg, bg, contrast(resolve(vars[fg], vars, t.base), resolve(vars[bg], vars, t.base))] as const)
        .filter(([, , r]) => r < 4.5)
        .map(([fg, bg, r]) => `${fg} su ${bg}: ${r.toFixed(2)}`);
      expect(low).toEqual([]);
    });

    it(`bordi dei campi ≥ 3:1 in ${name}`, async () => {
      const t = await themes();
      const { vars } = t[name];
      const low = BORDER_PAIRS
        .map(([fg, bg]) => [fg, bg, contrast(resolve(vars[fg], vars, t.base), resolve(vars[bg], vars, t.base))] as const)
        .filter(([, , r]) => r < 3)
        .map(([fg, bg, r]) => `${fg} su ${bg}: ${r.toFixed(2)}`);
      expect(low).toEqual([]);
    });
  }

  it('calcolo del contrasto: bianco su nero = 21, uguale su uguale = 1', () => {
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrast('#6b7a90', '#6b7a90')).toBe(1);
    expect(contrast('#fff', '#ffffff')).toBe(1);
  });
});
