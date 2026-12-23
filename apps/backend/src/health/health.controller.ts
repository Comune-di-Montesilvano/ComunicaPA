import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator.js';
import { HealthService } from './health.service.js';

@Controller()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** Pubblico (anche come /api/health dai portali): solo ok/error, mai versione, host o messaggi. */
  @Public()
  @Get('health')
  async getHealth(): Promise<{ status: 'ok' }> {
    const report = await this.health.check();
    if (report.status !== 'ok') throw new ServiceUnavailableException(report);
    return { status: 'ok' };
  }
}
