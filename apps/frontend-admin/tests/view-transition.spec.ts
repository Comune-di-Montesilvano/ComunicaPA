import { describe, expect, it, vi } from 'vitest';
import { withViewTransition, type TransitionEnv } from '../src/lib/view-transition';

const el = () => ({ style: { viewTransitionName: '' } });
const env = (over: Partial<TransitionEnv> = {}): TransitionEnv =>
  ({ prefersReducedMotion: false, flushSync: (fn) => fn(), ...over });

describe('withViewTransition', () => {
  it('senza startViewTransition: update sincrono, nome condiviso non toccato', () => {
    const u = vi.fn();
    const e = el();
    withViewTransition(u, { el: e, name: 'notif-subject' }, env());
    expect(u).toHaveBeenCalledTimes(1);
    expect(e.style.viewTransitionName).toBe('');
  });

  it('reduced motion: niente transizione', () => {
    const start = vi.fn();
    const u = vi.fn();
    withViewTransition(u, undefined, env({ startViewTransition: start, prefersReducedMotion: true }));
    expect(start).not.toHaveBeenCalled();
    expect(u).toHaveBeenCalledTimes(1);
  });

  it('supportata: nome messo prima, tolto dentro il callback prima di update, update via flushSync', () => {
    const e = el();
    const seen: string[] = [];
    const flush = vi.fn((fn: () => void) => fn());
    const start = vi.fn((cb: () => void) => { seen.push(e.style.viewTransitionName); cb(); });
    withViewTransition(
      () => seen.push(`update:${e.style.viewTransitionName}`),
      { el: e, name: 'notif-subject' },
      env({ startViewTransition: start, flushSync: flush }),
    );
    expect(seen).toEqual(['notif-subject', 'update:']);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('startViewTransition che lancia: update eseguito una volta, nome ripulito', () => {
    const e = el();
    const u = vi.fn();
    withViewTransition(u, { el: e, name: 'x' }, env({ startViewTransition: () => { throw new Error('InvalidStateError'); } }));
    expect(u).toHaveBeenCalledTimes(1);
    expect(e.style.viewTransitionName).toBe('');
  });

  it('startViewTransition che lancia dopo il callback: update non ripetuto', () => {
    const u = vi.fn();
    withViewTransition(u, undefined, env({ startViewTransition: (cb) => { cb(); throw new Error('boom'); } }));
    expect(u).toHaveBeenCalledTimes(1);
  });

  it('target: nome dato al nuovo elemento dopo update, tolto a transizione finita', async () => {
    const target = el();
    let finish!: () => void;
    const finished = new Promise<void>((r) => { finish = r; });
    const seen: string[] = [];
    withViewTransition(() => seen.push('update'), { el: el(), name: 'notif-subject', target: () => target },
      env({ startViewTransition: (cb) => { cb(); seen.push(`target:${target.style.viewTransitionName}`); return { finished }; } }));
    expect(seen).toEqual(['update', 'target:notif-subject']);
    finish();
    await finished;
    await Promise.resolve();
    expect(target.style.viewTransitionName).toBe('');
  });

  it('target: senza supporto il nome non viene mai assegnato', () => {
    const target = el();
    withViewTransition(() => {}, { el: el(), name: 'x', target: () => target }, env());
    expect(target.style.viewTransitionName).toBe('');
  });

  it('target: transizione rifiutata (finished in errore) pulisce comunque il nome', async () => {
    const target = el();
    const finished = Promise.reject(new Error('skipped'));
    withViewTransition(() => {}, { el: el(), name: 'x', target: () => target },
      env({ startViewTransition: (cb) => { cb(); return { finished }; } }));
    await finished.catch(() => {});
    await Promise.resolve();
    expect(target.style.viewTransitionName).toBe('');
  });

  it('rootClass: classe su <html> durante la transizione, tolta a fine', async () => {
    const cls = new Set<string>();
    const root = { classList: { add: (c: string) => { cls.add(c); }, remove: (c: string) => { cls.delete(c); } } };
    let finish!: () => void;
    const finished = new Promise<void>((r) => { finish = r; });
    const seen: boolean[] = [];
    withViewTransition(() => {}, { rootClass: 'vt-tab-forward' },
      env({ root, startViewTransition: (cb) => { seen.push(cls.has('vt-tab-forward')); cb(); return { finished }; } }));
    expect(seen).toEqual([true]);
    expect(cls.has('vt-tab-forward')).toBe(true);
    finish();
    await finished;
    await Promise.resolve();
    expect(cls.has('vt-tab-forward')).toBe(false);
  });

  it('rootClass: la fine della transizione precedente non toglie la classe a quella nuova', async () => {
    const cls = new Set<string>();
    const root = { classList: { add: (c: string) => { cls.add(c); }, remove: (c: string) => { cls.delete(c); } } };
    const finishers: (() => void)[] = [];
    const start = (cb: () => void) => {
      cb();
      const finished = new Promise<void>((r) => { finishers.push(r); });
      return { finished };
    };
    withViewTransition(() => {}, { rootClass: 'vt-page' }, env({ root, startViewTransition: start }));
    withViewTransition(() => {}, { rootClass: 'vt-page' }, env({ root, startViewTransition: start }));
    // La prima (interrotta dalla seconda) finisce: la classe serve ancora alla seconda
    finishers[0]();
    await Promise.resolve();
    await Promise.resolve();
    expect(cls.has('vt-page')).toBe(true);
    finishers[1]();
    await Promise.resolve();
    await Promise.resolve();
    expect(cls.has('vt-page')).toBe(false);
  });

  it('rootClass: una transizione nuova toglie la classe di quella in corso (vt-theme → cambio vista)', async () => {
    const cls = new Set<string>();
    const root = { classList: { add: (c: string) => { cls.add(c); }, remove: (c: string) => { cls.delete(c); } } };
    const finishers: (() => void)[] = [];
    const start = (cb: () => void) => {
      cb();
      return { finished: new Promise<void>((r) => { finishers.push(r); }) };
    };
    withViewTransition(() => {}, { rootClass: 'vt-theme' }, env({ root, startViewTransition: start }));
    expect(cls.has('vt-theme')).toBe(true);
    withViewTransition(() => {}, { rootClass: 'vt-page' }, env({ root, startViewTransition: start }));
    expect([...cls]).toEqual(['vt-page']);
    withViewTransition(() => {}, {}, env({ root, startViewTransition: start }));
    expect(cls.size).toBe(0);
    // La fine delle transizioni sostituite non rimette né toglie nulla
    finishers.forEach((f) => f());
    await Promise.resolve();
    await Promise.resolve();
    expect(cls.size).toBe(0);
  });

  it('rootClass: tolta anche se startViewTransition lancia', () => {
    const cls = new Set<string>();
    const root = { classList: { add: (c: string) => { cls.add(c); }, remove: (c: string) => { cls.delete(c); } } };
    const u = vi.fn();
    withViewTransition(u, { rootClass: 'x' }, env({ root, startViewTransition: () => { throw new Error('boom'); } }));
    expect(cls.size).toBe(0);
    expect(u).toHaveBeenCalledTimes(1);
  });

  it('rootClass: senza supporto non viene mai aggiunta', () => {
    const add = vi.fn();
    withViewTransition(() => {}, { rootClass: 'x' }, env({ root: { classList: { add, remove: vi.fn() } } }));
    expect(add).not.toHaveBeenCalled();
  });

  it('shared con el null: transizione senza errori', () => {
    const start = vi.fn((cb: () => void) => cb());
    const u = vi.fn();
    withViewTransition(u, { el: null, name: 'x' }, env({ startViewTransition: start }));
    expect(start).toHaveBeenCalledTimes(1);
    expect(u).toHaveBeenCalledTimes(1);
  });

  it('transizione saltata da una piu recente: ready rifiutato non resta senza gestore', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    // Ambiente node dei test; i tipi node non sono nel tsconfig dei test frontend.
    type Listener = (reason: unknown) => void;
    const proc = (globalThis as unknown as { process: { on(e: string, f: Listener): void; off(e: string, f: Listener): void } }).process;
    proc.on('unhandledRejection', onUnhandled);
    try {
      const skipped = () => Promise.reject(new DOMException('Transition was skipped', 'AbortError'));
      withViewTransition(() => {}, undefined,
        env({ startViewTransition: (cb) => { cb(); return { finished: Promise.resolve(), ready: skipped(), updateCallbackDone: Promise.resolve() }; } }));
      await new Promise((r) => setTimeout(r, 10));
      expect(unhandled).toEqual([]);
    } finally {
      proc.off('unhandledRejection', onUnhandled);
    }
  });
});
