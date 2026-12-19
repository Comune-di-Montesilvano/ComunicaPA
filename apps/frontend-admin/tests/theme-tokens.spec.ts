import { describe, it, expect } from 'vitest';

// Token di colore per ruolo (src/assets/css/theme.css): valori chiari = colori
// di oggi (salvo quelli scuriti per WCAG AA), valori scuri = palette approvata
// nello spec, contrasti AA calcolati dai valori dei token in entrambi i temi.

type Fs = { readFileSync(p: URL, enc: 'utf8'): string };
type Vars = Record<string, string>;
type Blocks = { selectors: string; vars: Vars; raw: string }[];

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
    out.push({ selectors: (m[1].split(';').pop() ?? '').trim(), vars, raw: m[2] }); // senza @import prima del blocco
  }
  return out;
}

function blockFor(blocks: Blocks, selector: string): Blocks[number] {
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

function rgbOf(hex: string): [number, number, number] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`colore non opaco/esadecimale: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** rgba() composto su un fondo opaco (le tinte trasparenti stanno su --bo-surface). */
function flatten(value: string, backdropHex: string): string {
  const m = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/.exec(value);
  if (!m) return value;
  const a = Number(m[4]);
  const under = rgbOf(backdropHex);
  return '#' + [1, 2, 3]
    .map((i, k) => Math.round(Number(m[i]) * a + under[k] * (1 - a)).toString(16).padStart(2, '0'))
    .join('');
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
// [testo, fondo, sotto la tinta trasparente (predefinito --bo-surface)]; un colore
// '#…' al posto del ruolo = colore fisso con theme-ok (fascia della dashboard)
type Pair = [string, string, string?];
// Colori dei canali (data/channels.ts) e dei dati (grafici del dettaglio campagna)
const CHANNEL_ROLES = ['email', 'pec', 'app-io', 'send', 'postal', 'protocol', 'inad', 'unknown'].map((c) => `--bo-ch-${c}`);
const DATA_ROLES = [
  'critical', 'navy', 'gold', 'primary', 'green', 'red', 'grey', 'silver',
  'cyan', 'yellow', 'blue', 'teal', 'indigo', 'orange', 'pink',
].map((c) => `--bo-data-${c}`);

const TEXT_PAIRS: Pair[] = [
  ['--bo-ink-1', '--bo-bg'], ['--bo-ink-1', '--bo-surface'], ['--bo-ink-1', '--bo-surface-soft'],
  ['--bo-ink-2', '--bo-bg'], ['--bo-ink-2', '--bo-surface'], ['--bo-ink-2', '--bo-surface-soft'],
  ['--bo-ink-1', '--bo-input'],
  ['--bo-ink-3', '--bo-surface'], ['--bo-ink-3', '--bo-surface-soft'], ['--bo-ink-3', '--bo-bg'],
  ['--bo-link', '--bo-surface'],
  ['--bo-on-accent', '--bo-accent'],
  ['--bo-on-accent', '--bo-accent-hover'],
  ['--bo-on-danger-soft', '--bo-danger-soft'],
  ['--bo-on-warning-soft', '--bo-warning-soft'],
  ['--bo-on-info-soft', '--bo-info-soft'],
  ['--bo-danger', '--bo-surface'],
  ['--bo-warning', '--bo-surface'],
  ['--bo-info', '--bo-surface'],
  ['--bo-sidebar-text', '--bo-sidebar-bg'],
  ['--bo-sidebar-text', '--bo-sidebar-active'],
  ['--bo-sidebar-muted', '--bo-sidebar-bg'],
  // testo sui pieni di stato e sui loro hover
  ['--bo-on-danger', '--bo-danger'], ['--bo-on-danger', '--bo-danger-hover'],
  ['--bo-on-success', '--bo-success-hover'], // pieno verde: --bo-success-fill (componenti base)
  ['--bo-on-warning', '--bo-warning'], ['--bo-on-warning', '--bo-warning-hover'],
  ['--bo-on-info', '--bo-info'], ['--bo-on-info', '--bo-info-hover'],
  ['--bo-on-neutral', '--bo-neutral'],
  // voce selezionata (tinta trasparente su superficie), righe alternate, tooltip
  ['--bo-ink-1', '--bo-accent-soft'], ['--bo-link', '--bo-accent-soft'],
  ['--bo-ink-1', '--bo-row-alt'], ['--bo-ink-2', '--bo-row-alt'],
  ['--bo-ink-1', '--bo-row-hover'], ['--bo-ink-2', '--bo-row-hover'],
  ['--bo-on-tooltip', '--bo-tooltip-bg'],
  // livelli di elevazione. Menu, popover, barre flottanti (2) e finestre (3):
  // testo, link e stati come sulle card. Toast e suggerimenti (4): ink-1/ink-2
  // e link; il testo tenue lì usa ink-2 (ink-3 scuro è 3.98 sul livello 4).
  ...['--bo-elev-2', '--bo-elev-3'].flatMap((lvl): Array<[string, string]> => [
    ['--bo-ink-1', lvl], ['--bo-ink-2', lvl], ['--bo-ink-3', lvl], ['--bo-link', lvl],
    ['--bo-warning', lvl], ['--bo-info', lvl],
  ]),
  ['--bo-ink-1', '--bo-elev-4'], ['--bo-ink-2', '--bo-elev-4'], ['--bo-link', '--bo-elev-4'],
  ['--bo-ink-1', '--bo-elev-0'], ['--bo-ink-2', '--bo-elev-0'],
  // testo di errore sulle superfici, livelli 1-4 (il pieno --bo-danger scuro non
  // basta dal 2); sul fondo pagina gli errori non compaiono senza un riquadro
  ...['--bo-elev-1', '--bo-elev-2', '--bo-elev-3', '--bo-elev-4']
    .map((lvl): [string, string] => ['--bo-danger-text', lvl]),
  // componenti base (shell, compat, app.css)
  ['--bo-primary', '--bo-surface'], ['--bo-primary', '--bo-elev-2'],
  ['--bo-on-success', '--bo-success-fill'], ['--bo-success-fill', '--bo-surface'],
  ['--bo-warning-hover', '--bo-surface'], // testo del bottone outline giallo
  ['--bo-on-neutral', '--bo-secondary'], ['--bo-on-neutral', '--bo-secondary-hover'],
  ['--bo-ink-2', '--bo-neutral-soft'],
  ['--bo-on-danger-soft', '--bo-alert-danger'], ['--bo-on-success-soft', '--bo-alert-success'],
  ['--bo-on-alert-warning', '--bo-alert-warning'],
  ['--bo-on-info-soft', '--bo-accent-soft'], // scheda attiva
  ['--bo-on-badge-warning', '--bo-badge-warning'],
  ['--bo-surface', '--bo-ink-1'], // fondo scuro invertito (.bg-dark, thead.table-dark)
  ['--bo-sidebar-strong', '--bo-sidebar-bg'], ['--bo-sidebar-strong', '--bo-sidebar-active'],
  ['--bo-sidebar-subtext', '--bo-sidebar-bg'], ['--bo-sidebar-offline-text', '--bo-sidebar-bg'],
  ['--bo-stemma-ink', '--bo-border'], // codice nel piè del login
  ['--bo-ink-1', '--bo-surface-soft'], ['--bo-ink-2', '--bo-border'],
  // titoli, paragrafi e link di tokens.css (via gli alias --fg-*)
  ...['--bo-bg', '--bo-surface', '--bo-surface-soft', '--bo-elev-2', '--bo-elev-3']
    .flatMap((bg): Array<[string, string]> => [['--bo-heading', bg], ['--bo-prose', bg]]),
  ['--bo-primary-hover', '--bo-surface'],
  // testi con il valore chiaro di oggi (fix round 1)
  ...['--bo-surface', '--bo-surface-soft', '--bo-input', '--bo-elev-2', '--bo-elev-3']
    .flatMap((bg): Array<[string, string]> => [
      ['--bo-ink-control', bg], ['--bo-ink-dark', bg], ['--bo-ink-soft', bg], ['--bo-ink-slate', bg],
    ]),
  ...['--bo-bg', '--bo-surface', '--bo-surface-soft', '--bo-elev-2', '--bo-neutral-soft']
    .map((bg): [string, string] => ['--bo-ink-secondary', bg]),
  ['--bo-surface', '--bo-ink-dark'], // hover di .btn-outline-dark
  ['--bo-on-strip', '--bo-strip'],
  ['--bo-alert-danger-ink', '--bo-alert-danger'], ['--bo-alert-danger-ink', '--bo-surface'],
  ...['--bo-surface', '--bo-elev-2', '--bo-elev-3', '--bo-elev-4']
    .map((bg): [string, string] => ['--bo-accent-text', bg]),
  // animazioni, dettagli e statistiche (Task 4)
  ['--bo-on-toast', '--bo-elev-4'], // avvisi nell'angolo
  ['--bo-ink-control', '--bo-elev-4'], // popover delle tappe SEND, sopra la finestra
  // voce scelta della select aperta: tinta sul livello 2 (pagina) e 4 (finestra)
  ['--bo-on-accent-tint', '--bo-accent-tint', '--bo-elev-2'], ['--bo-on-accent-tint', '--bo-accent-tint', '--bo-elev-4'],
  ['--bo-ink-control', '--bo-menu-hover'], // voce di menu sotto il puntatore
  ...['--bo-surface', '--bo-elev-2', '--bo-elev-3', '--bo-item-hover', '--bo-item-active']
    .map((bg): [string, string] => ['--bo-ink-muted', bg]),
  ['--bo-ink-control', '--bo-item-hover'], ['--bo-ink-control', '--bo-item-active'],
  ['--bo-ink-3-tint', '--bo-surface-soft'], ['--bo-ink-3-tint', '--bo-option-selected'],
  ['--bo-link-bright', '--bo-elev-3'],
  ['--bo-ok-text', '--bo-elev-3'], ['--bo-ko-text', '--bo-elev-3'], ['--bo-warn-text', '--bo-elev-3'],
  ['--bo-good-text', '--bo-surface'], ['--bo-bad-text', '--bo-surface'],
  ['--bo-good-text', '--bo-pill-ok'], ['--bo-run-text', '--bo-pill-run'], ['--bo-run-text', '--bo-drop-hover'],
  ['--bo-error-ink', '--bo-danger-soft'], ['--bo-on-pill-warning', '--bo-pill-warning'],
  ['--bo-on-pill-idle', '--bo-neutral-soft'],
  ['--bo-on-chip-ok', '--bo-pill-ok'], ['--bo-on-chip-ok', '--bo-chip-ok-hover'],
  ['#ffffff', '--bo-hero-from'], ['#ffffff', '--bo-hero-to'],
  ['--bo-hero-from', '#ffffff'], ['--bo-hero-from', '#eef3f9'], // bottone bianco della fascia
  // Task 5: righe in coppia, riquadro evidenziato, etichette degli assi
  ['--bo-ink-1', '--bo-tint-soft'], ['--bo-ink-2', '--bo-tint-soft'], ['--bo-ink-3-tint', '--bo-tint-soft'],
  ['--bo-primary', '--bo-tint-soft'],
  ['--bo-ink-1', '--bo-tint-accent'], ['--bo-ink-2', '--bo-tint-accent'],
  ['--bo-ink-1', '--bo-option-selected'],
  ['--bo-chart-axis', '--bo-surface'],
  // segnaposto non risolto del template, barra degli arretrati
  ['--bo-on-unresolved', '--bo-unresolved'], ['--bo-warning-ink', '--bo-warning-soft'],
  ['--bo-on-tooltip', '--bo-tooltip-bg'],
];
// Bordi dei campi e componenti: 3:1
const BORDER_PAIRS: Pair[] = [
  ['--bo-field-border', '--bo-input'],
  ['--bo-field-border', '--bo-surface'],
  ['--bo-field-border', '--bo-surface-soft'],
  ['--bo-field-border', '--bo-elev-2'], // campi nei popover e nelle barre flottanti
  ['--bo-field-border', '--bo-elev-3'], // campi nelle finestre
  ['--bo-stemma-focus', '--bo-input'], // campo del login a fuoco
  ['--bo-ink-icon', '--bo-surface'], ['--bo-ink-icon', '--bo-elev-3'], // icona di chiusura
  ...['--bo-input', '--bo-surface', '--bo-surface-soft', '--bo-elev-3'].map((bg): Pair => ['--bo-check-line', bg]), // caselle
  ...['--bo-surface', '--bo-surface-soft', '--bo-elev-3'].map((bg): Pair => ['--bo-switch-line', bg]), // interruttori
  ['--bo-ink-muted', '--bo-menu-hover'], // icone delle voci di menu
  ['--bo-toast-muted', '--bo-elev-4'], // × degli avvisi
  ['--bo-danger', '--bo-elev-4'], // bordo dell'avviso di errore
  // segmenti dell'esito (card) e segni per fonte del percorso (finestra)
  ...['--bo-tone-green', '--bo-tone-amber', '--bo-tone-navy', '--bo-tone-purple', '--bo-ko-text']
    .map((t): [string, string] => [t, '--bo-surface']),
  ...['--bo-tone-green', '--bo-tone-navy', '--bo-tone-plum', '--bo-tone-gold', '--bo-tone-teal', '--bo-primary', '--bo-ink-muted']
    .map((t): [string, string] => [t, '--bo-elev-3']),
];
// Colori dei dati e icone: 3:1 sul fondo in scuro (in chiaro restano quelli di oggi,
// anche dove sono sotto 3:1: serie esistenti, fuori dallo scopo del tema)
const DARK_GRAPHIC_PAIRS: Pair[] = [
  ...[...CHANNEL_ROLES, '--bo-data-critical', '--bo-data-navy', '--bo-data-gold', '--bo-data-primary', '--bo-data-grey',
    '--bo-data-silver', '--bo-data-indigo', '--bo-attention-ink', '--bo-tone-plum', '--bo-tone-green']
    .map((t): Pair => [t, '--bo-surface']),
  // icona scura (.text-white = --bo-on-accent) sulle tessere dei Motori
  ...[...CHANNEL_ROLES, '--bo-data-grey', '--bo-tone-gold'].map((t): Pair => ['--bo-on-accent', t]),
];
// In chiaro: tessere dei Motori con icona bianca e icone di stato, come oggi
const LIGHT_GRAPHIC_PAIRS: Pair[] = [
  ...[...CHANNEL_ROLES, '--bo-data-grey', '--bo-tone-gold'].map((t): Pair => ['--bo-on-accent', t]),
  ['--bo-attention-ink', '--bo-surface'], ['--bo-data-critical', '--bo-surface'],
];
// Controlli disattivati: esenti da WCAG 1.4.3, soglia di leggibilità 3:1
const DISABLED_PAIRS: Pair[] = [
  ['--bo-disabled-ink', '--bo-disabled-bg'],
  // voci spente di menu e select aperta: sul livello 2 (pagina) e 4 (finestra)
  ['--bo-item-disabled', '--bo-elev-2'], ['--bo-item-disabled', '--bo-elev-4'],
];

const ROLES = [
  '--bo-elev-0', '--bo-elev-1', '--bo-elev-2', '--bo-elev-3', '--bo-elev-4', '--bo-elev-edge',
  '--bo-shadow-2', '--bo-shadow-3', '--bo-shadow-4', '--bo-danger-text',
  '--bo-shadow-ink', '--bo-primary', '--bo-primary-hover', '--bo-heading', '--bo-prose', '--bo-mark', '--bo-success-fill', '--bo-secondary', '--bo-secondary-hover',
  '--bo-neutral-soft', '--bo-field-icon',
  ...['accent', 'danger', 'success', 'warning', 'info', 'neutral'].map((s) => `--bo-${s}-line`),
  '--bo-alert-danger', '--bo-alert-success', '--bo-alert-warning', '--bo-on-alert-warning',
  ...['danger', 'success', 'warning', 'info'].map((s) => `--bo-alert-${s}-line`),
  '--bo-badge-warning', '--bo-on-badge-warning', '--bo-badge-warning-line',
  '--bo-sidebar-strong', '--bo-sidebar-subtext', '--bo-sidebar-online', '--bo-sidebar-offline',
  '--bo-sidebar-checking', '--bo-sidebar-offline-text', '--bo-stemma-ink', '--bo-stemma-focus',
  '--bo-ink-control', '--bo-ink-dark', '--bo-ink-soft', '--bo-ink-slate', '--bo-ink-secondary', '--bo-ink-icon',
  '--bo-accent-text', '--bo-alert-danger-ink', '--bo-strip', '--bo-on-strip',
  '--bo-bg', '--bo-surface', '--bo-surface-soft', '--bo-input', '--bo-row-hover', '--bo-row-alt',
  '--bo-ink-1', '--bo-ink-2', '--bo-ink-3', '--bo-border', '--bo-border-strong', '--bo-field-border',
  '--bo-accent', '--bo-accent-hover', '--bo-on-accent', '--bo-accent-soft', '--bo-link', '--bo-shadow-xs', '--bo-shadow-sm', '--bo-warning-ink',
  '--bo-unresolved', '--bo-on-unresolved', '--bo-unresolved-line',
  '--bo-disabled-bg', '--bo-disabled-ink', '--bo-disabled-border', '--bo-tooltip-bg', '--bo-on-tooltip',
  '--bo-sidebar-bg', '--bo-sidebar-text', '--bo-sidebar-muted', '--bo-sidebar-active', '--bo-sidebar-accent',
  ...['danger', 'success', 'warning', 'info'].flatMap((s) => [
    `--bo-${s}`, `--bo-${s}-hover`, `--bo-on-${s}`, `--bo-${s}-soft`, `--bo-on-${s}-soft`,
  ]).filter((r) => r !== '--bo-success' && r !== '--bo-success-soft'), // verde pieno: --bo-success-fill
  '--bo-neutral', '--bo-on-neutral', '--bo-overlay', '--bo-focus',
  '--bo-elev-rim', '--bo-shadow-float', '--bo-shadow-float-off', '--bo-float-shade', '--bo-shadow-toast',
  '--bo-shadow-confirm', '--bo-shadow-menu', '--bo-shadow-picker', '--bo-shadow-tip',
  '--bo-veil', '--bo-accent-tint', '--bo-on-accent-tint', '--bo-elev-pop', '--bo-menu-hover', '--bo-on-toast', '--bo-toast-muted', '--bo-toast-line',
  '--bo-check-line', '--bo-check-mark', '--bo-check-dash', '--bo-select-arrow',
  '--bo-switch-line', '--bo-switch-track', '--bo-switch-knob', '--bo-switch-knob-on', '--bo-switch-shade',
  '--bo-skeleton', '--bo-option-selected', '--bo-ink-3-tint', '--bo-ink-muted', '--bo-rule',
  '--bo-item-hover', '--bo-item-active', '--bo-item-disabled', '--bo-link-bright',
  '--bo-ok-text', '--bo-ko-text', '--bo-warn-text',
  ...['green', 'amber', 'navy', 'purple', 'plum', 'gold', 'teal', 'muted'].map((t) => `--bo-tone-${t}`),
  '--bo-attention', '--bo-good-text', '--bo-bad-text', '--bo-error-ink', '--bo-run-text',
  '--bo-pill-ok', '--bo-pill-run', '--bo-pill-warning', '--bo-on-pill-warning', '--bo-pill-warning-line',
  '--bo-on-pill-idle', '--bo-chip-ok-line', '--bo-on-chip-ok', '--bo-chip-ok-hover',
  '--bo-hero-from', '--bo-hero-to',
  '--bo-bright-line', '--bo-drop-hover', '--bo-drop-filled', '--bo-row-open', '--bo-icon-tile',
  // colori inline dei .tsx, grafici e loghi (Task 5)
  '--bo-tint-soft', '--bo-tint-accent', '--bo-attention-ink',
  '--bo-chart-axis', '--bo-chart-cursor', '--bo-chart-tip-line',
  ...CHANNEL_ROLES, ...DATA_ROLES, '--bo-logo-plate', '--bo-logo-plate-send',
];

// Colori di oggi (backoffice-shell.css :root e tabella dello spec); i valori
// scuriti per AA sono annotati con il valore precedente.
const LIGHT_TODAY: Vars = {
  '--bo-elev-0': '#f4f6fa',
  '--bo-elev-1': '#ffffff',
  '--bo-elev-2': '#ffffff', // in chiaro l'altezza la danno le ombre
  '--bo-elev-3': '#ffffff',
  '--bo-elev-4': '#ffffff',
  '--bo-elev-edge': '#e2e7ee', // = --bo-border: nessun bordo nuovo in chiaro
  '--bo-shadow-2': '0 8px 26px rgba(15, 27, 45, 0.13)', // .bo-user-dropdown
  '--bo-shadow-3': '0 18px 48px rgba(15, 23, 42, 0.22)', // .mshell
  '--bo-shadow-4': '0 4px 14px rgba(0, 0, 0, 0.15)', // toast
  '--bo-danger-text': '#D9364F',
  // componenti base: colori di oggi in no-bootstrap-compat.css, backoffice-shell.css, app.css
  '--bo-shadow-ink': '#0f1b2d', // ombre rgba(15, 27, 45, …)
  '--bo-primary': 'var(--bi-primary)', // .bo-topbar-product, spinner, --fg-link
  '--bo-primary-hover': 'var(--bi-primary-h)', // --fg-link-hover
  '--bo-heading': 'var(--ms-ink)', // --fg-1
  '--bo-prose': 'var(--ms-slate-700)', // --fg-2
  '--bo-mark': '#ffc107', // tr.highlight-row, mark.imp-mark
  '--bo-success-fill': '#008758', // .btn-success (--ms-success)
  '--bo-secondary': '#475569', // .btn-secondary
  '--bo-secondary-hover': '#334155',
  '--bo-neutral-soft': '#edf1f5', // .bg-secondary-subtle
  '--bo-field-icon': '#94A3B8', // .login-input-icon
  '--bo-accent-line': '#adc9ec', // .btn-outline-primary
  '--bo-danger-line': '#efb3bc',
  '--bo-success-line': '#a3e2c9',
  '--bo-warning-line': '#f2d18d',
  '--bo-info-line': '#9ac7ec',
  '--bo-neutral-line': '#9aa8b8', // .btn-outline-dark
  '--bo-alert-danger': '#fde9ec', // .alert-*
  '--bo-alert-success': '#e7f6ed',
  '--bo-alert-warning': '#fff3dc',
  '--bo-on-alert-warning': '#704200',
  '--bo-alert-danger-line': '#f8c8cf',
  '--bo-alert-success-line': '#c9ebd7',
  '--bo-alert-warning-line': '#f8e1ad',
  '--bo-alert-info-line': '#c7ddf8',
  '--bo-badge-warning': '#fffbeb', // .bg-warning
  '--bo-on-badge-warning': '#92400e',
  '--bo-badge-warning-line': '#fde68a',
  '--bo-unresolved': '#fff3cd', // mark.tpl-unresolved
  '--bo-on-unresolved': '#664d03',
  '--bo-unresolved-line': '#c69500',
  '--bo-sidebar-strong': '#ffffff',
  '--bo-sidebar-subtext': '#b8c4d4',
  '--bo-sidebar-online': '#30ba6f',
  '--bo-sidebar-offline': '#dc3545',
  '--bo-sidebar-checking': '#ffc107',
  '--bo-sidebar-offline-text': '#ff6b7a',
  '--bo-stemma-ink': '#3B2162', // --ms-purple-700
  '--bo-stemma-focus': '#5E3788', // --ms-purple-500
  '--bo-ink-control': '#1f2937', // .btn, select, .form-control-plaintext
  '--bo-ink-dark': '#243447', // .text-dark
  '--bo-ink-soft': '#2b3d52', // .nav-link
  '--bo-ink-slate': '#475569', // .login-footer-text (--ms-slate-600)
  '--bo-ink-secondary': '#55657a', // .text-secondary
  '--bo-ink-icon': '#5c6877', // .btn-close
  '--bo-accent-text': 'var(--bi-navy)',
  '--bo-alert-danger-ink': '#ce2741', // era #D9364F (3.9:1 su #fde9ec), stessa tinta scurita al minimo
  '--bo-strip': '#1f2937', // thead.table-dark, .bg-dark
  '--bo-on-strip': '#ffffff',
  '--bo-bg': '#f4f6fa',
  '--bo-surface': '#ffffff',
  '--bo-surface-soft': '#f8fafc',
  '--bo-input': '#ffffff',
  '--bo-ink-1': '#0f1b2d',
  '--bo-ink-2': '#38465b',
  '--bo-ink-3': '#657287', // era #6b7a90 (4.36:1 su bianco, 4.18:1 su --bo-bg), stessa tinta scurita al minimo
  '--bo-border': '#e2e7ee',
  '--bo-border-strong': '#c9d1dc',
  '--bo-field-border': '#7594b7', // era #b8c8da (.form-control, 1.7:1 su bianco)
  '--bo-accent': 'var(--bi-navy)',
  '--bo-accent-hover': 'var(--bi-navy-h)',
  '--bo-on-accent': '#ffffff',
  '--bo-link': 'var(--bi-navy)',
  '--bo-row-hover': '#f0f6ff',
  '--bo-shadow-xs': '0 1px 2px rgba(23, 50, 77, 0.06)', // --shadow-1 di tokens.css
  '--bo-shadow-sm': '0 2px 6px rgba(23, 50, 77, 0.08), 0 1px 2px rgba(23, 50, 77, 0.04)', // --shadow-2
  '--bo-sidebar-bg': 'var(--bi-navy)',
  '--bo-sidebar-text': '#d5dce5',
  '--bo-sidebar-muted': '#8ea0b8',
  '--bo-sidebar-active': 'var(--bi-navy-h)',
  '--bo-sidebar-accent': 'var(--bi-primary)',
  '--bo-row-alt': '#f8fbff', // --bs-table-striped-bg
  '--bo-accent-soft': 'rgba(0, 102, 204, 0.08)', // --bi-primary-a8, option attiva
  '--bo-disabled-bg': '#EEF1F5', // bottoni flottanti disattivati (motion.css)
  '--bo-disabled-ink': '#7A8796',
  '--bo-disabled-border': '#D5DAE3',
  '--bo-tooltip-bg': '#ffffff', // .stx-tooltip
  '--bo-on-tooltip': '#0f1b2d',
  '--bo-danger': '#D9364F',
  '--bo-danger-hover': '#b8253b', // .btn-*:hover
  '--bo-on-danger': '#ffffff',
  '--bo-danger-soft': '#fdecef',
  '--bo-on-danger-soft': '#7f1d2d', // .alert-*
  '--bo-success-hover': '#006b44',
  '--bo-on-success': '#ffffff',
  '--bo-on-success-soft': '#155437',
  '--bo-warning': '#A66300', // --ms-warning
  '--bo-warning-hover': '#854f00',
  '--bo-on-warning': '#ffffff',
  '--bo-warning-soft': '#fff4d6',
  '--bo-on-warning-soft': '#7a5600',
  '--bo-warning-ink': '#a26100', // era #A66300 (--ms-warning, 4.35:1 sul fondo tenue), scurito al minimo
  '--bo-info': '#0073E6', // --ms-info
  '--bo-info-hover': '#005cb8',
  '--bo-on-info': '#ffffff',
  '--bo-info-soft': '#e8f2fd', // .alert-info
  '--bo-on-info-soft': '#074b8a',
  '--bo-neutral': '#69778d', // badge grigio dell'anteprima #6b7a90, scurito per AA come ink-3
  '--bo-on-neutral': '#ffffff',
  '--bo-overlay': 'rgba(15, 23, 42, 0.28)', // .mshell::before
  '--bo-focus': 'rgba(0, 102, 204, 0.14)', // alone dei campi a fuoco
  // animazioni, dettagli e statistiche: colori di oggi in motion.css, campaign-detail.css,
  // notification-detail.css, statistics.css
  '--bo-elev-rim': 'transparent', // filo alto dei livelli 2-4: nessun pixel nuovo in chiaro
  '--bo-shadow-float': '0 6px 18px rgba(23, 50, 77, 0.18), 0 1px 3px rgba(23, 50, 77, 0.12)',
  '--bo-shadow-float-off': '0 2px 8px rgba(23, 50, 77, 0.10)',
  '--bo-float-shade': 'rgba(23, 50, 77, 0.12)',
  '--bo-shadow-toast': '0 8px 24px rgba(23, 50, 77, 0.18)',
  '--bo-shadow-confirm': '0 4px 14px rgba(0, 0, 0, 0.15)',
  '--bo-shadow-menu': '0 8px 24px rgba(31, 42, 55, 0.12)',
  '--bo-shadow-picker': '0 12px 32px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.08)',
  '--bo-shadow-tip': '0 4px 14px rgba(15, 27, 45, 0.08)',
  '--bo-veil': '#17324d', // hover rgba(23, 50, 77, .08)
  '--bo-accent-tint': 'rgba(0, 102, 204, 0.12)',
  '--bo-on-accent-tint': 'var(--bi-navy)', // option:checked (--brand-primary)
  '--bo-elev-pop': '#ffffff',
  '--bo-menu-hover': '#F1F3F7', // .cd-menu-item:hover
  '--bo-on-toast': 'var(--ms-ink)',
  '--bo-toast-muted': 'var(--ms-ink-soft)',
  '--bo-toast-line': 'rgba(23, 50, 77, 0.12)',
  '--bo-check-line': '#8592a5', // era #8A97A8 (2.97:1 su bianco), scurito al minimo per 3:1 anche su surface-soft
  '--bo-switch-line': '#8093ab', // era #b7c2cf (1.8:1 su bianco), scurito al minimo per 3:1 anche su surface-soft
  '--bo-switch-track': '#e6ebf1',
  '--bo-switch-knob': '#ffffff',
  '--bo-switch-knob-on': '#ffffff',
  '--bo-switch-shade': 'rgba(15, 23, 42, 0.28)',
  '--bo-skeleton': '#eef2f7',
  '--bo-option-selected': '#f3f8fe',
  '--bo-ink-3-tint': '#647288', // era ink-3 (4.2:1 su #f3f8fe/#f4f7fc), scurito al minimo
  '--bo-ink-muted': '#5B6675',
  '--bo-rule': '#D5DAE3',
  '--bo-item-hover': '#F1F3F7',
  '--bo-item-active': '#E9ECF2',
  '--bo-item-disabled': '#8b96a4', // era #9AA3AF (2.5:1 su bianco), scurito al minimo per 3:1
  '--bo-link-bright': '#0d6efd',
  '--bo-ok-text': 'var(--ms-green-700)',
  '--bo-ko-text': '#B42318',
  '--bo-warn-text': '#9A4D00',
  '--bo-tone-green': 'var(--ms-green-600)',
  '--bo-tone-amber': '#B45309',
  '--bo-tone-navy': '#1F4E79',
  '--bo-tone-purple': 'var(--ms-purple-500)',
  '--bo-tone-plum': 'var(--ms-purple-600)',
  '--bo-tone-gold': 'var(--ms-gold-700)',
  '--bo-tone-teal': '#0B6E6E',
  '--bo-tone-muted': '#AAB2BF',
  '--bo-attention': '#E0A100',
  '--bo-good-text': '#0f7a4d',
  '--bo-bad-text': '#c0352b',
  '--bo-error-ink': '#b02a21',
  '--bo-run-text': '#1d5fae',
  '--bo-pill-ok': '#e6f5ee',
  '--bo-pill-run': '#e7f0fb',
  '--bo-pill-warning': '#fff6e0',
  '--bo-on-pill-warning': '#8a5a00',
  '--bo-pill-warning-line': '#f3dfae',
  '--bo-on-pill-idle': '#616e83', // era ink-3 (4.0:1 su #eef1f5), scurito al minimo
  '--bo-chip-ok-line': '#b7dfc9',
  '--bo-on-chip-ok': '#0f6a43',
  '--bo-chip-ok-hover': '#d6efe2',
  '--bo-hero-from': 'var(--bi-navy)',
  '--bo-hero-to': '#1f4d7a',
  '--bo-bright-line': '#2a78d6',
  '--bo-drop-hover': '#f1f6fd',
  '--bo-drop-filled': '#f5f9fe',
  '--bo-row-open': '#fbfcfe',
  '--bo-icon-tile': '#eef3fa',
  // Task 5: colori inline di oggi nei .tsx
  '--bo-tint-soft': '#f4f7fc', // righe in coppia (anche #f4f7fb del pannello filtri, ΔE < 1)
  '--bo-tint-accent': '#eef6ff',
  '--bo-attention-ink': '#c98500',
  '--bo-chart-axis': '#666666', // etichette predefinite di recharts
  '--bo-chart-cursor': 'rgba(42, 120, 214, 0.06)',
  '--bo-chart-tip-line': '#cccccc', // bordo del tooltip predefinito di recharts
  '--bo-ch-email': '#008758',
  '--bo-ch-pec': '#0073E6',
  '--bo-ch-app-io': '#0B3EE3',
  '--bo-ch-send': '#003366',
  '--bo-ch-postal': '#475569',
  '--bo-ch-protocol': '#334155',
  '--bo-ch-inad': '#0066CC',
  '--bo-ch-unknown': '#64748B',
  '--bo-data-critical': '#c0352b',
  '--bo-data-navy': 'var(--bi-navy)',
  '--bo-data-gold': 'var(--ms-gold-500)',
  '--bo-data-primary': 'var(--bi-primary)',
  '--bo-data-green': '#198754',
  '--bo-data-red': '#dc3545',
  '--bo-data-grey': '#6c757d',
  '--bo-data-silver': '#adb5bd',
  '--bo-data-cyan': '#0dcaf0',
  '--bo-data-yellow': '#ffc107',
  '--bo-data-blue': '#0d6efd',
  '--bo-data-teal': '#20c997',
  '--bo-data-indigo': '#6610f2',
  '--bo-data-orange': '#fd7e14',
  '--bo-data-pink': '#d63384',
  '--bo-logo-plate': '#ffffff', // il bg-white di oggi sotto i loghi
  '--bo-logo-plate-send': '#ffffff',
};

const DARK_SPEC: Vars = {
  '--bo-elev-0': '#0e1621',
  '--bo-elev-1': '#16212e',
  '--bo-elev-2': '#1d2a39',
  '--bo-elev-3': '#233245',
  '--bo-elev-4': '#2a3b50',
  '--bo-tooltip-bg': '#2a3b50', // suggerimenti = livello 4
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
  '--bo-success-fill': '#4cc07a',
  '--bo-pill-ok': '#173323',
  '--bo-warning-soft': '#3a3012',
  '--bo-on-warning-soft': '#f0cd6e',
  '--bo-row-hover': '#1c2a3b',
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
    const { light, base } = await themes();
    for (const [k, v] of Object.entries(LIGHT_TODAY)) {
      expect(resolve(light.vars[k], light.vars, base), k).toBe(resolve(v, light.vars, base));
    }
  });

  it('tema scuro = palette approvata dello spec', async () => {
    const { dark, base } = await themes();
    for (const [k, v] of Object.entries(DARK_SPEC)) expect(resolve(dark.vars[k], dark.vars, base), k).toBe(v);
  });
});

describe('theme.css: elevazione', () => {
  it('in scuro più un livello è in alto più è chiaro; sidebar sotto il livello 1, bordo alto sopra il 4', async () => {
    const { dark, base } = await themes();
    const lum = (role: string) => luminance(resolve(dark.vars[role], dark.vars, base));
    const order = ['--bo-sidebar-bg', '--bo-elev-0', '--bo-elev-1', '--bo-elev-2', '--bo-elev-3', '--bo-elev-4', '--bo-elev-edge'];
    for (let i = 1; i < order.length; i++) expect(lum(order[i]), order[i]).toBeGreaterThan(lum(order[i - 1]));
  });
});

describe('theme.css: contrasto WCAG AA', () => {
  async function below(name: 'light' | 'dark', pairs: Pair[], min: number) {
    const t = await themes();
    const { vars } = t[name];
    const surface = resolve(vars['--bo-surface'], vars, t.base);
    const value = (role: string) => (role.startsWith('#') ? role : resolve(vars[role], vars, t.base));
    const color = (role: string, under?: string) => flatten(value(role), under ? value(under) : surface);
    return pairs
      .map(([fg, bg, under]) => [fg, bg, contrast(color(fg, under), color(bg, under))] as const)
      .filter(([, , r]) => r < min)
      .map(([fg, bg, r]) => `${fg} su ${bg}: ${r.toFixed(2)}`);
  }

  for (const name of ['light', 'dark'] as const) {
    it(`testo ≥ 4.5:1 in ${name}`, async () => {
      expect(await below(name, TEXT_PAIRS, 4.5)).toEqual([]);
    });

    it(`bordi dei campi ≥ 3:1 in ${name}`, async () => {
      expect(await below(name, BORDER_PAIRS, 3)).toEqual([]);
    });

    it(`testo disattivato ≥ 3:1 in ${name}`, async () => {
      expect(await below(name, DISABLED_PAIRS, 3)).toEqual([]);
    });

    it(`colori dei dati e icone ≥ 3:1 in ${name}`, async () => {
      expect(await below(name, name === 'dark' ? DARK_GRAPHIC_PAIRS : LIGHT_GRAPHIC_PAIRS, 3)).toEqual([]);
    });
  }

  // Selettore del tema (backoffice-shell.css): la scelta attiva si distingue dalle
  // altre (WCAG 1.4.11, 3:1) e l'icona sotto il puntatore non spicca più di lei.
  for (const name of ['light', 'dark'] as const) {
    it(`selettore del tema: pomello ≥ 3:1 sulla pillola, icone leggibili in ${name}`, async () => {
      const t = await themes();
      const { vars } = t[name];
      const shell = parseBlocks(await readCss('../src/assets/css/backoffice-shell.css'));
      const decl = (selector: string, prop: string): string => {
        const b = shell.find((x) => x.selectors === selector);
        const m = b && new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;]+);`).exec(b.raw);
        if (!m) throw new Error(`${selector} { ${prop} } mancante`);
        return m[1].trim();
      };
      const color = (v: string) => flatten(resolve(v, vars, t.base), resolve(vars['--bo-surface'], vars, t.base));
      const track = color(decl('.bo-theme-switch', 'background'));
      const thumb = color(decl('.bo-theme-switch-thumb::before', 'background'));
      const active = color(decl('.bo-theme-switch-option.is-active', 'color'));
      const idle = color(decl('.bo-theme-switch-option', 'color'));
      const hover = color(decl('.bo-theme-switch-option:hover', 'color'));
      expect(contrast(thumb, track), 'pomello sulla pillola').toBeGreaterThanOrEqual(3);
      expect(contrast(active, thumb), 'icona scelta sul pomello').toBeGreaterThanOrEqual(4.5);
      expect(contrast(idle, track), 'icona non scelta').toBeGreaterThanOrEqual(4.5);
      expect(contrast(hover, track), 'icona sotto il puntatore').toBeGreaterThanOrEqual(4.5);
      // L'icona sotto il puntatore non spicca più della scelta: niente testo pieno (ink-1)
      expect(decl('.bo-theme-switch-option:hover', 'color')).not.toBe('var(--bo-ink-1)');
    });
  }

  it('calcolo del contrasto: bianco su nero = 21, uguale su uguale = 1', () => {
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrast('#6b7a90', '#6b7a90')).toBe(1);
    expect(contrast('#fff', '#ffffff')).toBe(1);
  });

  it('rgba() composto sul fondo', () => {
    expect(flatten('rgba(0, 102, 204, 0.08)', '#ffffff')).toBe('#ebf3fb');
    expect(flatten('#123456', '#ffffff')).toBe('#123456');
  });
});
