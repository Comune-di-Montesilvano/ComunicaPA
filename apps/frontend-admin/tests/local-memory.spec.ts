import { describe, expect, it } from 'vitest';
import {
  RECENT_MAX, dropRecent, pushRecent, readRecent, readWizardDefaults, saveWizardDefaults,
  type StorageLike,
} from '../src/lib/local-memory';

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}

const at = (min: number) => new Date(Date.UTC(2026, 11, 19, 10, min));

describe('campagne aperte di recente', () => {
  it('vuoto senza nulla salvato', () => {
    expect(readRecent(memoryStorage(), 'mrossi')).toEqual([]);
  });

  it('sei aperture → ultime 5, la più recente in testa', () => {
    const st = memoryStorage();
    for (let i = 1; i <= 6; i++) pushRecent(st, 'mrossi', { id: `c${i}`, name: `Campagna ${i}` }, at(i));
    const list = readRecent(st, 'mrossi');
    expect(RECENT_MAX).toBe(5);
    expect(list.map((r) => r.id)).toEqual(['c6', 'c5', 'c4', 'c3', 'c2']);
    expect(list[0]).toEqual({ id: 'c6', name: 'Campagna 6', openedAt: at(6).toISOString() });
  });

  it('riaprire una campagna già in lista la porta in testa senza doppioni (nome aggiornato)', () => {
    const st = memoryStorage();
    pushRecent(st, 'mrossi', { id: 'a', name: 'A' }, at(1));
    pushRecent(st, 'mrossi', { id: 'b', name: 'B' }, at(2));
    const list = pushRecent(st, 'mrossi', { id: 'a', name: 'A rinominata' }, at(3));
    expect(list.map((r) => r.id)).toEqual(['a', 'b']);
    expect(list[0].name).toBe('A rinominata');
    expect(readRecent(st, 'mrossi')).toEqual(list);
  });

  it('dropRecent toglie solo quella campagna', () => {
    const st = memoryStorage();
    pushRecent(st, 'mrossi', { id: 'a', name: 'A' }, at(1));
    pushRecent(st, 'mrossi', { id: 'b', name: 'B' }, at(2));
    dropRecent(st, 'mrossi', 'a');
    expect(readRecent(st, 'mrossi').map((r) => r.id)).toEqual(['b']);
    dropRecent(st, 'mrossi', 'inesistente');
    expect(readRecent(st, 'mrossi').map((r) => r.id)).toEqual(['b']);
  });

  it('utenti diversi non vedono le aperture altrui', () => {
    const st = memoryStorage();
    pushRecent(st, 'mrossi', { id: 'a', name: 'A' }, at(1));
    expect(readRecent(st, 'gverdi')).toEqual([]);
    expect(st.data.has('comunicapa:recent:mrossi')).toBe(true);
  });

  it('JSON corrotto o di forma sbagliata → lista vuota, voci malformate scartate', () => {
    const st = memoryStorage();
    st.setItem('comunicapa:recent:mrossi', '{non json');
    expect(readRecent(st, 'mrossi')).toEqual([]);
    st.setItem('comunicapa:recent:mrossi', '{"id":"a"}');
    expect(readRecent(st, 'mrossi')).toEqual([]);
    st.setItem('comunicapa:recent:mrossi', JSON.stringify([null, 3, { id: 'a' }, { id: 'b', name: 'B', openedAt: 'x' }]));
    expect(readRecent(st, 'mrossi')).toEqual([{ id: 'b', name: 'B', openedAt: 'x' }]);
    // dopo un JSON corrotto si riparte da capo
    st.setItem('comunicapa:recent:mrossi', '{non json');
    expect(pushRecent(st, 'mrossi', { id: 'c', name: 'C' }, at(1)).map((r) => r.id)).toEqual(['c']);
  });

  it('storage pieno o disabilitato → nessuna eccezione', () => {
    const broken: StorageLike = {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: () => { throw new Error('SecurityError'); },
    };
    expect(readRecent(broken, 'mrossi')).toEqual([]);
    expect(() => pushRecent(broken, 'mrossi', { id: 'a', name: 'A' }, at(1))).not.toThrow();
    expect(pushRecent(broken, 'mrossi', { id: 'a', name: 'A' }, at(1)).map((r) => r.id)).toEqual(['a']);
    expect(() => dropRecent(broken, 'mrossi', 'a')).not.toThrow();
    const full: StorageLike = { ...memoryStorage(), setItem: () => { throw new Error('QuotaExceededError'); } };
    expect(() => pushRecent(full, 'mrossi', { id: 'a', name: 'A' }, at(1))).not.toThrow();
  });
});

describe('valori ricordati del wizard', () => {
  it('vuoto senza nulla salvato', () => {
    expect(readWizardDefaults(memoryStorage(), 'mrossi')).toEqual({});
  });

  it('salva e rilegge per utente', () => {
    const st = memoryStorage();
    saveWizardDefaults(st, 'mrossi', { mailConfigByChannel: { PEC: 'p1', EMAIL: 'e1' }, ioServiceId: 's1' });
    expect(readWizardDefaults(st, 'mrossi')).toEqual({ mailConfigByChannel: { PEC: 'p1', EMAIL: 'e1' }, ioServiceId: 's1' });
    expect(readWizardDefaults(st, 'gverdi')).toEqual({});
    expect(st.data.has('comunicapa:wizard-defaults:mrossi')).toBe(true);
  });

  it('JSON corrotto o campi di tipo sbagliato → ignorati', () => {
    const st = memoryStorage();
    st.setItem('comunicapa:wizard-defaults:mrossi', 'nope');
    expect(readWizardDefaults(st, 'mrossi')).toEqual({});
    st.setItem('comunicapa:wizard-defaults:mrossi', '[1,2]');
    expect(readWizardDefaults(st, 'mrossi')).toEqual({});
    st.setItem('comunicapa:wizard-defaults:mrossi', JSON.stringify({ mailConfigByChannel: { PEC: 5, EMAIL: 'e1', SEND: 'x' }, ioServiceId: 7 }));
    expect(readWizardDefaults(st, 'mrossi')).toEqual({ mailConfigByChannel: { EMAIL: 'e1' } });
  });

  it('storage che lancia → nessuna eccezione', () => {
    const broken: StorageLike = {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: () => { throw new Error('SecurityError'); },
    };
    expect(readWizardDefaults(broken, 'mrossi')).toEqual({});
    expect(() => saveWizardDefaults(broken, 'mrossi', { ioServiceId: 's1' })).not.toThrow();
  });
});
