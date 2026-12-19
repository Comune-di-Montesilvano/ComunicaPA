import { describe, it, expect } from 'vitest';
import { foldText } from '../src/lib/text-fold';

describe('foldText', () => {
  it('toglie accenti e maiuscole', () => {
    expect(foldText('Città')).toBe('citta');
    expect(foldText("D'ANGÈLO")).toBe("d'angelo");
    expect(foldText('NICOLÒ ROSSI')).toBe('nicolo rossi');
  });

  it('lascia invariati testo senza accenti e caratteri speciali', () => {
    expect(foldText('tari 2026 % _')).toBe('tari 2026 % _');
    expect(foldText('')).toBe('');
  });

  it('accento composto o precomposto danno lo stesso risultato', () => {
    expect(foldText('Citta\u0300')).toBe(foldText('Citt\u00e0'));
  });
});
