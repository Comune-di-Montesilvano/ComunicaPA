import { EventEmitter } from 'events';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installSignalHandlers } from './install-signal-handlers.js';

describe('installSignalHandlers', () => {
  const never = () => new Promise<never>(() => undefined);
  let source: EventEmitter;
  let calls: string[];
  const exit = vi.fn();
  const setup = (drain: () => Promise<unknown>, close: () => Promise<void>) => {
    const app = {
      get: () => ({ drain: (ms: number) => { calls.push(`drain:${ms}`); return drain(); } }),
      close: () => { calls.push('close'); return close(); },
    } as unknown as INestApplication;
    installSignalHandlers(app, { drainMs: 50_000, closeMs: 8_000, exit, source });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    source = new EventEmitter();
    calls = [];
    exit.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(['SIGTERM', 'SIGINT'])('%s → drain, chiusura, uscita 0', async (signal) => {
    setup(async () => ({ forced: [] }), async () => undefined);
    source.emit(signal);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['drain:50000', 'close']);
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('un secondo segnale durante lo stop è ignorato', async () => {
    let finish!: () => void;
    setup(() => new Promise<void>((r) => { finish = r; }), async () => undefined);
    source.emit('SIGTERM');
    source.emit('SIGTERM');
    source.emit('SIGINT');
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['drain:50000', 'close']);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('chiusura appesa → uscita 1 dopo closeMs', async () => {
    setup(async () => undefined, never);
    source.emit('SIGTERM');
    await vi.advanceTimersByTimeAsync(7_999);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('drain appeso → uscita 1 entro drainMs + closeMs', async () => {
    setup(never, async () => undefined);
    source.emit('SIGTERM');
    await vi.advanceTimersByTimeAsync(58_000);
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('errore nella chiusura → uscita 1', async () => {
    setup(async () => undefined, async () => { throw new Error('boom'); });
    source.emit('SIGTERM');
    await vi.advanceTimersByTimeAsync(0);
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });
});
