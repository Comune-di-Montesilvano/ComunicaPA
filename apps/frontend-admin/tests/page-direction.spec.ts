import { describe, expect, it } from 'vitest';
import { pageDirection } from '../src/lib/page-direction';

describe('pageDirection', () => {
  it('avanti e indietro', () => {
    expect(pageDirection(1, 2)).toBe('next');
    expect(pageDirection(5, 3)).toBe('prev');
  });
  it('stessa pagina: nessuna animazione', () => {
    expect(pageDirection(2, 2)).toBeNull();
  });
  it('valori non validi: nessuna animazione', () => {
    expect(pageDirection(0, 1)).toBeNull();
    expect(pageDirection(1, Number.NaN)).toBeNull();
  });
});
