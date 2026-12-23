import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { Redis } from 'ioredis';
import { errorMessage } from '../common/error-message.js';
import { ShutdownService } from '../shutdown/shutdown.service.js';

export const HEALTH_REDIS = 'HEALTH_REDIS';
export const HEALTH_CHECK_TIMEOUT_MS = 2000;

export type CheckResult = 'ok' | 'error';

export interface HealthReport {
  status: CheckResult;
  checks: { db: CheckResult; redis: CheckResult };
}

/** Stato di DB e Redis per l'healthcheck del container (`GET /health`). */
@Injectable()
export class HealthService implements OnModuleDestroy {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(HEALTH_REDIS) private readonly redis: Redis,
    private readonly shutdown: ShutdownService,
  ) {
    // Senza listener ioredis scrive "Unhandled error event" a ogni riconnessione.
    this.redis.on('error', (err: Error) => this.logger.debug(`Redis: ${err.message}`));
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  async check(): Promise<HealthReport> {
    if (this.shutdown.stopping) return { status: 'error', checks: { db: 'error', redis: 'error' } };
    const [db, redis] = await Promise.all([
      this.probe('db', () => this.dataSource.query('SELECT 1')),
      this.probe('redis', () => this.redis.ping()),
    ]);
    return { status: db === 'ok' && redis === 'ok' ? 'ok' : 'error', checks: { db, redis } };
  }

  private async probe(name: string, fn: () => Promise<unknown>): Promise<CheckResult> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        fn(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`nessuna risposta in ${HEALTH_CHECK_TIMEOUT_MS} ms`)), HEALTH_CHECK_TIMEOUT_MS);
        }),
      ]);
      return 'ok';
    } catch (err) {
      // Il motivo resta nei log: la risposta è pubblica.
      this.logger.warn(`Healthcheck ${name} fallito: ${errorMessage(err)}`);
      return 'error';
    } finally {
      clearTimeout(timer);
    }
  }
}
