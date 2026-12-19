import { describe, expect, it } from 'vitest';
import { scrollToClearBottomBar } from '../src/lib/bottom-bar';

describe('scrollToClearBottomBar', () => {
  it('riga sotto la barra flottante → scorre quanto basta a portarla sopra, con margine', () => {
    // finestra 815, barra 57 + margine 16 → limite 742; riga che finisce a 810
    expect(scrollToClearBottomBar(810, 815, 57)).toBe(68);
  });

  it('riga già sopra la barra → nessuno scorrimento', () => {
    expect(scrollToClearBottomBar(700, 815, 57)).toBe(0);
    expect(scrollToClearBottomBar(742, 815, 57)).toBe(0);
  });

  it('nessuna barra in pagina → nessuno scorrimento', () => {
    expect(scrollToClearBottomBar(810, 815, 0)).toBe(0);
  });
});
