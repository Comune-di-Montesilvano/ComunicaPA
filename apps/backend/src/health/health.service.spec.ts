import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import type { Redis } from 'ioredis';
import type { ShutdownService } from '../shutdown/shutdown.service.js';
import { HealthService } from './health.service.js';

describe('HealthService', () => {
  const dataSource = { query: vi.fn() };
  const redis = { ping: vi.fn(), on: vi.fn(), disconnect: vi.fn() };
  const shutdown = { stopping: false };
  let service: HealthService;

  beforeEach(() => {
    vi.clearAllMocks();
    shutdown.stopping = false;
    dataSource.query.mockResolvedValue([{ '?column?': 1 }]);
    redis.ping.mockResolvedValue('PONG');
    service = new HealthService(dataSource as unknown as DataSource, redis as unknown as Redis, shutdown as ShutdownService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('DB e Redis rispondono → ok', async () => {
    expect(await service.check()).toEqual({ status: 'ok', checks: { db: 'ok', redis: 'ok' } });
  });

  it('DB in errore → error solo su db', async () => {
    dataSource.query.mockRejectedValue(new Error('password authentication failed'));
    expect(await service.check()).toEqual({ status: 'error', checks: { db: 'error', redis: 'ok' } });
  });

  it('Redis in errore → error solo su redis', async () => {
    redis.ping.mockRejectedValue(new Error('ECONNREFUSED'));
    expect(await service.check()).toEqual({ status: 'error', checks: { db: 'ok', redis: 'error' } });
  });

  it('DB appeso → error dopo 2 s', async () => {
    vi.useFakeTimers();
    dataSource.query.mockReturnValue(new Promise(() => undefined));
    const pending = service.check();
    await vi.advanceTimersByTimeAsync(2000);
    expect((await pending).checks).toEqual({ db: 'error', redis: 'ok' });
  });

  it('stop in corso → error senza interrogare DB e Redis', async () => {
    shutdown.stopping = true;
    expect(await service.check()).toEqual({ status: 'error', checks: { db: 'error', redis: 'error' } });
    expect(dataSource.query).not.toHaveBeenCalled();
    expect(redis.ping).not.toHaveBeenCalled();
  });

  it('nessun timer lasciato attivo dopo una risposta', async () => {
    vi.useFakeTimers();
    await service.check();
    expect(vi.getTimerCount()).toBe(0);
  });
});
