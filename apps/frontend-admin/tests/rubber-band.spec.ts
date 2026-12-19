import { describe, expect, it } from 'vitest';
import { rubberBand } from '../src/lib/rubber-band';

describe('rubberBand', () => {
  it('zero resta zero', () => {
    expect(rubberBand(0, 500)).toBe(0);
  });
  it('resistenza: lo spostamento è sempre minore della distanza', () => {
    for (const d of [10, 100, 400, 2000]) expect(rubberBand(d, 500)).toBeLessThan(d);
  });
  it('cresce con la distanza ma non supera la dimensione', () => {
    expect(rubberBand(200, 500)).toBeGreaterThan(rubberBand(100, 500));
    expect(rubberBand(1e6, 500)).toBeLessThan(500);
  });
  it('simmetrico sul segno', () => {
    expect(rubberBand(-120, 500)).toBeCloseTo(-rubberBand(120, 500));
  });
  it('formula classica con costante 0.55', () => {
    // (1 - 1 / (d * c / dim + 1)) * dim
    expect(rubberBand(100, 500)).toBeCloseTo((1 - 1 / ((100 * 0.55) / 500 + 1)) * 500);
  });
  it('dimensione nulla o negativa: nessuno spostamento', () => {
    expect(rubberBand(100, 0)).toBe(0);
  });
});
