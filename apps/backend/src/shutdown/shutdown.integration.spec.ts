import { randomBytes } from 'crypto';
import { WorkerHost } from '@nestjs/bullmq';
import type { DiscoveryService } from '@nestjs/core';
import type { SchedulerRegistry } from '@nestjs/schedule';
import { Queue, Worker, type Job } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ShutdownService } from './shutdown.service.js';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const until = async (cond: () => boolean | Promise<boolean>, ms = 8000) => {
  const end = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error('condizione non raggiunta');
    await sleep(25);
  }
};

describe.skipIf(!process.env.REDIS_URL)('stop dei worker su Redis reale', () => {
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost');
  const connection = { host: url.hostname, port: Number(url.port) || 6379 };
  let queue: Queue;
  const workers: Worker[] = [];

  const startWorker = (fn: (job: Job) => Promise<void>) => {
    const worker = new Worker(queue.name, fn, { connection, concurrency: 1, lockDuration: 1000, stalledInterval: 500 });
    worker.on('error', () => undefined);
    workers.push(worker);
    return worker;
  };
  const serviceFor = (worker: Worker) => {
    class Host extends WorkerHost {
      override get worker(): never { return worker as never; }
      async process(): Promise<void> {}
    }
    return new ShutdownService(
      { getProviders: () => [{ instance: new Host() }] } as unknown as DiscoveryService,
      { getCronJobs: () => new Map() } as unknown as SchedulerRegistry,
    );
  };

  beforeEach(() => {
    queue = new Queue(`shutdown-test-${randomBytes(6).toString('hex')}`, { connection });
  });
  afterEach(async () => {
    await Promise.all(workers.splice(0).map((w) => w.close(true)));
    await queue.obliterate({ force: true });
    await queue.close();
  });

  it('il job in corso viene completato, quello in attesa resta in coda', async () => {
    let started = 0;
    const worker = startWorker(async () => { started++; await sleep(600); });
    const [first, second] = await queue.addBulk([{ name: 'a', data: {} }, { name: 'b', data: {} }]);
    await until(() => started === 1);
    expect(await serviceFor(worker).drain(5000)).toEqual({ forced: [] });
    expect(await first!.getState()).toBe('completed');
    expect(await second!.getState()).toBe('waiting');
    expect(started).toBe(1);
  });

  it('job oltre il limite: lo stop finisce comunque e un nuovo worker lo riprende', async () => {
    let started = false;
    let release!: () => void;
    const worker = startWorker(() => { started = true; return new Promise<void>((r) => { release = r; }); });
    const job = await queue.add('lungo', {});
    await until(() => started);
    const before = Date.now();
    expect(await serviceFor(worker).drain(300)).toEqual({ forced: [queue.name] });
    expect(Date.now() - before).toBeLessThan(2000);
    let resumed = false;
    startWorker(async () => { resumed = true; });
    await until(() => resumed);
    await until(async () => (await job.getState()) === 'completed');
    release();
  });
});
