import { describe, expect, it } from 'vitest';
import { CLICK_ORIGIN_MAX_AGE_MS, clickOrigin, createModalStack, shouldCloseModal } from '../src/modal-close';

describe('shouldCloseModal', () => {
  it('bloccata: nessun motivo chiude (scrittura OCR, POST firma remota)', () => {
    for (const reason of ['escape', 'backdrop', 'button'] as const) {
      expect(shouldCloseModal(reason, { locked: true, eventDefaultPrevented: false })).toBe(false);
    }
  });

  it('Esc già gestito da un bottone armato: disarma soltanto, la finestra resta', () => {
    expect(shouldCloseModal('escape', { locked: false, eventDefaultPrevented: true })).toBe(false);
  });

  it('Esc libero chiude', () => {
    expect(shouldCloseModal('escape', { locked: false, eventDefaultPrevented: false })).toBe(true);
  });

  it('sfondo o × non bloccati chiudono', () => {
    expect(shouldCloseModal('backdrop', { locked: false, eventDefaultPrevented: false })).toBe(true);
    expect(shouldCloseModal('button', { locked: false, eventDefaultPrevented: false })).toBe(true);
  });
});

describe('createModalStack', () => {
  it('solo la finestra in cima gestisce Esc (firma remota sopra la decisione)', () => {
    const s = createModalStack();
    s.push(1);
    s.push(2);
    expect(s.isTop(2)).toBe(true);
    expect(s.isTop(1)).toBe(false);
    s.remove(2);
    expect(s.isTop(1)).toBe(true);
    expect(s.size).toBe(1);
  });

  it('rimozione fuori ordine e doppio push', () => {
    const s = createModalStack();
    s.push(1);
    s.push(2);
    s.push(1);
    expect(s.isTop(1)).toBe(true);
    expect(s.size).toBe(2);
    s.remove(1);
    expect(s.isTop(2)).toBe(true);
    s.remove(3);
    s.remove(2);
    expect(s.size).toBe(0);
    expect(s.isTop(2)).toBe(false);
  });
});

describe('clickOrigin', () => {
  const rect = { left: 220, top: 40 };

  it('clic recente: origine nel punto del clic, relativa alla finestra', () => {
    expect(clickOrigin({ x: 300, y: 500, at: 1000 }, rect, 1200)).toBe('80px 460px');
  });

  it('clic fuori dalla finestra (riga a sinistra): origine fuori, la finestra cresce da lì', () => {
    expect(clickOrigin({ x: 100, y: 20, at: 1000 }, rect, 1000)).toBe('-120px -20px');
  });

  it('nessun clic o clic vecchio (apertura da tastiera): centro', () => {
    expect(clickOrigin(null, rect, 1000)).toBeNull();
    expect(clickOrigin({ x: 300, y: 500, at: 1000 }, rect, 1000 + CLICK_ORIGIN_MAX_AGE_MS + 1)).toBeNull();
  });
});
