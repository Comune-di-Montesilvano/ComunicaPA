import { WorkerHost } from '@nestjs/bullmq';
import type { DiscoveryService } from '@nestjs/core';
import type { SchedulerRegistry } from '@nestjs/schedule';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ShutdownService } from './shutdown.service.js';

class FakeProcessor extends WorkerHost {
  constructor(private readonly fake: unknown) {
    super();
  }
  override get worker(): never {
    return this.fake as never;
  }
  async process(): Promise<void> {}
}

const never = () => new Promise<void>(() => undefined);

describe('ShutdownService', () => {
  let calls: string[];
  const makeWorker = (name: string, pause: () => Promise<void> = async () => undefined) => ({
    name,
    pause: vi.fn(() => {
      calls.push(`pause:${name}`);
      return pause();
    }),
    close: vi.fn(async (force: boolean) => {
      calls.push(`close:${name}:${force}`);
    }),
  });
  const makeService = (workers: unknown[]) => {
    const discovery = {
      getProviders: () => [
        { instance: undefined },
        { instance: { altro: true } },
        ...workers.map((w) => ({ instance: new FakeProcessor(w) })),
      ],
    } as unknown as DiscoveryService;
    const scheduler = {
      getCronJobs: () => new Map([['c1', { stop: () => void calls.push('cron-stop') }]]),
    } as unknown as SchedulerRegistry;
    return new ShutdownService(discovery, scheduler);
  };

  beforeEach(() => {
    calls = [];
  });

  it('ferma i cron prima di mettere in pausa i worker, poi li chiude senza forzare', async () => {
    const service = makeService([makeWorker('pec')]);
    expect(service.stopping).toBe(false);
    expect(await service.drain(1000)).toEqual({ forced: [] });
    expect(service.stopping).toBe(true);
    expect(calls).toEqual(['cron-stop', 'pause:pec', 'close:pec:false']);
  });

  it('aspetta le attività tracciate', async () => {
    const service = makeService([]);
    let finish!: () => void;
    const activity = service.track('SEND', () => new Promise<string>((r) => { finish = () => r('fatto'); }));
    let drained = false;
    const drain = service.drain(5000).then((r) => { drained = true; return r; });
    await new Promise((r) => setTimeout(r, 20));
    expect(drained).toBe(false);
    finish();
    expect(await drain).toEqual({ forced: [] });
    expect(await activity).toBe('fatto');
  });

  it('un\'attività tracciata che fallisce rilancia a chi la chiama ma non blocca lo stop', async () => {
    const service = makeService([]);
    await expect(service.track('SEND', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await service.drain(1000)).toEqual({ forced: [] });
  });

  it('dopo lo stop track non esegue nulla', async () => {
    const service = makeService([]);
    await service.drain(1000);
    const fn = vi.fn();
    expect(await service.track('SEND', fn)).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
  });

  it('alla scadenza forza solo ciò che è ancora in corso e lo elenca', async () => {
    const free = makeWorker('email');
    const busy = makeWorker('enrichment', never);
    const service = makeService([free, busy]);
    void service.track('SEND', never);
    const result = await service.drain(30);
    expect(result.forced.sort()).toEqual(['SEND', 'enrichment']);
    expect(free.close).toHaveBeenCalledWith(false);
    expect(busy.close).toHaveBeenCalledWith(true);
  });

  it('due stop concorrenti condividono lo stesso giro', async () => {
    const worker = makeWorker('pec');
    const service = makeService([worker]);
    await Promise.all([service.drain(1000), service.drain(1000)]);
    expect(worker.pause).toHaveBeenCalledTimes(1);
    expect(worker.close).toHaveBeenCalledTimes(1);
  });

  it('l\'errore di un worker non impedisce la chiusura degli altri', async () => {
    const broken = makeWorker('rotto', async () => { throw new Error('redis'); });
    const good = makeWorker('pec');
    broken.close.mockRejectedValue(new Error('redis'));
    const service = makeService([broken, good]);
    expect(await service.drain(1000)).toEqual({ forced: ['rotto'] });
    expect(good.close).toHaveBeenCalledWith(false);
  });
});
