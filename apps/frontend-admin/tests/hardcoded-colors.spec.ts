import { describe, it, expect } from 'vitest';

// Guardia del tema scuro: fuori da theme.css (ruoli --bo-*) e tokens.css
// (palette dello stemma) nessun colore scritto a mano nei .css/.ts/.tsx di src/.
// Un colore che deve restare fisso (logo, fondino SEND, stemma, serie dei
// grafici) porta sulla stessa riga il commento  /* theme-ok: <motivo> */
// (nei .ts/.tsx anche  // theme-ok: <motivo>).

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

  it('nessun file ha colori fissi', async () => {
    const hits = (await sourceFiles())
      .filter(({ file }) => !ALLOWED_FILES.includes(file))
      .flatMap(({ file, text }) => hardcodedColors(file, text));
    expect(hits).toEqual([]);
  });

  // Nei .tsx/.ts i colori passano solo dai ruoli: --bi-*/--ms-* (palette fissa
  // dello stemma) e --bs-* (con il fallback di oggi) non cambiano col tema.
  // Bug reale: "Salva Impostazioni" con var(--bi-navy) restava navy in scuro.
  it('nei .tsx/.ts nessuna variabile di colore fuori dai ruoli --bo-*', async () => {
    const hits = (await sourceFiles())
      .filter(({ file }) => /\.tsx?$/.test(file))
      .flatMap(({ file, text }) => text.split('\n').flatMap((line, i) =>
        /var\(--(?:bi|ms|bs)-/.test(line) && !/theme-ok:\s*\S/.test(line) ? [`${file}:${i + 1}`] : []));
    expect(hits).toEqual([]);
  });
});
