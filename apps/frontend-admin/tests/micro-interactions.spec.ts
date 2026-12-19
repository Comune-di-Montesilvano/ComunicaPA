import { describe, expect, it } from 'vitest';
import { indicatorStyle } from '../src/lib/sliding-indicator';
import { progressPercent } from '../src/lib/progress';

describe('indicatorStyle (linguetta che scivola)', () => {
  it('si porta sulla voce attiva: posizione con transform, misure dal riquadro', () => {
    expect(indicatorStyle({ left: 12, top: 40, width: 90, height: 32 })).toEqual({
      transform: 'translate(12px, 40px)',
      width: '90px',
      height: '32px',
      opacity: '1',
    });
  });
  it('arrotonda al mezzo pixel (niente sfocature da sub-pixel)', () => {
    expect(indicatorStyle({ left: 10.26, top: 0.74, width: 50.1, height: 20.9 })).toMatchObject({
      transform: 'translate(10.5px, 0.5px)',
      width: '50px',
      height: '21px',
    });
  });
  it('nessuna voce attiva: indicatore nascosto, posizione invariata', () => {
    expect(indicatorStyle(null)).toEqual({ opacity: '0' });
  });
  it('voce nascosta (misure zero): indicatore nascosto', () => {
    expect(indicatorStyle({ left: 0, top: 0, width: 0, height: 0 })).toEqual({ opacity: '0' });
  });
});

describe('progressPercent (bottone che diventa barra)', () => {
  it('percentuale intera arrotondata per difetto', () => {
    expect(progressPercent(0, 200)).toBe(0);
    expect(progressPercent(1, 3)).toBe(33);
    expect(progressPercent(199, 200)).toBe(99);
    expect(progressPercent(200, 200)).toBe(100);
  });
  it('limitata tra 0 e 100', () => {
    expect(progressPercent(300, 200)).toBe(100);
    expect(progressPercent(-5, 200)).toBe(0);
  });
  it('totale ignoto o non valido: 0', () => {
    expect(progressPercent(10, 0)).toBe(0);
    expect(progressPercent(10, Number.NaN)).toBe(0);
    expect(progressPercent(Number.NaN, 10)).toBe(0);
  });
});
