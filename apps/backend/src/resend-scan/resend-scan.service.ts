import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { In, IsNull, Repository } from 'typeorm';
import * as fs from 'fs';
import { join } from 'path';
import { Campaign } from '../entities/campaign.entity.js';
import { Recipient } from '../entities/recipient.entity.js';
import { ResendScanJob } from '../entities/resend-scan-job.entity.js';
import { ResendScanItem } from '../entities/resend-scan-item.entity.js';
import { CampaignsService, type CampaignRequester, type RecipientListFilters } from '../campaigns/campaigns.service.js';
import { canReadCampaignAttachments, canViewCampaign } from '../campaigns/campaign-access.util.js';
import { AppSettingsService } from '../settings/app-settings.service.js';
import type { SettingKey } from '../settings/settings.registry.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { isPartitaIva } from '../channels/tax-id.util.js';
import type { PhysicalAddressConfig } from '../channels/payment-config.util.js';
import { resolveAttachmentsConfig, resolveCustomAttachmentFilename } from '../attachments/attachment.service.js';
import { getUploadsDir } from '../attachments/attachment-paths.js';
import { addressFromRecipient } from './resend-address.util.js';
import { RESEND_OUTCOMES, type ResendOutcome } from './resend-outcome.util.js';
import {
  RESEND_ANPR_NOT_CONFIGURED,
  RESEND_CHECK_ATTEMPTS,
  RESEND_CHECK_JOB,
  RESEND_SCAN_QUEUE,
  resendCheckJobId,
  type ResendCheckJobData,
} from './resend-scan-job.types.js';

export interface ResendScanJobView {
  id: string;
  sourceCampaignId: string;
  sourceCampaignName: string;
  status: ResendScanJob['status'];
  total: number;
  done: number;
  counts: Record<ResendOutcome, number>;
  newCampaignName: string;
  conversionStatus: ResendScanJob['conversionStatus'];
  conversionMessage: string | null;
  conversionStartedAt: Date | null;
  createdCampaignIds: string[];
  errorMessage: string | null;
  createdAt: Date;
}

const STALE_AFTER_MS = 48 * 60 * 60 * 1000;
const ITEM_CHUNK = 500;

/**
 * Allegati della riga tutti presenti su disco? Stessa risoluzione dell'invio
 * (resolveCustomAttachmentFilename scarta i nomi con componenti di path).
 */
function attachmentsAvailable(r: Recipient, source: Campaign): boolean {
  const withCampaign = { ...r, campaign: source } as Recipient;
  const configured = resolveAttachmentsConfig(source.channelConfig).length;
  const dir = getUploadsDir(source.id);
  if (configured === 0) {
    // Campagne legacy senza configurazione: allegato facoltativo, ma se il
    // tracciato ne nomina uno deve esistere.
    const legacy = resolveCustomAttachmentFilename(withCampaign, 0);
    const raw = Object.values(r.extraData ?? {}).some((v) => typeof v === 'string' && v.toLowerCase().endsWith('.pdf'));
    if (!raw) return true;
    return !!legacy && fs.existsSync(join(dir, legacy));
  }
  for (let i = 0; i < configured; i++) {
    const name = resolveCustomAttachmentFilename(withCampaign, i);
    if (!name || !fs.existsSync(join(dir, name))) return false;
  }
  return true;
}

@Injectable()
export class ResendScanService {
  constructor(
    @InjectRepository(ResendScanJob) private readonly jobRepo: Repository<ResendScanJob>,
    @InjectRepository(ResendScanItem) private readonly itemRepo: Repository<ResendScanItem>,
    @InjectRepository(Campaign) private readonly campaignRepo: Repository<Campaign>,
    @InjectRepository(Recipient) private readonly recipientRepo: Repository<Recipient>,
    private readonly campaignsService: CampaignsService,
    private readonly settings: AppSettingsService,
    @InjectQueue(RESEND_SCAN_QUEUE) private readonly queue: Queue<ResendCheckJobData>,
    private readonly auditLogs: AuditLogsService,
  ) {}

