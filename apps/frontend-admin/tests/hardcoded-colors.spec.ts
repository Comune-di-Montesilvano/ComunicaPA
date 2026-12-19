import { describe, it, expect } from 'vitest';

// Guardia del tema scuro: fuori da theme.css (ruoli --bo-*) e tokens.css
// (palette dello stemma) nessun colore scritto a mano nei .css/.ts/.tsx di src/.
// Un colore che deve restare fisso (logo, fondino SEND, stemma, serie dei
// grafici) porta sulla stessa riga il commento  /* theme-ok: <motivo> */
// (nei .ts/.tsx anche  // theme-ok: <motivo>).
// PENDING_FILES = file non ancora migrati ai ruoli: si svuota, non si allunga.

const PENDING_FILES: string[] = [
  'App.tsx',
  'assets/css/app.css',
  'assets/css/backoffice-shell.css',
  'assets/css/campaign-detail.css',
  'assets/css/motion.css',
  'assets/css/no-bootstrap-compat.css',
  'assets/css/notification-detail.css',
  'assets/css/statistics.css',
  'components/DashboardView.tsx',
  'components/StatisticsView.tsx',
  'components/TemplateEditor.tsx',
  'components/legal-attention/LegalAttentionCard.tsx',
  'components/stats-utils.ts', // serie dei grafici: Task 5
  'data/channels.ts', // colori dei canali: Task 5
  'views/ArricchimentoView.tsx',
  'views/CampaignListView.tsx',
  'views/TemplateView.tsx',
  'views/campaign-detail/CampaignDetailView.tsx',
  'views/settings/MotoriTab.tsx',
  'views/settings/SettingsView.tsx',
  'views/wizard/StepMapping.tsx',
  'views/wizard/StepSetup.tsx',
  'views/wizard/StepSingleRecipients.tsx',
  'views/wizard/StepTemplate.tsx',
  'views/wizard/WizardPreviews.tsx',
];

const ALLOWED_FILES = ['assets/css/theme.css', 'assets/css/tokens.css'];

const COLOR_PATTERNS: Array<[string, RegExp]> = [
  ['esadecimale', /(?<![&\w])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/],
  ['rgb()', /\brgba?\(\s*[\d.]/],
  ['hsl()', /\bhsla?\(\s*[\d.]/],
  ['nome', /(?<![\w-])(?:white|black)(?![\w-])/],
];

type Fs = {
  readFileSync(p: URL, enc: 'utf8'): string;
  readdirSync(p: URL, opts: { recursive: true }): string[];
};

async function sourceFiles(): Promise<Array<{ file: string; text: string }>> {
  // tsconfig dei test senza tipi Node: import dinamico tipizzato a mano (come resend-scan.spec)
  const fs = (await import('node:fs' as string)) as Fs;
  const srcDir = new URL('../src/', import.meta.url);
  return fs
    .readdirSync(srcDir, { recursive: true })
    .map((f) => f.replace(/\\/g, '/'))
    .filter((f) => /\.(css|tsx?)$/.test(f) && !f.startsWith('debug/'))
    .map((file) => ({ file, text: fs.readFileSync(new URL(file, srcDir), 'utf8') }));
}

/** Righe con un colore fisso non giustificato: `file:riga [tipo]`. */
function hardcodedColors(file: string, text: string): string[] {
  const hits: string[] = [];
  text.split('\n').forEach((raw, i) => {
    if (/theme-ok:\s*\S/.test(raw)) return;
    const line = raw.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, '$1');
    for (const [kind, re] of COLOR_PATTERNS) {
      if (re.test(line)) hits.push(`${file}:${i + 1} [${kind}]`);
    }
  });
  return hits;
}

describe('nessun colore fisso fuori dai token', () => {
  it('riconosce i colori fissi e le eccezioni', () => {
    const sample = [
      'a { color: #fff; }',
      'b { background: rgba(0, 0, 0, .4); }',
      'f { color: hsl(210 20% 40%); border-color: #abcd; }',
      "const c = '#2a78d6' // theme-ok: serie del grafico",
      "<i style={{ color: 'white' }} />",
      'c { color: var(--bo-ink-1); white-space: nowrap; }',
      'd { background: #fff8d9; } /* theme-ok: fondino logo SEND */',
      '#root { color: var(--bo-ink-1); }',
      'e { color: rgba(var(--x), .5); } /* era #fff */',
      '<a href="/guida#accesso">&#160;</a>',
    ].join('\n');
    expect(hardcodedColors('x.css', sample)).toEqual([
      'x.css:1 [esadecimale]', 'x.css:2 [rgb()]', 'x.css:3 [esadecimale]', 'x.css:3 [hsl()]', 'x.css:5 [nome]',
    ]);
  });

  it('i file migrati non hanno colori fissi', async () => {
    const hits = (await sourceFiles())
      .filter(({ file }) => !ALLOWED_FILES.includes(file) && !PENDING_FILES.includes(file))
      .flatMap(({ file, text }) => hardcodedColors(file, text));
    expect(hits).toEqual([]);
  });

  it('PENDING_FILES elenca solo file esistenti che hanno ancora colori fissi', async () => {
    const files = new Map((await sourceFiles()).map((f) => [f.file, f.text]));
    const stale = PENDING_FILES.filter((f) => !files.has(f) || hardcodedColors(f, files.get(f) ?? '').length === 0);
    expect(stale).toEqual([]);
  });
});
