import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { In, Not, Raw, Repository } from 'typeorm';
import * as fs from 'fs';
import { join } from 'path';
import { Campaign } from '../entities/campaign.entity.js';
import { Recipient } from '../entities/recipient.entity.js';
import { ResendScanJob } from '../entities/resend-scan-job.entity.js';
import { ResendScanItem } from '../entities/resend-scan-item.entity.js';
import { CampaignsService, type CampaignRequester } from '../campaigns/campaigns.service.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { getUploadsDir } from '../attachments/attachment-paths.js';
import type { PhysicalAddressConfig } from '../channels/payment-config.util.js';
import { ResendScanService } from './resend-scan.service.js';
import { resendTrackedSql } from '../campaigns/recipient-resent.util.js';
import { resendAttachmentFiles } from './resend-attachments.util.js';
import { buildResendDraftChannelConfig, buildResendDraftCsv, type ResendDraftInputRow } from './resend-draft-csv.util.js';
import { RESEND_DRAFT_JOB, RESEND_SCAN_QUEUE, resendDraftJobId, type ResendDraftJobData } from './resend-scan-job.types.js';

const STUCK_AFTER_MS = 30 * 60 * 1000;
const CHUNK = 500;

/**
 * Bozza di campagna dal job di verifica reinvio: stesso schema di "Crea
 * bozza campagna" dell'arricchimento (draft_recipients.csv + allegati
 * copiati + wizCsvFilename), il wizard la riprende allo Step 1.
 */
@Injectable()
export class ResendDraftService {
  private readonly logger = new Logger(ResendDraftService.name);

  constructor(
    @InjectRepository(ResendScanJob) private readonly jobRepo: Repository<ResendScanJob>,
    @InjectRepository(ResendScanItem) private readonly itemRepo: Repository<ResendScanItem>,
    @InjectRepository(Recipient) private readonly recipientRepo: Repository<Recipient>,
    @InjectRepository(Campaign) private readonly campaignRepo: Repository<Campaign>,
    private readonly campaignsService: CampaignsService,
    @InjectQueue(RESEND_SCAN_QUEUE) private readonly queue: Queue<ResendDraftJobData>,
    private readonly auditLogs: AuditLogsService,
    private readonly scanService: ResendScanService,
  ) {}

  async requestDraft(jobId: string, requester: CampaignRequester): Promise<{ conversionStatus: 'processing' }> {
    const { job } = await this.scanService.loadAuthorizedJob(jobId, requester);
    if (job.status !== 'done') throw new BadRequestException('Verifica non ancora conclusa.');
    if (job.conversionStatus === 'processing') throw new ConflictException('Creazione bozza già in corso.');
    const included = await this.itemRepo.count({ where: { jobId: job.id, decision: In(['new', 'old']) } });
    if (included === 0) throw new BadRequestException('Nessun destinatario incluso.');
    if (included - (await this.trackedIncluded(job.id)).size <= 0) {
      throw new BadRequestException('I destinatari inclusi sono già tutti in un\'altra campagna di reinvio.');
    }
    const res = await this.jobRepo.update(
      { id: job.id, conversionStatus: Not('processing') },
      { conversionStatus: 'processing', conversionStartedAt: new Date(), conversionMessage: null },
    );
    if (!res.affected) throw new ConflictException('Creazione bozza già in corso.');
    await this.queue.add(RESEND_DRAFT_JOB, { scanJobId: job.id, requestedBy: requester.username }, {
      jobId: resendDraftJobId(job.id, (job.createdCampaignIds?.length ?? 0) + 1),
      // In testa alla coda: altrimenti attende tutte le righe in verifica di
      // altre campagne (concurrency 1, 2/s: 5.000 righe ≈ 40 minuti).
      lifo: true,
      removeOnComplete: true,
      removeOnFail: true,
    });
    return { conversionStatus: 'processing' };
  }

  /** recipient_id delle righe incluse già in un altro reinvio (recipient-resent.util.ts): fuori dalla bozza. */
  private async trackedIncluded(jobId: string): Promise<Set<string>> {
    const rows: Array<{ rid: string }> = await this.itemRepo
      .createQueryBuilder('i')
      .select('i.recipient_id', 'rid')
      .where("i.job_id = :jobId AND i.decision IN ('new', 'old')", { jobId })
      .andWhere(resendTrackedSql('i.recipient_id'))
      .getRawMany();
    return new Set(rows.map((r) => r.rid));
  }

  /** Valvola di sfogo: conversione rimasta "processing" (es. backend riavviato a metà). */
  async resetStuckConversion(jobId: string, requester: CampaignRequester): Promise<void> {
    const { job } = await this.scanService.loadAuthorizedJob(jobId, requester);
    const started = job.conversionStartedAt ? new Date(job.conversionStartedAt).getTime() : 0;
    if (job.conversionStatus !== 'processing' || Date.now() - started < STUCK_AFTER_MS) {
      throw new BadRequestException('La creazione della bozza non risulta bloccata.');
    }
    await this.jobRepo.update({ id: job.id }, { conversionStatus: 'idle', conversionMessage: null });
  }

