import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import type { Job } from 'bullmq';
import { IsNull, Repository } from 'typeorm';
import { ResendScanItem } from '../entities/resend-scan-item.entity.js';
import { ResendScanJob } from '../entities/resend-scan-job.entity.js';
import { Recipient } from '../entities/recipient.entity.js';
import { AnprService } from '../channels/anpr/anpr.service.js';
import { RegistroImpreseService } from '../channels/registro-imprese/registro-imprese.service.js';
import { addressFromAnpr, addressFromRegistro, type ResendAddress } from './resend-address.util.js';
import { classifyOutcome, defaultDecision, isDeceasedFromInfo, type ResendOutcome } from './resend-outcome.util.js';
import { ResendDraftService } from './resend-draft.service.js';
import {
  RESEND_CHECK_JOB,
  RESEND_DRAFT_JOB,
  RESEND_SCAN_QUEUE,
  type ResendCheckJobData,
  type ResendDraftJobData,
} from './resend-scan-job.types.js';

interface CheckResult {
  outcome: ResendOutcome;
  newAddress: ResendAddress | null;
  newPec: string | null;
  outcomeDetail: string | null;
}

/** Errore di configurazione (purposeId/credenziali PDND assenti): non si riprova. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isConfigError = (e: unknown): boolean => e instanceof Error && /^Configurazione /.test(e.message);

/**
 * Una riga alla volta, al massimo 2 chiamate esterne al secondo: limiti di
 * frequenza C002 non documentati, e Registro Imprese è condiviso con la
 * verifica domicili (limiter proprio di 5/s).
 */
@Processor(RESEND_SCAN_QUEUE, { concurrency: 1, limiter: { max: 2, duration: 1000 } })
export class ResendScanProcessor extends WorkerHost {
  private readonly logger = new Logger(ResendScanProcessor.name);

  constructor(
    @InjectRepository(ResendScanItem) private readonly itemRepo: Repository<ResendScanItem>,
    @InjectRepository(ResendScanJob) private readonly jobRepo: Repository<ResendScanJob>,
    @InjectRepository(Recipient) private readonly recipientRepo: Repository<Recipient>,
    private readonly anpr: AnprService,
    private readonly registro: RegistroImpreseService,
    private readonly draft: ResendDraftService,
  ) {
    super();
  }

  async process(job: Job<ResendCheckJobData | ResendDraftJobData>): Promise<void> {
    if (job.name === RESEND_DRAFT_JOB) return this.draft.processDraft(job.data as ResendDraftJobData);
    if (job.name === RESEND_CHECK_JOB) return this.check(job as Job<ResendCheckJobData>);
  }

  private async check(job: Job<ResendCheckJobData>): Promise<void> {
    const { scanJobId, itemId } = job.data;
    const item = await this.itemRepo.findOneBy({ id: itemId });
    if (!item) return;
    // Job ripetuto dopo un riavvio: la riga è già verificata, ma il contatore
    // potrebbe non esserlo (crash tra i due UPDATE). Ricontare chiude il job.
    if (item.checkedAt) return this.refreshProgress(scanJobId);
    const scan = await this.jobRepo.findOneBy({ id: scanJobId });
    if (!scan || scan.status !== 'processing') return;
    const recipient = await this.recipientRepo.findOne({ where: { id: item.recipientId }, select: { id: true, codiceFiscale: true } });

    let result: CheckResult;
    if (!recipient) {
      result = { outcome: 'error', newAddress: null, newPec: null, outcomeDetail: 'Destinatario non più presente nella campagna' };
    } else {
      try {
        result = item.subjectKind === 'PG'
          ? await this.checkCompany(recipient.codiceFiscale, item.oldAddress)
          : await this.checkPerson(recipient.codiceFiscale, scan, item.oldAddress);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (isConfigError(e)) {
          result = { outcome: 'not_checked', newAddress: null, newPec: null, outcomeDetail: message };
        } else if (job.attemptsMade + 1 < (job.opts.attempts ?? 1)) {
          throw e;
        } else {
          this.logger.warn(`Verifica reinvio ${scanJobId}: riga ${itemId} in errore dopo i tentativi — ${message}`);
          result = { outcome: 'error', newAddress: null, newPec: null, outcomeDetail: message.slice(0, 1000) };
        }
      }
    }

    // Condizionale su checked_at: un job ripetuto (riavvio) non conta due volte.
    const res = await this.itemRepo
      .createQueryBuilder()
      .update(ResendScanItem)
      .set({ ...result, decision: defaultDecision(result.outcome), checkedAt: new Date() })
      .where('id = :id', { id: item.id })
      .andWhere({ checkedAt: IsNull() })
      .execute();
    if (!res.affected) return;
    await this.refreshProgress(scanJobId);
  }

  /** `done` = righe verificate, ricontate a ogni passo: idempotente e autoriparante. */
  private async refreshProgress(scanJobId: string): Promise<void> {
    const raw = await this.jobRepo.query(
      `UPDATE resend_scan_jobs
          SET done = (SELECT count(*) FROM resend_scan_items WHERE job_id = $1 AND checked_at IS NOT NULL),
              updated_at = now()
        WHERE id = $1
        RETURNING done, total`,
      [scanJobId],
    );
    const rows = (Array.isArray(raw[0]) ? raw[0] : raw) as Array<{ done: number; total: number }>;
    const row = rows[0];
    if (row && Number(row.done) >= Number(row.total)) {
      await this.jobRepo.update({ id: scanJobId, status: 'processing' }, { status: 'done' });
    }
  }

  private async checkPerson(cf: string, scan: ResendScanJob, oldAddress: ResendAddress | null): Promise<CheckResult> {
    // Motivo breve: limite del campo C002 non documentato (ANPR ha già rifiutato campi oltre 30 caratteri).
    const res = await this.anpr.getResidenza(cf, scan.createdBy, `reinvio-${scan.sourceCampaignId.slice(0, 8)}`);
    const newAddress = res.found ? addressFromAnpr(res.data?.residenza) : null;
    const domicilio = res.data?.infoSoggettoEnte?.find((i) => (i.chiave ?? '').toLowerCase().includes('domicilio digitale'));
    const outcome = classifyOutcome({ found: res.found, deceased: isDeceasedFromInfo(res.data?.infoSoggettoEnte), oldAddress, newAddress });
    // Formato del valore non documentato nello yaml C002: si usa solo se è un indirizzo email.
    const pec = domicilio?.valore?.trim() ?? '';
    return { outcome, newAddress, newPec: EMAIL_RE.test(pec) ? pec : null, outcomeDetail: null };
  }

  private async checkCompany(piva: string, oldAddress: ResendAddress | null): Promise<CheckResult> {
    const res = await this.registro.dettaglioImpresa(piva);
    const sede = res.data?.sede;
    const newAddress = res.found ? addressFromRegistro(sede?.indirizzo) : null;
    const ceased = !!sede?.statoImpresa;
    const outcome = classifyOutcome({ found: res.found, ceased, oldAddress, newAddress });
    return {
      outcome,
      newAddress,
      newPec: res.pec?.trim() || null,
      outcomeDetail: ceased ? [sede?.statoImpresa, sede?.dtCancellazione].filter(Boolean).join(' ') : null,
    };
  }
}
