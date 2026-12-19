import { describe, expect, it } from 'vitest';
import { createModalStack, shouldCloseModal } from '../src/modal-close';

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
