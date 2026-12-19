import { describe, it, expect } from 'vitest';

// Nessun dialogo nativo del browser nel backoffice: le azioni irreversibili si
// confermano con ConfirmButton (doppio clic con pausa), gli esiti con notify.
const PATTERNS: Array<[string, RegExp]> = [
  ['confirm', /\b(window\.)?confirm\(/],
  ['alert', /\b(window\.)?alert\(/],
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
    .filter((f) => /\.(ts|tsx)$/.test(f) && !f.startsWith('debug/'))
    .map((file) => ({ file, text: fs.readFileSync(new URL(file, srcDir), 'utf8') }));
}

describe('nessun dialogo nativo in src/', () => {
  for (const [name, re] of PATTERNS) {
    it(`niente ${name}()`, async () => {
      const hits: string[] = [];
      for (const { file, text } of await sourceFiles()) {
        text.split('\n').forEach((line, i) => {
          if (re.test(line)) hits.push(`${file}:${i + 1}`);
        });
      }
      expect(hits).toEqual([]);
    });
  }
});

// Un contenitore interno con overscroll-behavior none/contain non passa la rotella alla
// pagina: se è corto o già al bordo la pagina resta bloccata (tabella destinatari, 2026-12-19).
// Il rimbalzo nativo si spegne solo su html/body e sulle finestre (motion.css).
describe('nessun overscroll-behavior nei componenti', () => {
  it('niente overscrollBehavior in src/', async () => {
    const hits: string[] = [];
    for (const { file, text } of await sourceFiles()) {
      text.split('\n').forEach((line, i) => {
        if (/overscrollBehavior/.test(line)) hits.push(`${file}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });
});
