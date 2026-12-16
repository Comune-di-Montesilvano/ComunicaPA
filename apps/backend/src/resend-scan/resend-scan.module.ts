import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { Campaign } from '../entities/campaign.entity.js';
import { Recipient } from '../entities/recipient.entity.js';
import { ResendScanJob } from '../entities/resend-scan-job.entity.js';
import { ResendScanItem } from '../entities/resend-scan-item.entity.js';
import { CampaignsModule } from '../campaigns/campaigns.module.js';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { AnprModule } from '../channels/anpr/anpr.module.js';
import { RegistroImpreseModule } from '../channels/registro-imprese/registro-imprese.module.js';
import { RESEND_SCAN_QUEUE } from './resend-scan-job.types.js';
import { ResendScanService } from './resend-scan.service.js';
import { ResendScanProcessor } from './resend-scan.processor.js';
import { ResendDraftService } from './resend-draft.service.js';
import { ResendScanController } from './resend-scan.controller.js';
import { ResendScanRetentionService } from './resend-scan-retention.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([ResendScanJob, ResendScanItem, Campaign, Recipient]),
    BullModule.registerQueue({ name: RESEND_SCAN_QUEUE }),
    CampaignsModule,
    AuditLogsModule,
    AnprModule,
    RegistroImpreseModule,
  ],
  controllers: [ResendScanController],
  providers: [ResendScanService, ResendScanProcessor, ResendDraftService, ResendScanRetentionService],
})
export class ResendScanModule {}