  async processDraft(data: ResendDraftJobData): Promise<void> {
    const job = await this.jobRepo.findOneBy({ id: data.scanJobId });
    // Replay di un job già concluso (o annullato con "Sblocca"): niente da fare.
    if (!job || job.conversionStatus !== 'processing') return;
    // Stessa chiave del jobId BullMQ: identifica la richiesta anche dopo un crash.
    const draftKey = resendDraftJobId(job.id, (job.createdCampaignIds?.length ?? 0) + 1);
    try {
      const source = await this.campaignRepo.findOneBy({ id: job.sourceCampaignId });
      if (!source) throw new Error('Campagna d\'origine non più disponibile');

      // Già in un'altra bozza o campagna di reinvio (anche una bozza
      // precedente di questa verifica): mai due volte nello stesso reinvio.
      const tracked = await this.trackedIncluded(job.id);
      const items = (await this.itemRepo.find({ where: { jobId: job.id, decision: In(['new', 'old']) } }))
        .filter((it) => !tracked.has(it.recipientId));
      if (items.length === 0) throw new Error('I destinatari inclusi sono già tutti in un\'altra campagna di reinvio');
      const recipients = new Map<string, Recipient>();
      for (let i = 0; i < items.length; i += CHUNK) {
        const ids = items.slice(i, i + CHUNK).map((it) => it.recipientId);
        for (const r of await this.recipientRepo.find({
          where: { id: In(ids) },
          select: { id: true, codiceFiscale: true, fullName: true, email: true, pec: true, extraData: true },
        })) recipients.set(r.id, r);
      }

      const rows: ResendDraftInputRow[] = [];
      const files = new Set<string>();
      let excluded = 0;
      for (const it of items) {
        const r = recipients.get(it.recipientId);
        const attached = r ? resendAttachmentFiles(r, source) : null;
        if (!r || attached === null) {
          excluded++;
          continue;
        }
        attached.forEach((f) => files.add(f));
        rows.push({
          sourceRecipientId: it.recipientId,
          codiceFiscale: r.codiceFiscale,
          fullName: r.fullName,
          email: r.email,
          pec: r.pec,
          newPec: it.newPec,
          pecFromCheck: it.subjectKind === 'PG' && (it.outcome === 'changed' || it.outcome === 'same' || it.outcome === 'ceased'),
          extraData: r.extraData ?? {},
          decision: it.decision === 'new' ? 'new' : 'old',
          newAddress: it.newAddress,
        });
      }
      if (rows.length === 0) throw new Error('Nessun destinatario incluso ha ancora i documenti disponibili');

      const { csv } = buildResendDraftCsv(rows, source.channelConfig?.['physicalAddressConfig'] as PhysicalAddressConfig | undefined);
      // Crash tra la creazione della campagna e la registrazione nel job: il
      // replay ritrova la bozza dalla chiave invece di crearne una seconda.
      const existing = await this.campaignRepo.findOne({
        where: { channelConfig: Raw((alias) => `${alias} ->> 'resendDraftKey' = :draftKey`, { draftKey }) },
        select: { id: true },
      });
      const campaign = existing ?? await this.campaignsService.create(
        {
          name: job.newCampaignName,
          channelType: 'SEND',
          channelConfig: { ...buildResendDraftChannelConfig(source.channelConfig ?? {}, source.id, rows), resendDraftKey: draftKey },
        } as Parameters<CampaignsService['create']>[0],
        data.requestedBy,
      );
      const srcDir = getUploadsDir(source.id);
      const dstDir = getUploadsDir(campaign.id);
      fs.mkdirSync(dstDir, { recursive: true });
      fs.writeFileSync(join(dstDir, 'draft_recipients.csv'), csv, 'utf-8');
      for (const f of files) fs.copyFileSync(join(srcDir, f), join(dstDir, f));

      await this.jobRepo.update({ id: job.id }, {
        conversionStatus: 'done',
        conversionMessage: [
          excluded > 0 ? `${excluded} righe escluse: documento non più disponibile.` : null,
          tracked.size > 0 ? `${tracked.size} righe escluse: già in un'altra campagna di reinvio.` : null,
        ].filter(Boolean).join(' ') || null,
        createdCampaignIds: [...(job.createdCampaignIds ?? []), campaign.id],
      });
      // Dopo la registrazione nel job: un replay prima di questo punto non
      // deve vedere le righe già "occupate" dalla bozza che sta creando.
      const placed = rows.map((r) => r.sourceRecipientId);
      for (let i = 0; i < placed.length; i += CHUNK) {
        await this.itemRepo.update({ jobId: job.id, recipientId: In(placed.slice(i, i + CHUNK)) }, { draftCampaignId: campaign.id });
      }
      await this.auditLogs.log({
        campaignId: source.id,
        campaignName: source.name,
        operator: data.requestedBy,
        action: 'RESEND_DRAFT_CREATE',
        details: { jobId: job.id, newCampaignId: campaign.id, count: rows.length },
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.logger.error(`Bozza reinvio ${job.id} non creata: ${message}`);
      await this.jobRepo.update({ id: job.id }, { conversionStatus: 'failed', conversionMessage: `Bozza non creata: ${message}`.slice(0, 1000) });
    }
  }
}
