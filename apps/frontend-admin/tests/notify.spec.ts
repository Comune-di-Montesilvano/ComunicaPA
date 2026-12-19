import { describe, expect, it } from 'vitest';
import { TOAST_AUTO_DISMISS_MS, TOAST_ERROR_DISMISS_MS, TOAST_MAX_VISIBLE, createToastStore, type Toast } from '../src/notify';

// Timer finto: avanza solo con advance(), senza orologio reale.
function fakeClock() {
  let t = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { at: t + ms, fn });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: (h: ReturnType<typeof setTimeout>) => {
      timers.delete(h as unknown as number);
    },
    advance(ms: number) {
      const target = t + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, v]) => v.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        t = due[1].at;
        due[1].fn();
      }
      t = target;
    },
  };
}

function setup() {
  const clock = fakeClock();
  const store = createToastStore(clock);
  let list: Toast[] = [];
  store.subscribe((l) => { list = l; });
  return { clock, store, get list() { return list; } };
}

describe('notify store', () => {
  it('errore: si chiude da solo a 10000 ms', () => {
    const s = setup();
    s.store.error('Errore ROSSI MARIO');
    s.clock.advance(TOAST_ERROR_DISMISS_MS - 1);
    expect(s.list.map((t) => t.message)).toEqual(['Errore ROSSI MARIO']);
    s.clock.advance(1);
    expect(s.list).toHaveLength(0);
  });

  it('errore ripetuto: riparte da 10000 ms', () => {
    const s = setup();
    s.store.error('boom');
    s.clock.advance(6000);
    s.store.error('boom');
    s.clock.advance(TOAST_ERROR_DISMISS_MS - 1);
    expect(s.list).toHaveLength(1);
    s.clock.advance(1);
    expect(s.list).toHaveLength(0);
  });

  it('dismissMessage: chiude solo l\'avviso con quel testo', () => {
    const s = setup();
    s.store.error('Inserisci il nome');
    s.store.error('Errore ANPR');
    s.store.dismissMessage('Inserisci il nome');
    expect(s.list.map((t) => t.message)).toEqual(['Errore ANPR']);
    s.store.dismissMessage('non c\'è');
    expect(s.list).toHaveLength(1);
  });

  it('info e successo spariscono a 5000 ms', () => {
    const s = setup();
    s.store.info('a');
    s.store.success('b');
    s.clock.advance(TOAST_AUTO_DISMISS_MS - 1);
    expect(s.list).toHaveLength(2);
    s.clock.advance(1);
    expect(s.list).toHaveLength(0);
  });

  it('il quinto toast sfratta il non-errore più vecchio', () => {
    const s = setup();
    s.store.error('e1');
    s.store.info('i1');
    s.store.success('s1');
    s.store.error('e2');
    s.store.info('nuovo');
    expect(s.list).toHaveLength(TOAST_MAX_VISIBLE);
    expect(s.list.map((t) => t.message)).toEqual(['e1', 's1', 'e2', 'nuovo']);
  });

  it('4 errori + 1 info: gli errori restano, l\'info non resta', () => {
    const s = setup();
    for (const m of ['e1', 'e2', 'e3', 'e4']) s.store.error(m);
    s.store.info('i');
    expect(s.list.map((t) => t.message)).toEqual(['e1', 'e2', 'e3', 'e4']);
  });

  it('4 errori + 5° errore: il limite regge, cade il più vecchio', () => {
    const s = setup();
    for (const m of ['e1', 'e2', 'e3', 'e4', 'e5']) s.store.error(m);
    expect(s.list.map((t) => t.message)).toEqual(['e2', 'e3', 'e4', 'e5']);
  });

  it('stesso tipo e stesso messaggio ancora visibile: nessun duplicato', () => {
    const s = setup();
    s.store.error('boom');
    s.store.error('boom');
    s.store.error('boom');
    expect(s.list).toHaveLength(1);
    s.store.info('boom');
    expect(s.list).toHaveLength(2);
  });

  it('duplicato info: riparte il timer da 5 s', () => {
    const s = setup();
    s.store.info('x');
    s.clock.advance(4000);
    s.store.info('x');
    s.clock.advance(4000);
    expect(s.list).toHaveLength(1);
    s.clock.advance(1000);
    expect(s.list).toHaveLength(0);
  });

  it('dismiss(id) rimuove il toast e il suo timer', () => {
    const s = setup();
    s.store.error('a');
    s.store.info('b');
    s.store.dismiss(s.list[0].id);
    expect(s.list.map((t) => t.message)).toEqual(['b']);
    s.store.dismiss(999);
    expect(s.list).toHaveLength(1);
  });

  it('info/successo sticky: mai auto-chiusi, restano info/successo', () => {
    const s = setup();
    s.store.info('Attenzione: firma', { sticky: true });
    s.store.success('Allegati caricati', { sticky: true });
    s.clock.advance(60_000);
    expect(s.list.map((t) => [t.kind, t.message])).toEqual([['info', 'Attenzione: firma'], ['success', 'Allegati caricati']]);
  });

  it('sticky: il doppione non si duplica e diventa persistente', () => {
    const s = setup();
    s.store.info('x');
    s.store.info('x', { sticky: true });
    expect(s.list).toHaveLength(1);
    s.clock.advance(60_000);
    expect(s.list).toHaveLength(1);
  });

  it('sticky non-errore: sfrattato come gli altri non-errori', () => {
    const s = setup();
    s.store.info('i-sticky', { sticky: true });
    s.store.error('e1');
    s.store.error('e2');
    s.store.success('s1');
    s.store.info('nuovo');
    expect(s.list.map((t) => t.message)).toEqual(['e1', 'e2', 's1', 'nuovo']);
  });

  it('dismissErrors: chiude gli errori, restano info/successo e sticky', () => {
    const s = setup();
    s.store.error('Errore ANPR');
    s.store.info('Nota', { sticky: true });
    s.store.success('Salvato');
    s.store.dismissErrors();
    expect(s.list.map((t) => t.message)).toEqual(['Nota', 'Salvato']);
    s.clock.advance(TOAST_AUTO_DISMISS_MS);
    expect(s.list.map((t) => t.message)).toEqual(['Nota']);
  });

  it('dismissErrors senza errori: nessuna emissione', () => {
    const s = setup();
    s.store.info('Nota', { sticky: true });
    let calls = 0;
    s.store.subscribe(() => { calls++; });
    calls = 0;
    s.store.dismissErrors();
    expect(calls).toBe(0);
  });

  it('subscribe riceve subito lo stato e unsubscribe funziona', () => {
    const clock = fakeClock();
    const store = createToastStore(clock);
    store.error('a');
    const seen: number[] = [];
    const off = store.subscribe((l) => seen.push(l.length));
    expect(seen).toEqual([1]);
    off();
    store.error('b');
    expect(seen).toEqual([1]);
  });

  it('pause: info in pausa non si chiude, ripreso si chiude dopo il residuo', () => {
    const s = setup();
    s.store.info('Nota');
    s.clock.advance(2000);
    const id = s.list[0].id;
    s.store.pause(id);
    s.clock.advance(60_000);
    expect(s.list).toHaveLength(1);
    s.store.resume(id);
    s.clock.advance(TOAST_AUTO_DISMISS_MS - 2000 - 1);
    expect(s.list).toHaveLength(1);
    s.clock.advance(1);
    expect(s.list).toHaveLength(0);
  });

  it('pause/resume ripetuti: nessun accumulo, nessun azzeramento (anche errori)', () => {
    const s = setup();
    s.store.error('boom');
    const id = s.list[0].id;
    for (let i = 0; i < 3; i++) {
      s.clock.advance(2000);
      s.store.pause(id);
      s.store.pause(id);
      s.clock.advance(5000);
      s.store.resume(id);
      s.store.resume(id);
    }
    // 6000 ms consumati sui 10000
    s.clock.advance(TOAST_ERROR_DISMISS_MS - 6000 - 1);
    expect(s.list).toHaveLength(1);
    s.clock.advance(1);
    expect(s.list).toHaveLength(0);
  });

  it('doppione mentre in pausa: resta in pausa e il conto riparte pieno alla ripresa', () => {
    const s = setup();
    s.store.success('Salvato');
    s.clock.advance(3000);
    const id = s.list[0].id;
    s.store.pause(id);
    s.store.success('Salvato');
    s.clock.advance(60_000);
    expect(s.list).toHaveLength(1);
    s.store.resume(id);
    s.clock.advance(TOAST_AUTO_DISMISS_MS - 1);
    expect(s.list).toHaveLength(1);
    s.clock.advance(1);
    expect(s.list).toHaveLength(0);
  });

  it('pause/resume su sticky o id sconosciuto: nessun effetto', () => {
    const s = setup();
    s.store.info('Fisso', { sticky: true });
    const id = s.list[0].id;
    s.store.pause(id);
    s.store.resume(id);
    s.store.pause(999);
    s.store.resume(999);
    s.clock.advance(60_000);
    expect(s.list).toHaveLength(1);
  });
});
