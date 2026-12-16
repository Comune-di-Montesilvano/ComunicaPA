import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { Repository } from 'typeorm';
import { ResendScanJob } from '../entities/resend-scan-job.entity.js';
import { AppSettingsService } from '../settings/app-settings.service.js';
import type { SettingKey } from '../settings/settings.registry.js';

/** Elimina le verifiche reinvio oltre `resendScan.retentionDays` (righe in cascade). Le bozze create restano. */
@Injectable()
export class ResendScanRetentionService {
  private readonly logger = new Logger(ResendScanRetentionService.name);

  constructor(
    @InjectRepository(ResendScanJob) private readonly jobRepo: Repository<ResendScanJob>,
    private readonly settings: AppSettingsService,
  ) {}

  @Cron('40 3 * * *')
  async handleCron(): Promise<void> {
    await this.cleanup();
  }

  async cleanup(): Promise<number> {
    const days = Number(await this.settings.get('resendScan.retentionDays' as SettingKey));
    if (!Number.isFinite(days) || days <= 0) return 0;
    const cutoff = new Date(Date.now() - days * 24 * 3600 * 1000);
    const res = await this.jobRepo
      .createQueryBuilder()
      .delete()
      .from(ResendScanJob)
      .where('created_at < :cutoff', { cutoff })
      // mai cancellare una verifica in corso
      .andWhere("status != 'processing'")
      // né a metà della creazione di una bozza
      .andWhere("conversion_status != 'processing'")
      .execute();
    const removed = res.affected ?? 0;
    if (removed > 0) this.logger.log(`Retention verifiche reinvio: ${removed} eliminate`);
    return removed;
  }
}
