import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { HealthController } from './health.controller.js';
import type { HealthReport, HealthService } from './health.service.js';

const controllerWith = (report: HealthReport) =>
  new HealthController({ check: vi.fn().mockResolvedValue(report) } as unknown as HealthService);

describe('HealthController', () => {
  it('tutto ok → solo lo stato', async () => {
    const controller = controllerWith({ status: 'ok', checks: { db: 'ok', redis: 'ok' } });
    expect(await controller.getHealth()).toEqual({ status: 'ok' });
  });

  it('un controllo fallito → 503 con il dettaglio dei controlli e nient\'altro', async () => {
    const controller = controllerWith({ status: 'error', checks: { db: 'error', redis: 'ok' } });
    const err = await controller.getHealth().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceUnavailableException);
    expect((err as ServiceUnavailableException).getStatus()).toBe(503);
    expect((err as ServiceUnavailableException).getResponse()).toEqual({
      status: 'error',
      checks: { db: 'error', redis: 'ok' },
    });
  });
});