  /** Campagna d'origine visibile E con allegati leggibili (la bozza ne riceve copia), altrimenti 404. */
  async loadAuthorizedSource(campaignId: string, requester: CampaignRequester): Promise<Campaign> {
    const source = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!source || !canViewCampaign(source, requester) || !canReadCampaignAttachments(source, requester)) {
      throw new NotFoundException('Campagna non trovata');
    }
    return source;
  }

  async startScan(
    campaignId: string,
    filters: RecipientListFilters,
    expectedTotal: number | undefined,
    requester: CampaignRequester,
  ): Promise<{ jobId: string; total: number; expectedTotal: number | null }> {
    const source = await this.loadAuthorizedSource(campaignId, requester);
    const ids = await this.campaignsService.findRecipientIdsByFilter(campaignId, filters);
    if (ids.length === 0) throw new BadRequestException('Nessun destinatario corrisponde ai filtri.');
    const max = Number(await this.settings.get<number>('resendScan.maxRecipients' as SettingKey)) || 5000;
    if (ids.length > max) {
      throw new BadRequestException(`Troppi destinatari (${ids.length}): massimo ${max} per verifica. Restringi i filtri.`);
    }

    const recipients: Recipient[] = [];
    for (let i = 0; i < ids.length; i += ITEM_CHUNK) {
      recipients.push(...(await this.recipientRepo.find({
        where: { id: In(ids.slice(i, i + ITEM_CHUNK)) },
        select: { id: true, campaignId: true, codiceFiscale: true, extraData: true },
      })));
    }

    if (recipients.some((r) => !isPartitaIva(r.codiceFiscale))) {
      const purposeId = await this.settings.get<string>('anpr.c002.purposeId' as SettingKey);
      if (!purposeId) throw new BadRequestException(RESEND_ANPR_NOT_CONFIGURED);
    }

    const addressCfg = source.channelConfig?.['physicalAddressConfig'] as PhysicalAddressConfig | undefined;
    const now = new Date();
    const drafts = recipients.map((r) => {
      const missing = !attachmentsAvailable(r, source);
      return {
        recipientId: r.id,
        subjectKind: (isPartitaIva(r.codiceFiscale) ? 'PG' : 'PF') as 'PF' | 'PG',
        oldAddress: addressFromRecipient(r.extraData ?? {}, addressCfg),
        newAddress: null,
        newPec: null,
        outcome: missing ? ('missing_document' as const) : null,
        outcomeDetail: missing ? 'Allegato non più disponibile su disco' : null,
        decision: missing ? ('exclude' as const) : null,
        checkedAt: missing ? now : null,
      };
    });
    const missingCount = drafts.filter((d) => d.outcome).length;

    const job = await this.jobRepo.save(this.jobRepo.create({
      sourceCampaignId: source.id,
      createdBy: requester.username,
      status: missingCount === drafts.length ? 'done' : 'processing',
      filters,
      total: drafts.length,
      done: missingCount,
      newCampaignName: `${source.name} (Reinvio)`.slice(0, 255),
      conversionStatus: 'idle',
      createdCampaignIds: [],
    }));

    const toQueue: Array<{ itemId: string; recipientId: string }> = [];
    for (let i = 0; i < drafts.length; i += ITEM_CHUNK) {
      const chunk = drafts.slice(i, i + ITEM_CHUNK).map((d) => this.itemRepo.create({ ...d, jobId: job.id }));
      const saved = await this.itemRepo.save(chunk);
      for (const it of saved) if (!it.outcome) toQueue.push({ itemId: it.id, recipientId: it.recipientId });
    }
    if (toQueue.length > 0) {
      await this.queue.addBulk(toQueue.map((q) => ({
        name: RESEND_CHECK_JOB,
        data: { scanJobId: job.id, itemId: q.itemId },
        opts: {
          jobId: resendCheckJobId(job.id, q.recipientId),
          attempts: RESEND_CHECK_ATTEMPTS,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: true,
          removeOnFail: true,
        },
      })));
    }

    await this.auditLogs.log({
      campaignId: source.id,
      campaignName: source.name,
      operator: requester.username,
      action: 'RESEND_SCAN_START',
      details: { jobId: job.id, total: drafts.length },
    });

    return { jobId: job.id, total: drafts.length, expectedTotal: expectedTotal !== undefined && expectedTotal !== drafts.length ? expectedTotal : null };
  }

  /** Job + campagna d'origine, solo se il requester può vederla e leggerne gli allegati; altrimenti 404. */
  async loadAuthorizedJob(jobId: string, requester: CampaignRequester): Promise<{ job: ResendScanJob; source: Campaign }> {
    const job = await this.jobRepo.findOneBy({ id: jobId });
    if (!job) throw new NotFoundException('Verifica non trovata');
    try {
      const source = await this.loadAuthorizedSource(job.sourceCampaignId, requester);
      return { job, source };
    } catch {
      throw new NotFoundException('Verifica non trovata');
    }
  }

  async getJob(jobId: string, requester: CampaignRequester): Promise<ResendScanJobView> {
    const { job, source } = await this.loadAuthorizedJob(jobId, requester);
    return this.toView(await this.markStale(job), source);
  }

  async listJobsForCampaign(campaignId: string, requester: CampaignRequester): Promise<ResendScanJobView[]> {
    const source = await this.loadAuthorizedSource(campaignId, requester);
    const jobs = await this.jobRepo.find({ where: { sourceCampaignId: campaignId }, order: { createdAt: 'DESC' }, take: 20 });
    const out: ResendScanJobView[] = [];
    for (const j of jobs) out.push(await this.toView(await this.markStale(j), source));
    return out;
  }

  async cancel(jobId: string, requester: CampaignRequester): Promise<void> {
    const { job } = await this.loadAuthorizedJob(jobId, requester);
    if (job.status !== 'processing') return;
    await this.jobRepo.update({ id: job.id, status: 'processing' }, { status: 'cancelled' });
    const pending = await this.itemRepo.find({ where: { jobId: job.id, checkedAt: IsNull() }, select: { recipientId: true } });
    for (const it of pending) {
      const bj = await this.queue.getJob(resendCheckJobId(job.id, it.recipientId));
      if (!bj) continue;
      const state = await bj.getState();
      if (state === 'waiting' || state === 'delayed' || state === 'prioritized') {
        try {
          await bj.remove();
        } catch {
          // diventato attivo nel frattempo: termina e trova il job annullato
        }
      }
    }
  }

  private async markStale(job: ResendScanJob): Promise<ResendScanJob> {
    if (job.status === 'processing' && Date.now() - new Date(job.updatedAt).getTime() > STALE_AFTER_MS) {
      const errorMessage = 'Verifica interrotta: nessun progresso da 48 ore.';
      await this.jobRepo.update({ id: job.id, status: 'processing' }, { status: 'failed', errorMessage });
      return { ...job, status: 'failed', errorMessage };
    }
    return job;
  }

  private async toView(job: ResendScanJob, source: Campaign): Promise<ResendScanJobView> {
    const rows: Array<{ outcome: ResendOutcome; n: string }> = await this.itemRepo
      .createQueryBuilder('i')
      .select('i.outcome', 'outcome')
      .addSelect('COUNT(*)', 'n')
      .where('i.jobId = :id AND i.outcome IS NOT NULL', { id: job.id })
      .groupBy('i.outcome')
      .getRawMany();
    const counts = Object.fromEntries(RESEND_OUTCOMES.map((o) => [o, 0])) as Record<ResendOutcome, number>;
    for (const r of rows) counts[r.outcome] = Number(r.n);
    return {
      id: job.id,
      sourceCampaignId: job.sourceCampaignId,
      sourceCampaignName: source.name,
      status: job.status,
      total: job.total,
      done: job.done,
      counts,
      newCampaignName: job.newCampaignName,
      conversionStatus: job.conversionStatus,
      conversionMessage: job.conversionMessage,
      conversionStartedAt: job.conversionStartedAt,
      createdCampaignIds: job.createdCampaignIds ?? [],
      errorMessage: job.errorMessage,
      createdAt: job.createdAt,
    };
  }
}
