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

  it('shared con el null: transizione senza errori', () => {
    const start = vi.fn((cb: () => void) => cb());
    const u = vi.fn();
    withViewTransition(u, { el: null, name: 'x' }, env({ startViewTransition: start }));
    expect(start).toHaveBeenCalledTimes(1);
    expect(u).toHaveBeenCalledTimes(1);
  });
});
