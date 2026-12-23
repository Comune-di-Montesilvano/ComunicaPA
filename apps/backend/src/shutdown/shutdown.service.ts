import { WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import { SchedulerRegistry } from '@nestjs/schedule';
import type { Worker } from 'bullmq';
import { errorMessage } from '../common/error-message.js';

export interface DrainResult {
  /** Code e attività ancora in corso alla scadenza, interrotte. */
  forced: string[];
}

/**
 * Stop ordinato: niente job né giri di cron nuovi, attesa di quelli in corso,
 * poi chiusura dei worker. Va eseguito PRIMA di app.close(): lì
 * @nestjs/bullmq chiude i worker senza limite di tempo (onModuleDestroy) e
 * TypeORM chiude il DB senza sapere degli invii partiti da un cron.
 */
@Injectable()
export class ShutdownService {
  private readonly logger = new Logger(ShutdownService.name);
  private readonly activities = new Map<symbol, { name: string; done: Promise<void> }>();
  private draining: Promise<DrainResult> | undefined;

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scheduler: SchedulerRegistry,
  ) {}

  get stopping(): boolean {
    return this.draining !== undefined;
  }

  /**
   * Esegue un lavoro che lo stop deve aspettare (es. un giro di cron che invia
   * a un provider). A stop iniziato non lo esegue e restituisce undefined; un
   * lavoro lungo deve controllare `stopping` tra un elemento e l'altro.
   */
  async track<T>(name: string, fn: () => Promise<T>): Promise<T | undefined> {
    if (this.stopping) return undefined;
    const id = Symbol(name);
    const run = fn();
    this.activities.set(id, { name, done: run.then(() => undefined, () => undefined) });
    try {
      return await run;
    } finally {
      this.activities.delete(id);
    }
  }

  drain(timeoutMs: number): Promise<DrainResult> {
    this.draining ??= this.runDrain(timeoutMs);
    return this.draining;
  }

  private async runDrain(timeoutMs: number): Promise<DrainResult> {
    const startedAt = Date.now();
    this.stopCronJobs();
    const workers = this.findWorkers();
    this.logger.log(`Stop: attendo al massimo ${timeoutMs} ms (${workers.length} code, ${this.activities.size} attività in corso)`);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const forced: string[] = [];

    await Promise.all([
      ...[...this.activities.values()].map(async ({ name, done }) => {
        if (!(await Promise.race([done.then(() => true), deadline]))) forced.push(name);
      }),
      ...workers.map(async (worker) => {
        // pause() e non close() per l'attesa: BullMQ ignora una close(true)
        // chiamata dopo una close() ancora in corso, e non si potrebbe più forzare.
        const idle = await Promise.race([this.pause(worker), deadline]);
        if (!idle) forced.push(worker.name);
        // Forzato: il job resta `active`, il lock scade e BullMQ lo riconsegna.
        await worker.close(!idle).catch((err: unknown) =>
          this.logger.warn(`Chiusura della coda ${worker.name} fallita: ${errorMessage(err)}`));
      }),
    ]);
    clearTimeout(timer);

    const elapsed = Date.now() - startedAt;
    if (forced.length > 0) this.logger.warn(`Stop dopo ${elapsed} ms con lavori interrotti: ${forced.join(', ')}`);
    else this.logger.log(`Stop: nessun lavoro in corso dopo ${elapsed} ms`);
    return { forced };
  }

  private async pause(worker: Worker): Promise<boolean> {
    try {
      await worker.pause();
      return true;
    } catch (err) {
      this.logger.warn(`Pausa della coda ${worker.name} fallita: ${errorMessage(err)}`);
      return false;
    }
  }

  private stopCronJobs(): void {
    for (const [name, job] of this.scheduler.getCronJobs()) {
      try {
        void job.stop();
      } catch (err) {
        this.logger.warn(`Stop del cron ${name} fallito: ${errorMessage(err)}`);
      }
    }
  }

  /** Tutti i worker BullMQ dell'app: un processor nuovo è coperto da solo. */
  private findWorkers(): Worker[] {
    const workers = new Set<Worker>();
    for (const { instance } of this.discovery.getProviders() as Array<{ instance: unknown }>) {
      if (instance instanceof WorkerHost) workers.add(instance.worker);
    }
    return [...workers];
  }
}
