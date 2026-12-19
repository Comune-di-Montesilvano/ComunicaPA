import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, IsNull, Repository, type SelectQueryBuilder } from 'typeorm';
import { createReadStream } from 'fs';
import { unlink } from 'fs/promises';
import { parse } from 'csv-parse';
import * as fs from 'fs';
import { join } from 'path';
import { extractZipWithYauzl } from './zip-extract.util.js';
import { classifyChannelOutcome, type ChannelOutcome } from './channel-outcome.util.js';
import { randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';
import type { AppConfiguration } from '../config/configuration.js';
import { AppSettingsService } from '../settings/app-settings.service.js';
import { processTemplate, processSubjectTemplate, wrapInHtmlLayout, hasValidAttachmentPlaceholders, attachmentSlotCount, findOrphanAttachmentPlaceholder, orphanAttachmentPlaceholderMessage, resolveCitizenPortalUrl, buildParallelChannelNotice, formatAppIoMarkdown } from '../channels/template.helper.js';
import { getEffectiveRetentionDays } from './retention.util.js';
import { sendSubjectTooLong } from '../channels/send/send-limits.js';
import { DUPLICATE_ATTACHMENT_WINDOW_DAYS, duplicateSendsMessage, findDuplicateSends, hashFile, uniqueHashes, type PreviousSend } from './attachment-hashes.util.js';
import { getUploadsDir, getUnsignedBackupDir } from '../attachments/attachment-paths.js';
import { resolveAttachmentsConfig, resolveAttachmentLabel, resolveCustomAttachmentFilename } from '../attachments/attachment.service.js';
import { resolveSubjectTemplate } from '../channels/subject-mapping.util.js';
import { resolveExternalId } from '../channels/external-id-mapping.util.js';
import { externalIdColumnOf, identifierSearchSql } from './recipient-identifier-search.util.js';
import { containsPattern, foldedLikeSql } from '../common/text-search.js';
import { Campaign, CampaignStatus } from '../entities/campaign.entity.js';
import { Recipient, RecipientStatus } from '../entities/recipient.entity.js';
import { NotificationAttempt, AttemptStatus } from '../entities/notification-attempt.entity.js';
import { DownloadEvent } from '../entities/download-event.entity.js';
import { NOTIFICATION_JOB_SEND, type EngineName } from '../queue/notification-job.types.js';
import { NotificationQueuesService } from '../queue/notification-queues.service.js';
import { resolveSecondaryAppIoConfig } from '../channels/secondary-channels.util.js';
import { reportPhysicalAddress, resolvePaymentData, resolvePhysicalAddress } from '../channels/payment-config.util.js';
import { maggioliFromPec, maggioliFromPostal, maggioliFromSend, protocolOf, sendDeliveryKind, sendRegisteredLetterOf, type MaggioliExport, type MaggioliPecRow } from './maggioli-export.util.js';
import { matchOcrImport, type OcrImportResult } from './maggioli-ocr-import.util.js';
import { cleanFullName } from '../common/full-name.util.js';
import { sendStatusSince, sendStatusSinceSql } from '../channels/send/send-status-history.util.js';
import type { CreateCampaignDto } from './dto/create-campaign.dto.js';
import type { UpdateCampaignDto } from './dto/update-campaign.dto.js';
import type { UpdateCampaignContentDto } from './dto/update-campaign-content.dto.js';
import type { TestSendDto } from './dto/test-send.dto.js';
import type { CampaignStatsDto, RecipientStatDto, RecipientStatsPageDto, ChannelBreakdownDto, EffectiveChannelBreakdownDto, DownloadCombinationDto, DownloadCombinationStatsDto, FailureRowDto, FailureGroupDto, DownloadReportDto, SendStatusBreakdownDto, SendReportDto, SendReportRowDto, PostalStatusBreakdownDto, PostalReportDto, PostalReportRowDto, CampaignCostDto, CampaignCostSavingsDto, CampaignPaymentTotalDto } from './dto/campaign-stats.dto.js';
import type { GlobalStatsDto, NeverDownloadedRowDto } from './dto/global-stats.dto.js';
import { mergeMonthlyTrend, computeDownloadPercentage, buildDateRangeWhere, buildSendTaxonomyStats, type SendTaxonomyCountRow, type SendTaxonomyCostRow, type SendTaxonomyStatDto } from './global-stats.util.js';
import { sendEntityLegalDateOf, sendLegalDateOf } from './send-legal-date.util.js';
import { buildCostAnalytics, sendShipCentsOf, type CostAnalyticsDto, type CostAttemptRow } from './cost-analytics.util.js';
import { estimatePostal, estimateSend, groupStatsOf, postalArOf, type CostEstimateResponse, type GroupStatsRow } from './cost-estimate.util.js';
import type { PreviewMessageDto, PreviewMessageResult } from './dto/preview-message.dto.js';
import type { NotificationChannel, NotificationJobData, OperatorRole } from '@comunicapa/shared-types';
import { matchCountry, abbreviateLongMunicipality } from '@comunicapa/shared-types';
import { InadService, InadQuotaExceededError, resolveInadDigitalAddress } from '../channels/inad/inad.service.js';
import { PostalStatusSyncService } from '../channels/postal/postal-status-sync.service.js';
import { RegistroImpreseService } from '../channels/registro-imprese/registro-imprese.service.js';
import { RegistroImpreseVerifyQueueService } from '../channels/registro-imprese/registro-imprese-verify-queue.service.js';
import { PostalAuthorizedUsersService } from '../postal-authorized-users/postal-authorized-users.service.js';
import { SignatureVerificationBulkService } from '../signature-verification/signature-verification-bulk.service.js';
import { SignatureVerificationService } from '../signature-verification/signature-verification.service.js';
import { SignatureVerificationJobStatus } from '../entities/signature-verification-job.entity.js';

const SEND_SIGNATURE_REQUIRED_MESSAGE = 'Firma digitale obbligatoria per gli allegati SEND (Impostazioni → SEND).';
import { isPartitaIva } from '../channels/tax-id.util.js';
import { samePecAddress } from '../channels/pec-address.util.js';
import { PostalPosteTracking } from '../entities/postal-poste-tracking.entity.js';
import { RemoteSignJob, RemoteSignJobStatus } from '../entities/remote-sign-job.entity.js';
import { postalLegalOutcome, postalLegalOutcomeSql, POSTAL_GLOBALCOM_ERROR_SQL, isPostalLegalOutcome } from './postal-legal-outcome.util.js';
import { POSTE_DELIVERED_BUCKET, formatLastMovement, isPosteDeliveredOverride, posteDeliveredSql, posteSummaryOf } from '../channels/postal/poste-tracking/poste-tracking-effective.util.js';
import { campaignSignatureState, type CampaignSignatureState } from './campaign-signature-state.util.js';
import { findNoticeDuplicates, noticeDuplicatesMessage, type NoticeRow, type PreviousNotice } from './send-notice-duplicates.util.js';
import { ATTACHMENT_DENIED_MESSAGE, canReadCampaignAttachments, canViewCampaign, logAttachmentDenied, visibleCampaignSql } from './campaign-access.util.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { OperatorDirectoryService } from '../operator-directory/operator-directory.service.js';
import { errorMessage } from '../common/error-message.js';
import type { PaymentConfig, PhysicalAddressConfig } from '../channels/payment-config.util.js';
import { failureReasonKey } from './failure-reason.util.js';
import { RESEND_REF_INDEX_PREDICATE, RESEND_REF_KEY, RESENT_EXISTS_SQL } from './recipient-resent.util.js';

const INAD_BULK_THRESHOLD = 100;
// Sentinella filtro "Stato Consegna" per attempt SUCCESS senza send_status/postal_status
// ancora sincronizzato (stesso null gestito da ChannelStatusBar/pendingLabel "In corso"/
// "In attesa" in frontend) — stringa concordata a mano col frontend (App.tsx), non un
// valore reale mai emesso da PN/GlobalCom quindi nessuna collisione possibile.
const PENDING_DELIVERY_STATUS_SENTINEL = '__PENDING__';

// Stesso pattern del sentinel sopra, per il bucket "In corso" del filtro
// "Recapito Poste" (postal_delivery_status ancora null, invio non fallito —
// stessa definizione usata da getPostalDeliveryStatusBreakdown per il pie chart).
const POSTAL_DELIVERY_PENDING_SENTINEL = '__POSTAL_DELIVERY_PENDING__';

// Sentinella filtro "Download" per la combinazione canale — un destinatario
// senza alcun DownloadEvent, mai un valore reale di channel quindi nessuna
// collisione possibile.
const DOWNLOAD_NONE_SENTINEL = '__DOWNLOAD_NONE__';

// Tag "Controllati su Poste": l'ultimo attempt ha avuto almeno una risposta
// valida dal tracking Poste (poste_esito_ricerca si scrive solo su risposta
// valida, mai su blocco/errore) — con o senza discrepanza con GlobalCom.
const POSTE_CHECKED_SQL = `EXISTS (
  SELECT 1 FROM notification_attempts na
  JOIN postal_poste_tracking ppt ON ppt.attempt_id = na.id
  WHERE na.recipient_id = r.id
    AND na.attempt_number = (SELECT MAX(na2.attempt_number) FROM notification_attempts na2 WHERE na2.recipient_id = r.id)
    AND na.channel_type = 'POSTAL'
    AND ppt.poste_esito_ricerca IS NOT NULL
)`;

/** Filtri della vista destinatari (GET :id/stats/recipients). */
export interface RecipientListFilters {
  search?: string;
  status?: string;
  deliveryStatus?: string;
  tags?: string[];
  hasDownload?: string;
  postalDeliveryStatus?: string;
  downloadChannels?: string;
  /** 'yes' = rimandati (reinvio partito, vedi recipient-resent.util.ts), 'no' = non rimandati. */
  resent?: string;
}

export interface CampaignRequester {
  username: string;
  role: OperatorRole;
}

/**
 * SEND e POSTAL Servizio Agol (Atto Giudiziario) sono invii a valore legale:
 * calcolato a runtime da channelType/channelConfig, non richiede di tenere
 * isLegalValue sincronizzato ogni volta che channelConfig.postalServiceType
 * cambia durante il wizard. Blocca solo remove() (l'allegato/record è la
 * prova dell'invio) — cancel() resta permesso: serve a fermare destinatari
 * ancora in coda per errore, senza toccare quelli già notificati.
 */
/**
 * AR (ricevuta di ritorno) è l'unico meccanismo che genera eventi di
 * tracciamento fisico lato Poste — stessa condizione di ricevutaDiRitorno in
 * postal.strategy.ts. Senza AR (Ordinaria, o Raccomandata senza checkbox)
 * GlobalCom non avrà MAI uno StatoConsegna da riportare: "In corso"
 * indefinito non è un bug del cron, è un limite strutturale del servizio.
 */
export function hasPostalArTracking(campaign: Pick<Campaign, 'channelConfig'>): boolean {
  const servizio = String(campaign.channelConfig?.['postalServiceType'] ?? '');
  return servizio.startsWith('Agol') || (servizio.startsWith('Raccomandata') && !!campaign.channelConfig?.['postalReturnReceipt']);
}

/**
 * Un solo destinatario per costruzione: wizard "invio singolo" o API esterna.
 * Usato per i controlli che in massivo sono bloccanti (es. verifica firma SEND
 * via job BullMQ) e su un destinatario solo vanno fatti in linea. NON per lo
 * skip INAD: quello resta legato a wizSingleMode, l'API esterna dirotta come
 * il lancio UI.
 */
export function isSingleRecipientFlow(campaign: Pick<Campaign, 'channelConfig'>): boolean {
  return campaign.channelConfig?.['wizSingleMode'] === true || campaign.channelConfig?.['source'] === 'external';
}

export function isCampaignLegalValue(campaign: Pick<Campaign, 'isLegalValue' | 'channelType' | 'channelConfig'>): boolean {
  if (campaign.isLegalValue) return true;
  if (campaign.channelType === 'SEND') return true;
  if (campaign.channelType === 'POSTAL') {
    const servizio = String(campaign.channelConfig?.['postalServiceType'] ?? '');
    if (servizio.startsWith('Agol')) return true;
  }
  return false;
}

// "Ha scaricato" = contatore del link pubblico > 0 OPPURE almeno un
// DownloadEvent. recipient.downloadCount lo incrementa solo il link email/PEC
// (public-download.controller.ts): Portale Cittadino e App IO scrivono solo
// il DownloadEvent (bug reale: Statistiche e filtro "Senza download" del
// dettaglio campagna contavano come mai scaricati destinatari che avevano
// scaricato dal portale). Il contatore resta in OR per i download registrati
// prima della tabella eventi o con inserimento evento fallito (try/catch).
const HAS_DOWNLOAD_SQL = '(r.download_count > 0 OR EXISTS (SELECT 1 FROM download_events de_x WHERE de_x.recipient_id = r.id))';

// Stati derivati del destinatario SEND (stessi valori e criteri di
// apps/frontend-admin/src/send-recipient-status.ts): "sent" scatta quando PN
// accetta la richiesta, lo IUN arriva dopo la validazione. IUN = ultimo
// tentativo, come nella tabella destinatari; protocollo = qualunque tentativo
// (stesso fallback della colonna Protocollo).
const SEND_LATEST_IUN_SQL = `EXISTS (SELECT 1 FROM notification_attempts na_iun WHERE na_iun.recipient_id = r.id
  AND na_iun.attempt_number = (SELECT MAX(na_iun2.attempt_number) FROM notification_attempts na_iun2 WHERE na_iun2.recipient_id = r.id)
  AND na_iun.iun IS NOT NULL)`;
const SEND_PROTOCOL_SQL = 'EXISTS (SELECT 1 FROM notification_attempts na_pr WHERE na_pr.recipient_id = r.id AND na_pr.protocol_number IS NOT NULL)';
const SEND_STATUS_PROTOCOLLED = 'send_protocolled';
const SEND_STATUS_REQUESTED = 'send_requested';
const SEND_STATUS_DEPOSITED = 'send_deposited';
const SEND_RECIPIENT_STATUS_SQL = `CASE
  WHEN r.status = 'sent' AND ${SEND_LATEST_IUN_SQL} THEN '${SEND_STATUS_DEPOSITED}'
  WHEN r.status = 'sent' THEN '${SEND_STATUS_REQUESTED}'
  WHEN r.status = 'queued' AND ${SEND_PROTOCOL_SQL} THEN '${SEND_STATUS_PROTOCOLLED}'
  ELSE r.status::text END`;

/**
 * Destinatario con un download possibile (Statistiche globali), stesso
 * criterio di getDownloadCombinationStats: ogni canale digitale sì; POSTAL
 * solo se dirottato su PEC da INAD o con App IO parallela riuscita. Una
 * lettera solo cartacea non ha nulla da scaricare: contarla nel denominatore
 * dava 10 scaricati su 3.100 invece che su 100 dirottati (segnalato dal vivo:
 * campagne "Cartacei" in fondo alla classifica del tasso di download).
 */
const DOWNLOADABLE_SQL = `(c.channelType <> 'POSTAL' OR (r.inadCheck ->> 'diverted') = 'true' OR EXISTS (SELECT 1 FROM notification_attempts na_x WHERE na_x.recipient_id = r.id AND (na_x.response_payload -> 'appIo' ->> 'success') = 'true'))`;
const SENT_DOWNLOADABLE_SQL = `r.status = :sentStatus AND ${DOWNLOADABLE_SQL}`;

// Canali digitali: un destinatario "sent" con almeno un download è mostrato
// come "Letto" (stato derivato, mai scritto su recipient.status — sent resta
// il valore che pilota completamento, retry e statistiche).
const READ_STATUS_CHANNELS = ['EMAIL', 'PEC', 'APP_IO'];
const READ_STATUS = 'read';
// Numero di download mostrato/ordinabile: stesso principio, il maggiore tra i due.
const DOWNLOAD_COUNT_SQL = 'GREATEST(r.download_count, (SELECT COUNT(*) FROM download_events de_y WHERE de_y.recipient_id = r.id))'

/**
 * Destinatario SEND non fallito: né FAILED né con l'ultimo tentativo rifiutato
 * da PN (i rifiuti precedenti alla v1.29.0 restano SENT + REFUSED finché la
 * sync non li riallinea). Parametro :failedStatus.
 */
const NOT_FAILED_SQL = "(r.status <> :failedStatus AND la.send_status IS DISTINCT FROM 'REFUSED')";

/** Canali su cui è sempre ammesso l'invio di prova: modello di testo, nessun costo per notifica. */
export const TEST_SEND_CHANNELS: readonly string[] = ['EMAIL', 'PEC', 'APP_IO'];

/** Co-consegna App IO configurata (parallela o esclusiva) con un servizio scelto. */
function hasSecondaryAppIo(channelConfig: Record<string, unknown> | undefined): boolean {
  const cfg = resolveSecondaryAppIoConfig(channelConfig) as { mode?: string; ioServiceId?: string } | undefined;
  return !!cfg && cfg.mode !== 'none' && !!cfg.ioServiceId;
}

@Injectable()
export class CampaignsService {
  private readonly logger = new Logger(CampaignsService.name);

  // Admin annulla/elimina qualunque campagna; un 'user' solo le proprie
  // (Campaign.createdBy) — vedi cancel()/remove().
  private assertOwnership(campaign: Campaign, requester: CampaignRequester): void {
    if (requester.role !== 'admin' && campaign.createdBy !== requester.username) {
      throw new ForbiddenException('Non puoi modificare una campagna creata da un altro operatore');
    }
  }

  constructor(
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,
    @InjectRepository(Recipient)
    private readonly recipientRepo: Repository<Recipient>,
    @InjectRepository(NotificationAttempt)
    private readonly attemptRepo: Repository<NotificationAttempt>,
    @InjectRepository(DownloadEvent)
    private readonly downloadEventRepo: Repository<DownloadEvent>,
    private readonly notificationQueues: NotificationQueuesService,
    private readonly settings: AppSettingsService,
    private readonly config: ConfigService<AppConfiguration, true>,
    private readonly inadService: InadService,
    private readonly postalStatusSync: PostalStatusSyncService,
    private readonly registroImpreseService: RegistroImpreseService,
    private readonly registroImpreseVerifyQueue: RegistroImpreseVerifyQueueService,
    private readonly postalAuthorizedUsers: PostalAuthorizedUsersService,
    private readonly signatureVerificationBulk: SignatureVerificationBulkService,
    private readonly signatureVerification: SignatureVerificationService,
    // @Optional: le spec esistenti istanziano CampaignsService senza questo
    // repo — senza, le letture verifica Poste tornano vuote (nessun override).
    @Optional() @InjectRepository(PostalPosteTracking)
    private readonly posteTrackingRepo?: Repository<PostalPosteTracking>,
    // @Optional: come posteTrackingRepo — le spec che non lo forniscono
    // vedono "nessuna firma remota in corso".
    @Optional() @InjectRepository(RemoteSignJob)
    private readonly remoteSignJobRepo?: Repository<RemoteSignJob>,
    // @Optional: audit del diniego allegati; le spec che non lo forniscono lo saltano.
    @Optional() private readonly auditLogs?: AuditLogsService,
    // @Optional: validazione del firmatario (setSigner); le spec che non lo forniscono non lo usano.
    @Optional() private readonly operatorDirectory?: OperatorDirectoryService,
  ) {}

  // Bozze altrui escluse in SQL (visibleCampaignSql): stesso criterio di
  // canViewCampaign, che il CampaignAccessInterceptor applica al dettaglio.
  async findAll(requester: CampaignRequester): Promise<Array<Campaign & { signatureState?: CampaignSignatureState | null }>> {
    const qb = this.campaignRepo.createQueryBuilder('c').orderBy('c.createdAt', 'DESC');
    const visible = visibleCampaignSql('c', requester);
    if (visible) qb.andWhere(visible.sql, visible.params);
    const campaigns = await qb.getMany();
    const sendDraftIds = campaigns
      .filter((c) => c.status === CampaignStatus.DRAFT && c.channelType === 'SEND')
      .map((c) => c.id);
    if (sendDraftIds.length === 0) return campaigns;
    const states = await this.signatureStates(sendDraftIds);
    return campaigns.map((c) => (states.has(c.id) ? { ...c, signatureState: states.get(c.id) ?? null } : c));
  }

  /**
   * Stato firma delle bozze SEND per l'elenco (due query per tutte le
   * bozze, non una per campagna). Regole in campaign-signature-state.util.ts.
   */
  private async signatureStates(campaignIds: string[]): Promise<Map<string, CampaignSignatureState | null>> {
    const jobs: Array<{ campaignId: string; status: string; totalRows: number; invalidCount: number; unchecked: boolean }> =
      await this.campaignRepo.query(
        `SELECT j.campaign_id AS "campaignId", j.status, j.total_rows AS "totalRows", j.invalid_count AS "invalidCount",
                EXISTS (SELECT 1 FROM recipients r
                         WHERE r.campaign_id = j.campaign_id AND r.status = 'pending' AND r.signature_check IS NULL) AS unchecked
           FROM (SELECT DISTINCT ON (campaign_id) campaign_id, status, total_rows, invalid_count
                   FROM signature_verification_jobs
                  WHERE campaign_id = ANY($1::uuid[])
                  ORDER BY campaign_id, created_at DESC) j`,
        [campaignIds],
      );
    const remoteActive: Array<{ campaignId: string }> = this.remoteSignJobRepo
      ? await this.campaignRepo.query(
        `SELECT DISTINCT campaign_id AS "campaignId" FROM remote_sign_jobs
          WHERE campaign_id = ANY($1::uuid[]) AND status IN ('${RemoteSignJobStatus.QUEUED}', '${RemoteSignJobStatus.PROCESSING}')`,
        [campaignIds],
      )
      : [];
    const jobByCampaign = new Map(jobs.map((j) => [j.campaignId, j]));
    const remoteSet = new Set(remoteActive.map((r) => r.campaignId));
    return new Map(campaignIds.map((id) => {
      const j = jobByCampaign.get(id);
      return [id, campaignSignatureState({
        remoteSignActive: remoteSet.has(id),
        latestJob: j ? { status: j.status, totalRows: Number(j.totalRows), invalidCount: Number(j.invalidCount), unchecked: j.unchecked === true } : null,
      })];
    }));
  }

  async findOne(id: string): Promise<Campaign> {
    const campaign = await this.campaignRepo.findOneBy({ id });
    if (!campaign) throw new NotFoundException(`Campaign ${id} not found`);
    return campaign;
  }

  /**
   * Data più vicina in cui la retention notturna eliminerà un allegato di
   * questa campagna (il primo a scadere, tra quelli non ancora eliminati) —
   * mostrata in dettaglio campagna per le campagne NON a valore legale
   * (quelle a valore legale non scadono mai, vedi retention-cleanup.service.ts).
   */
  async getAttachmentRetentionInfo(campaignId: string): Promise<{ earliestExpiryAt: string | null }> {
    const result = await this.recipientRepo
      .createQueryBuilder('r')
      .select('MIN(r.attachment_expires_at)', 'min')
      .where('r.campaign_id = :campaignId', { campaignId })
      .andWhere('r.attachment_deleted_at IS NULL')
      .andWhere('r.attachment_expires_at IS NOT NULL')
      .getRawOne();
    return { earliestExpiryAt: result?.min ? new Date(result.min).toISOString() : null };
  }

  async updateDraft(id: string, dto: UpdateCampaignDto): Promise<Campaign> {
    const campaign = await this.campaignRepo.findOneBy({ id });
    if (!campaign) throw new NotFoundException(`Campaign ${id} not found`);
    if (campaign.status !== CampaignStatus.DRAFT) {
      throw new BadRequestException('Solo le campagne in bozza possono essere modificate');
    }
    if (dto.name !== undefined) campaign.name = dto.name;
    if (dto.description !== undefined) campaign.description = dto.description;
    if (dto.channelConfig !== undefined) campaign.channelConfig = dto.channelConfig;
    if (dto.isLegalValue !== undefined) campaign.isLegalValue = dto.isLegalValue;
    return this.campaignRepo.save(campaign);
  }

  /**
   * Corregge subject/body di una campagna già conclusa, storicizzando la
   * versione precedente in channelConfig.contentHistory. MERGE puntuale su
   * subject/body — mai un replace completo di channelConfig (a differenza di
   * updateDraft sopra), per non perdere le altre chiavi già presenti
   * (allegati, config canale, ecc.).
   */
  async updateCampaignContent(
    campaignId: string,
    dto: UpdateCampaignContentDto,
    changedBy: string,
  ): Promise<Campaign> {
    if (dto.subject === undefined && dto.body === undefined) {
      throw new BadRequestException('Specificare almeno subject o body da correggere');
    }
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    const terminal = [CampaignStatus.COMPLETED, CampaignStatus.FAILED, CampaignStatus.CANCELLED];
    if (!terminal.includes(campaign.status)) {
      throw new BadRequestException('Il contenuto si può correggere solo su una campagna già conclusa (completata, fallita o annullata)');
    }

    const cfg = campaign.channelConfig as Record<string, unknown>;
    const previousEntry = {
      subject: (cfg['subject'] as string) ?? null,
      body: (cfg['body'] as string) ?? null,
      changedBy,
      changedAt: new Date().toISOString(),
    };
    const history = Array.isArray(cfg['contentHistory']) ? cfg['contentHistory'] : [];

    campaign.channelConfig = {
      ...cfg,
      contentHistory: [...history, previousEntry],
      ...(dto.subject !== undefined ? { subject: dto.subject } : {}),
      ...(dto.body !== undefined ? { body: dto.body } : {}),
    };
    return this.campaignRepo.save(campaign);
  }

  async getDuplicateSource(id: string): Promise<{
    name: string;
    description: string | null;
    channelType: Campaign['channelType'];
    channelConfig: Record<string, unknown>;
    status: Campaign['status'];
    isLegalValue: boolean;
  }> {
    const campaign = await this.campaignRepo.findOneBy({ id });
    if (!campaign) throw new NotFoundException(`Campaign ${id} not found`);
    return {
      name: campaign.name,
      description: campaign.description,
      channelType: campaign.channelType,
      channelConfig: campaign.channelConfig,
      status: campaign.status,
      isLegalValue: campaign.isLegalValue,
    };
  }

  /**
   * Rende oggetto+corpo di un messaggio usando lo stesso motore di template
   * (processTemplate/wrapInHtmlLayout) usato realmente in invio, per un
   * destinatario transitorio (mai persistito: id casuale, usato solo per
   * firmare il link di download nello stesso formato di produzione — il
   * link non risolve realmente perché nessun allegato è associato a
   * quell'id in DB). Usata dal wizard per l'anteprima live.
   *
   * Con `campaignId` + CF di un destinatario reale il link firmato sarebbe
   * funzionante: se `requester` non può leggere gli allegati di quella
   * campagna i link diventano un segnaposto non cliccabile. Campagna non
   * visibile (bozza altrui) → trattata come destinatario inesistente: id
   * casuale e nessun segnaposto, così la risposta non rivela se quel CF è
   * nella bozza.
   */
  async previewMessage(dto: PreviewMessageDto, requester: CampaignRequester): Promise<PreviewMessageResult> {
    let previewRecipientId: string = randomUUID();
    let redactDownloadLinks = false;
    if (dto.campaignId && dto.recipient?.codiceFiscale) {
      const realRecipient = await this.recipientRepo.findOne({
        where: {
          campaignId: dto.campaignId,
          codiceFiscale: dto.recipient.codiceFiscale.toUpperCase().trim(),
        },
        relations: { campaign: true },
      });
      if (realRecipient?.campaign && canViewCampaign(realRecipient.campaign, requester)) {
        previewRecipientId = realRecipient.id;
        redactDownloadLinks = !canReadCampaignAttachments(realRecipient.campaign, requester);
      }
    }

    const previewRecipient = {
      id: previewRecipientId,
      codiceFiscale: dto.recipient?.codiceFiscale?.trim() || 'TSTMRA80A01H501U',
      fullName: dto.recipient?.fullName ?? null,
      email: dto.recipient?.email ?? null,
      pec: dto.recipient?.pec ?? null,
      extraData: dto.recipient?.extraData ?? {},
      protocolNumber: dto.recipient?.protocolNumber ?? null,
    } as unknown as Recipient;

    const attachmentLabels = (dto.attachments ?? []).map((a) => resolveAttachmentLabel({ key: a.key ?? '', label: a.label ?? '', labelColumn: a.labelColumn }, previewRecipient));
    return this.renderMessage(
      dto.channelType,
      dto.subject,
      dto.body,
      attachmentLabels,
      previewRecipient,
      dto.format,
      undefined,
      true,
      dto.appIoParallelPrimaryChannel,
      dto.physicalAddressConfig,
      redactDownloadLinks,
    );
  }

  /**
   * Rende oggetto+corpo di un destinatario REALE (già persistito), usata sia dal
   * dettaglio notifica del backoffice sia dal portale cittadino (stesso motore di
   * `previewMessage`, nessuna duplicazione di logica) — mostra esattamente ciò che
   * è stato realmente inviato.
   *
   * `preview` distingue i due casi: true = link marcato come anteprima backoffice
   * (un click dell'operatore non conta come download), false = link "vero" del
   * portale cittadino (il click del cittadino DEVE continuare a contare — non
   * passare mai true per il rendering mostrato al cittadino stesso).
   *
   * `redactDownloadLinks` = anteprima backoffice per un operatore che non può
   * leggere gli allegati: link sostituiti da un segnaposto, nessuna firma.
   */
  async renderMessageForRecipient(recipientId: string, linkChannelTag?: string, preview = true, redactDownloadLinks = false): Promise<PreviewMessageResult> {
    const recipient = await this.recipientRepo.findOne({ where: { id: recipientId }, relations: { campaign: true } });
    if (!recipient) throw new NotFoundException(`Recipient ${recipientId} not found`);

    const campaign = recipient.campaign;
    const subjectTemplate = resolveSubjectTemplate(campaign, recipient);
    const bodyTemplate = (campaign.channelConfig?.['body'] as string) || '';
    const attachmentLabels = resolveAttachmentsConfig(campaign.channelConfig).map((a) => resolveAttachmentLabel(a, recipient));

    return this.renderMessage(campaign.channelType, subjectTemplate, bodyTemplate, attachmentLabels, recipient, undefined, linkChannelTag, preview, undefined, undefined, redactDownloadLinks);
  }

  /**
   * Rende il messaggio App IO di co-consegna realmente configurato per un
   * destinatario (subjectOverride/bodyOverride di `secondaryChannels`), non
   * il body del canale primario — usato dal dettaglio notifica per mostrare
   * cosa è arrivato su App IO quando la co-consegna è andata a buon fine,
   * distinto dal contenuto (lettera POSTAL, PEC, ecc.) del canale primario.
   */
  async renderAppIoCoDeliveryPreview(recipientId: string, redactDownloadLinks = false): Promise<PreviewMessageResult | null> {
    const recipient = await this.recipientRepo.findOne({ where: { id: recipientId }, relations: { campaign: true } });
    if (!recipient) throw new NotFoundException(`Recipient ${recipientId} not found`);

    const campaign = recipient.campaign;
    const appIoConfig = resolveSecondaryAppIoConfig(campaign.channelConfig) as
      | { subjectOverride?: string; bodyOverride?: string; mode?: 'parallel' | 'exclusive' }
      | undefined;
    if (!appIoConfig) return null;

    const subjectTemplate = appIoConfig.subjectOverride || (campaign.channelConfig?.['subject'] as string) || campaign.name;
    const bodyTemplate = appIoConfig.bodyOverride || (campaign.channelConfig?.['body'] as string) || '';
    const attachmentLabels = resolveAttachmentsConfig(campaign.channelConfig).map((a) => resolveAttachmentLabel(a, recipient));

    // Cortesia canale primario solo per co-consegna PARALLELA — in esclusiva
    // il canale primario non viene inviato, nessun canale da annunciare.
    const parallelPrimaryChannel = appIoConfig.mode === 'parallel' ? campaign.channelType : undefined;
    const physicalAddressConfig = campaign.channelConfig?.['physicalAddressConfig'] as Record<string, unknown> | undefined;

    return this.renderMessage('APP_IO', subjectTemplate, bodyTemplate, attachmentLabels, recipient, 'markdown', undefined, true, parallelPrimaryChannel, physicalAddressConfig, redactDownloadLinks);
  }

  private async renderMessage(
    channelType: string,
    subjectTemplate: string,
    bodyTemplate: string,
    attachmentLabels: string[],
    recipientLike: Recipient,
    format?: 'html' | 'markdown',
    linkChannelTag?: string,
    preview = false,
    appIoParallelPrimaryChannel?: NotificationChannel,
    physicalAddressConfig?: Record<string, unknown>,
    redactDownloadLinks = false,
  ): Promise<PreviewMessageResult> {
    const brandName = await this.settings.get<string>('brand.name');
    const publicApiUrl = await this.settings.get<string>('system.publicUrl');
    const downloadLinkSecret = this.config.get('downloadLink.secret', { infer: true });
    const retentionMaxDays = await this.settings.get<number>('retention.maxDays');
    const retentionDays = getEffectiveRetentionDays({ retentionDays: null }, retentionMaxDays);
    const expiresAtUnix = Math.floor(Date.now() / 1000) + retentionDays * 86400;
    const resolvedFormat: 'html' | 'markdown' = format ?? (channelType === 'APP_IO' ? 'markdown' : 'html');
    const linkTag = linkChannelTag ?? channelType;

    const subject = processSubjectTemplate(subjectTemplate, recipientLike, resolvedFormat);
    const body = processTemplate(bodyTemplate, recipientLike, publicApiUrl, downloadLinkSecret, expiresAtUnix, attachmentLabels, resolvedFormat, linkTag, preview, redactDownloadLinks);

    const portalUrl = await resolveCitizenPortalUrl(this.settings);

    if (resolvedFormat === 'markdown') {
      const parallelNotice = appIoParallelPrimaryChannel
        ? buildParallelChannelNotice(recipientLike, appIoParallelPrimaryChannel, physicalAddressConfig)
        : undefined;
      return { subject, bodyMarkdown: formatAppIoMarkdown(body, { parallelNotice, portalUrl }) };
    }

    const brandLogo = await this.settings.get<string>('brand.logo');
    const logoUrl = brandLogo ? (/^https?:\/\//i.test(brandLogo) ? brandLogo : `${publicApiUrl}/branding/logo`) : null;
    const bodyHtml = wrapInHtmlLayout(body, brandName, { logoUrl, portalUrl });

    return { subject, bodyHtml };
  }

  create(dto: CreateCampaignDto, createdBy: string): Promise<Campaign> {
    const campaign = this.campaignRepo.create({
      name: dto.name,
      description: dto.description ?? null,
      channelType: dto.channelType,
      channelConfig: dto.channelConfig ?? {},
      status: CampaignStatus.DRAFT,
      createdBy,
      isLegalValue: dto.isLegalValue ?? false,
      groupId: dto.groupId ?? null,
    });
    return this.campaignRepo.save(campaign);
  }

  async setExternalClientId(campaignId: string, externalClientId: string): Promise<void> {
    await this.campaignRepo.update({ id: campaignId }, { externalClientId });
  }

  /**
   * Riusa lo stesso pattern già visto in launchTestSend() (creazione singolo
   * Recipient PENDING), estratto qui come metodo pubblico riusabile anche
   * dal path esterno — nessuna duplicazione della logica campo-per-campo.
   */
  async addSingleRecipient(
    campaignId: string,
    data: { codiceFiscale: string; fullName?: string | null; email?: string | null; pec?: string | null; extraData: Record<string, unknown> },
  ): Promise<Recipient> {
    const recipient = this.recipientRepo.create({
      campaignId,
      codiceFiscale: data.codiceFiscale,
      email: data.email ?? null,
      pec: data.pec ?? null,
      fullName: cleanFullName(data.fullName) || null,
      extraData: data.extraData,
      status: RecipientStatus.PENDING,
    });
    return this.recipientRepo.save(recipient);
  }

  async uploadCsv(
    campaignId: string,
    filePath: string,
  ): Promise<{ imported: number; campaignId: string; blocked?: boolean; message?: string }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) {
      await unlink(filePath).catch(() => undefined);
      throw new NotFoundException(`Campaign ${campaignId} not found`);
    }
    if (campaign.status !== CampaignStatus.DRAFT) {
      await unlink(filePath).catch(() => undefined);
      throw new BadRequestException('Campaign must be in draft status to upload recipients');
    }

    let imported = 0;
    const batch: Partial<Recipient>[] = [];
    const BATCH_SIZE = 200;

    const parser = createReadStream(filePath).pipe(
      parse({ columns: true, skip_empty_lines: true, trim: true }),
    );

    try {
      const carriedSignatureChecks = await this.collectSignatureChecks(campaign);
      // Svuota i destinatari esistenti per evitare duplicati in caso di ri-upload o modifica bozza
      await this.recipientRepo.delete({ campaignId });
      await this.campaignRepo.update({ id: campaignId }, { totalRecipients: 0 });

      for await (const row of parser as AsyncIterable<Record<string, string>>) {
        const cf = String(row['codice_fiscale'] ?? '').toUpperCase().trim();
        if (!cf) continue;

        const extraData: Record<string, unknown> = { ...row };
        delete extraData['codice_fiscale'];
        delete extraData['email'];
        delete extraData['pec'];
        delete extraData['full_name'];

        batch.push({
          campaignId,
          codiceFiscale: cf,
          email: row['email']?.trim() || null,
          pec: row['pec']?.trim() || null,
          fullName: cleanFullName(row['full_name']) || null,
          extraData,
          status: RecipientStatus.PENDING,
          signatureCheck: carriedSignatureChecks?.get(this.signatureCheckKey(campaign, extraData)) ?? null,
        });

        if (batch.length >= BATCH_SIZE) {
          await this.recipientRepo.save(batch.splice(0));
          imported += BATCH_SIZE;
        }
      }

      if (batch.length > 0) {
        await this.recipientRepo.save(batch);
        imported += batch.length;
      }

      await this.campaignRepo.increment({ id: campaignId }, 'totalRecipients', imported);
    } catch (err) {
      // Risposta 200 con blocked=true (non un errore HTTP non-2xx): il reverse
      // proxy di produzione intercetta le risposte non-2xx e ne sostituisce il
      // body con una pagina HTML propria, rendendo illeggibile il messaggio
      // lato frontend — stesso pattern già usato in launch().
      this.logger.error(`Import CSV fallito per campagna ${campaignId} (${imported} destinatari già importati prima dell'errore): ${errorMessage(err)}`);
      return {
        imported,
        campaignId,
        blocked: true,
        message: `Import interrotto dopo ${imported} destinatari: ${errorMessage(err, 'errore sconosciuto')}`,
      };
    } finally {
      await unlink(filePath).catch(() => undefined);
    }

    return { imported, campaignId };
  }

  /**
   * SEND: il wizard ricrea i Recipient a ogni sync e prima del lancio
   * (delete+recreate). L'esito della verifica firma dipende solo dai file
   * allegati, quindi si riporta sui nuovi destinatari con gli stessi file —
   * altrimenti signatureCheck torna NULL e la verifica risulta superata
   * (lancio bloccato "mai avviata", firma "nessun allegato da firmare").
   * File sostituiti su disco: il ricarico firmati riavvia comunque la verifica.
   */
  private async collectSignatureChecks(campaign: Campaign): Promise<Map<string, Recipient['signatureCheck']> | null> {
    if (campaign.channelType !== 'SEND') return null;
    const previous = await this.recipientRepo.find({
      where: { campaignId: campaign.id, signatureCheck: Not(IsNull()) },
      select: { extraData: true, signatureCheck: true },
    });
    const checks = new Map<string, Recipient['signatureCheck']>();
    for (const r of previous) checks.set(this.signatureCheckKey(campaign, r.extraData), r.signatureCheck);
    return checks;
  }

  private signatureCheckKey(campaign: Campaign, extraData: Record<string, unknown>): string {
    const slots = resolveAttachmentsConfig(campaign.channelConfig).length;
    const files: (string | null)[] = [];
    for (let i = 0; i < slots; i++) {
      files.push(resolveCustomAttachmentFilename({ campaign, extraData } as unknown as Recipient, i) ?? null);
    }
    return JSON.stringify(files);
  }

  private assertSendProtocolConfigured(campaign: Campaign): void {
    const isAgolPostal = campaign.channelType === 'POSTAL'
      && String(campaign.channelConfig?.['postalServiceType'] ?? '').startsWith('Agol');
    if ((campaign.channelType === 'SEND' || isAgolPostal) && campaign.channelConfig?.['protocolla'] !== true) {
      const label = campaign.channelType === 'SEND' ? 'SEND' : 'Atto Giudiziario (POSTAL Agol*)';
      throw new BadRequestException(
        `Protocollazione obbligatoria per ${label}: channelConfig.protocolla deve essere true`,
      );
    }
  }

  /**
   * Oggetto SEND oltre il limite PN: rifiutato al lancio invece di fallire in
   * dispatch (bug reale: invio singolo SEND con oggetto di 189 caratteri,
   * l'input del riepilogo non aveva il controllo del Passo 4).
   */
  private assertSendSubjectLength(campaign: Campaign): void {
    if (campaign.channelType !== 'SEND') return;
    const error = sendSubjectTooLong(String(campaign.channelConfig?.['subject'] ?? ''));
    if (error) throw new BadRequestException(error);
  }

  /**
   * SEND: ogni destinatario deve avere un indirizzo fisico completo
   * (resolvePhysicalAddress, le stesse regole del dispatch). PN lo richiede
   * quando non trova un domicilio digitale: senza, la notifica fallisce dopo
   * protocollazione e firma. Bug reale: tracciato Maggioli PEC senza colonne
   * indirizzo, arricchimento che non lo estraeva dal PDF, campagna avviata
   * senza indirizzi. Ritorna il messaggio di blocco o null.
   */
  private checkSendPhysicalAddresses(campaign: Campaign, recipients: Recipient[]): string | null {
    if (campaign.channelType !== 'SEND') return null;
    const step = campaign.channelConfig?.['wizSingleMode'] ? '1' : '3';
    const cfg = campaign.channelConfig?.['physicalAddressConfig'] as PhysicalAddressConfig | undefined;
    if (!cfg?.enabled) {
      return `Impossibile avviare: SEND richiede l'indirizzo fisico di ogni destinatario. Mappa le colonne indirizzo al Passo ${step} prima di rilanciare.`;
    }
    const missing = recipients.filter((r) => !resolvePhysicalAddress(r, cfg));
    if (missing.length === 0) return null;
    const examples = missing.slice(0, 5).map((r) => r.fullName || r.codiceFiscale).join(', ');
    const more = missing.length > 5 ? ` e altri ${missing.length - 5}` : '';
    return `Impossibile avviare: ${missing.length} destinatari su ${recipients.length} senza indirizzo fisico completo (via, comune e provincia; per l'estero via, comune e stato): ${examples}${more}. Correggi il tracciato e ricarica i destinatari al Passo ${step}.`;
  }

  private async checkAttachmentsBlocking(campaign: Campaign): Promise<{ blocked: true; message: string } | null> {
    // SEND (atto legale) e POSTAL (lettera cartacea) senza nessun allegato
    // configurato invierebbero un PDF segnaposto generico come unico
    // documento notificato — non un caso d'uso reale, blocca a monte.
    if (
      (campaign.channelType === 'SEND' || campaign.channelType === 'POSTAL') &&
      attachmentSlotCount(resolveAttachmentsConfig(campaign.channelConfig)) === 0
    ) {
      // Il passo del wizard dove si configurano gli allegati differisce fra
      // invio massivo (Passo 3, mappatura CSV) e invio singolo (Passo 1,
      // destinatario+allegato fusi) — channelConfig.wizSingleMode lo indica
      // (persistito da buildWizChannelConfigDraft). Un messaggio che cita
      // sempre "Passo 3" è formalmente sbagliato in invio singolo.
      const step = campaign.channelConfig?.['wizSingleMode'] ? '1' : '3';
      return {
        blocked: true,
        message: `Impossibile avviare: allegato obbligatorio per il canale ${campaign.channelType}. Configuralo al Passo ${step} prima di rilanciare.`,
      };
    }

    const missingAttachments = await this.findMissingAttachments(campaign);
    if (missingAttachments.length > 0) {
      const sample = missingAttachments
        .slice(0, 5)
        .map((m) => `${m.expectedFilename} (CF ${m.codiceFiscale})`)
        .join(', ');
      const more = missingAttachments.length > 5 ? ', …' : '';

      const dir = getUploadsDir(campaign.id);
      const presentFiles = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
      const presentList =
        presentFiles.length > 0
          ? presentFiles.slice(0, 10).join(', ') + (presentFiles.length > 10 ? '...' : '')
          : 'nessuno';

      // Risposta 200 (non BadRequestException): il reverse proxy di produzione
      // intercetta le risposte non-2xx e ne sostituisce il body con una pagina
      // HTML propria, rendendo illeggibile il messaggio lato frontend — stesso
      // problema già risolto altrove (vedi io-services.service.ts `test()`).
      return {
        blocked: true,
        message: `Impossibile avviare: ${missingAttachments.length} allegato/i mancante/i rispetto alla mappatura configurata — es. ${sample}${more}. Carica i file mancanti prima di rilanciare. (Presenti in cartella: ${presentList})`,
      };
    }

    // Righe allegato senza colonna in coda (bozze salvate prima della v1.40.1)
    // non contano: stesso conteggio per segnaposto mancanti e orfani, altrimenti
    // una riga vuota rendeva il lancio impossibile (chiedeva %%allegato1%% per
    // un allegato inesistente e vietava %%elenco_allegati%%).
    const attachmentCount = attachmentSlotCount(resolveAttachmentsConfig(campaign.channelConfig));

    // Segnaposto allegati senza allegato corrispondente (es. template con
    // %%elenco_allegati%% su una campagna senza allegati): il cittadino
    // riceverebbe un punto vuoto. Stesso blocco del Passo 4 del wizard, qui
    // per bozze vecchie e chiamate API. Righe allegato senza colonna in coda non contano.
    const attachmentsStep = campaign.channelConfig?.['wizSingleMode'] ? '1' : '3';
    const primaryOrphan = ['EMAIL', 'PEC', 'APP_IO'].includes(campaign.channelType)
      ? findOrphanAttachmentPlaceholder((campaign.channelConfig?.['body'] as string) || '', attachmentCount)
      : null;
    if (primaryOrphan) {
      return {
        blocked: true,
        message: `Impossibile avviare: ${orphanAttachmentPlaceholderMessage(primaryOrphan, attachmentCount, attachmentsStep, 'il template')}`,
      };
    }
    const appIoOverride = (resolveSecondaryAppIoConfig(campaign.channelConfig) as { bodyOverride?: string } | undefined)?.bodyOverride;
    const appIoOrphan = appIoOverride ? findOrphanAttachmentPlaceholder(appIoOverride, attachmentCount) : null;
    if (appIoOrphan) {
      return {
        blocked: true,
        message: `Impossibile avviare: ${orphanAttachmentPlaceholderMessage(appIoOrphan, attachmentCount, attachmentsStep, 'il testo App IO differenziato')}`,
      };
    }

    if (
      ['EMAIL', 'PEC', 'APP_IO'].includes(campaign.channelType) &&
      !hasValidAttachmentPlaceholders((campaign.channelConfig?.['body'] as string) || '', attachmentCount)
    ) {
      return {
        blocked: true,
        message: `Impossibile avviare: il template non contiene il blocco "Elenco Allegati" (%%elenco_allegati%%) né tutti i link singoli (%%allegato1%%...%%allegato${attachmentCount}%%) per i ${attachmentCount} allegati configurati. Aggiungi il placeholder al Passo 4 prima di rilanciare.`,
      };
    }

    const appIoConfig = resolveSecondaryAppIoConfig(campaign.channelConfig) as { bodyOverride?: string } | undefined;
    if (
      appIoConfig?.bodyOverride &&
      !hasValidAttachmentPlaceholders(appIoConfig.bodyOverride, attachmentCount)
    ) {
      return {
        blocked: true,
        message: `Impossibile avviare: il testo App IO differenziato non contiene il blocco "Elenco Allegati" né tutti i link singoli per i ${attachmentCount} allegati configurati. Correggilo al Passo 4 prima di rilanciare.`,
      };
    }

    return null;
  }

  async launch(
    campaignId: string,
    requester: CampaignRequester,
    options: { forceUnsignedAttachments?: boolean } = {},
  ): Promise<{
    launched: number;
    campaignId: string;
    blocked?: boolean;
    code?: 'UNSIGNED_ATTACHMENTS' | 'DUPLICATE_ATTACHMENTS' | 'DUPLICATE_NOTICE_CODE' | 'MISSING_PHYSICAL_ADDRESS';
    invalidCount?: number;
    totalRows?: number;
    message?: string;
    signatureWarning?: string;
    forcedUnsignedAttachments?: number;
  }> {
    const launchResult = await this.campaignRepo
      .createQueryBuilder()
      .update()
      .set({ status: CampaignStatus.QUEUED })
      .where('id = :id AND status = :draft', { id: campaignId, draft: CampaignStatus.DRAFT })
      .execute();

    if (launchResult.affected === 0) {
      const exists = await this.campaignRepo.existsBy({ id: campaignId });
      if (!exists) throw new NotFoundException(`Campaign ${campaignId} not found`);
      throw new BadRequestException('Only draft campaigns can be launched');
    }

    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    // Lancio solo al proprietario (o admin): un altro 'user' (es. dirigente
    // che firma gli allegati) non può avviare la campagna altrui.
    try {
      this.assertOwnership(campaign, requester);
    } catch (err) {
      await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
      throw err;
    }

    // Solo l'avvio (launch/launchTestSend) è gated — retry/correzioni su
    // una campagna POSTAL già avviata restano permessi a qualunque 'user'
    // (perimetro deciso in fase di design, vedi spec).
    if (campaign.channelType === 'POSTAL' && requester.role !== 'admin') {
      const authorized = await this.postalAuthorizedUsers.isAuthorized(requester.username);
      if (!authorized) {
        await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
        return {
          launched: 0,
          campaignId,
          blocked: true,
          message: 'Non sei autorizzato ad avviare invii Postalizzazione. Contatta un amministratore.',
        };
      }
    }

    // SEND richiede sempre protocollazione preventiva (ProtocollazioneSyncService
    // pesca solo attempt con channelConfig.protocolla=true; SendDispatchService
    // pesca solo attempt già protocollati) — se il wizard non l'ha impostato,
    // una campagna SEND resterebbe QUEUED per sempre senza errore visibile.
    // Fail fast qui, come faceva SendStrategy.send() prima della migrazione ai demoni.
    try {
      this.assertSendProtocolConfigured(campaign);
      this.assertSendSubjectLength(campaign);
    } catch (err) {
      await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
      throw err;
    }

    // Verifica firma digitale allegati SEND: invio singolo non bloccante
    // (solo warning restituito), invio massivo bloccante finché il job
    // BullMQ di verifica non è done — l'allegato SEND È il contenuto legale
    // notificato, non un corredo opzionale. Con allegati invalidi il massivo
    // resta bloccato salvo forceUnsignedAttachments (conferma esplicita
    // dell'operatore, tracciata in audit dal controller); la verifica ancora
    // in corso non è mai forzabile.
    let signatureWarning: string | undefined;
    let forcedUnsignedAttachments: number | undefined;
    if (campaign.channelType === 'SEND') {
      // Obbligo di firma da Impostazioni → SEND: nessun avviso, nessuna forzatura.
      const signatureRequired = await this.isSendSignatureRequired();
      // Firma remota in corso: l'ultima verifica "done" è quella PRIMA della
      // firma — senza questo blocco si lancerebbe a metà sostituzione file.
      if (this.remoteSignJobRepo && await this.remoteSignJobRepo.exists({
        where: { campaignId, status: In([RemoteSignJobStatus.QUEUED, RemoteSignJobStatus.PROCESSING]) },
      })) {
        await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
        return { launched: 0, campaignId, blocked: true, message: 'Firma remota in corso: attendi la fine prima di lanciare.' };
      }
      if (isSingleRecipientFlow(campaign)) {
        const singleRecipients = await this.recipientRepo.find({
          where: { campaignId, status: RecipientStatus.PENDING },
          select: { id: true, extraData: true },
        });
        const attachmentsConfig = resolveAttachmentsConfig(campaign.channelConfig);
        if (singleRecipients.length > 0 && attachmentsConfig.length > 0) {
          const filename = resolveCustomAttachmentFilename(
            { campaign, extraData: singleRecipients[0].extraData } as unknown as Recipient,
            0,
          );
          if (filename) {
            const filePath = join(getUploadsDir(campaignId), filename);
            if (fs.existsSync(filePath)) {
              const result = await this.signatureVerification.verify(fs.readFileSync(filePath), filename);
              if (!result.valid) {
                if (signatureRequired) {
                  await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
                  return {
                    launched: 0,
                    campaignId,
                    blocked: true,
                    code: 'UNSIGNED_ATTACHMENTS',
                    invalidCount: 1,
                    totalRows: 1,
                    message: `${SEND_SIGNATURE_REQUIRED_MESSAGE} Allegato non firmato correttamente: ${result.reason}`,
                  };
                }
                signatureWarning = `Allegato non firmato correttamente: ${result.reason}`;
              }
            }
          }
        }
      } else {
        const verificationStatus = await this.signatureVerificationBulk.getLatestStatus(campaignId);
        if (!verificationStatus || verificationStatus.status !== SignatureVerificationJobStatus.DONE) {
          await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
          return {
            launched: 0,
            campaignId,
            blocked: true,
            message: 'Verifica firma digitale allegati in corso o mai avviata. Attendi il completamento prima di lanciare.',
          };
        }
        if (verificationStatus.invalidCount > 0) {
          if (signatureRequired || !options.forceUnsignedAttachments) {
            await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
            return {
              launched: 0,
              campaignId,
              blocked: true,
              code: 'UNSIGNED_ATTACHMENTS',
              invalidCount: verificationStatus.invalidCount,
              totalRows: verificationStatus.totalRows,
              message: `${signatureRequired ? `${SEND_SIGNATURE_REQUIRED_MESSAGE} ` : ''}${verificationStatus.invalidCount} allegato/i non risultano firmati validamente. Correggi i file prima di rilanciare.`,
            };
          }
          forcedUnsignedAttachments = verificationStatus.invalidCount;
        }
      }
    }

    const attachmentsBlock = await this.checkAttachmentsBlocking(campaign);
    if (attachmentsBlock) {
      await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
      return { launched: 0, campaignId, ...attachmentsBlock };
    }

    let duplicateBlock: string | null;
    try {
      duplicateBlock = await this.checkDuplicateSendAttachments(campaign);
    } catch (err) {
      await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
      throw err;
    }
    if (duplicateBlock) {
      await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
      return { launched: 0, campaignId, blocked: true, code: 'DUPLICATE_ATTACHMENTS', message: duplicateBlock };
    }

    const recipients = await this.recipientRepo.find({
      where: { campaignId, status: RecipientStatus.PENDING },
      select: campaign.channelType === 'SEND'
        ? { id: true, codiceFiscale: true, fullName: true, extraData: true }
        : { id: true },
    });

    if (recipients.length === 0) {
      throw new BadRequestException('No pending recipients — upload a CSV first');
    }

    let noticeBlock: string | null;
    try {
      noticeBlock = await this.findSendNoticeDuplicates(campaign, recipients);
    } catch (err) {
      await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
      throw err;
    }
    if (noticeBlock) {
      await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
      return { launched: 0, campaignId, blocked: true, code: 'DUPLICATE_NOTICE_CODE', message: noticeBlock };
    }

    const addressBlock = this.checkSendPhysicalAddresses(campaign, recipients);
    if (addressBlock) {
      await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
      return { launched: 0, campaignId, blocked: true, code: 'MISSING_PHYSICAL_ADDRESS', message: addressBlock };
    }

    let channelOverrides: Map<string, NotificationChannel> | undefined;
    let sendableRecipients = recipients;
    // Wizard singolo: l'operatore verifica il domicilio digitale a mano (step1,
    // "Carica dati ANPR") e sceglie il canale di conseguenza — nessun check
    // INAD automatico "a sorpresa" al lancio come per le campagne massive
    // (channelConfig.wizSingleMode è impostato dal wizard, mai dall'utente CSV).
    const isWizSingleMode = campaign.channelConfig?.['wizSingleMode'] === true;
    const inadCheckEnabled =
      !isWizSingleMode &&
      campaign.channelType !== 'SEND' &&
      (await this.settings.get<boolean>('inad.checkEnabled'));
    // La campagna è già QUEUED da qui: un errore non gestito (INAD
    // irraggiungibile, config PDND rotta) la lascerebbe QUEUED senza attempt,
    // né inviabile né rilanciabile — bug reale: ConnectTimeoutError su
    // api.inad.gov.it, campagna PEC ferma a 0 invii con 244 destinatari
    // PENDING. Si torna in bozza con un messaggio leggibile per l'operatore.
    const startBulkOrRevert = async () => {
      try {
        return await this.startInadBulkCheck(campaign, recipients);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        this.logger.error(`Verifica INAD non avviata per la campagna ${campaignId}, torna in bozza: ${reason}`);
        await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.DRAFT });
        return null;
      }
    };
    const inadUnavailable = {
      launched: 0,
      campaignId,
      blocked: true,
      message: 'Verifica dei domicili digitali non avviata: INAD o Registro Imprese non raggiungibili. La campagna è tornata in bozza, riprova più tardi.',
    };
    if (inadCheckEnabled) {
      if (recipients.length < INAD_BULK_THRESHOLD) {
        const result = await this.runInadExtractLoop(campaign, recipients);
        if (result.quotaExceeded) {
          // Quota giornaliera INAD esaurita a metà loop: mai proseguire
          // l'invio senza protezione per i destinatari non ancora
          // controllati — stesso meccanismo differito del percorso bulk
          // (CHECKING_INAD, retry automatico via InadCheckSyncService).
          const bulk = await startBulkOrRevert();
          if (!bulk) return inadUnavailable;
          return { launched: bulk.launched, campaignId, signatureWarning, forcedUnsignedAttachments };
        }
        channelOverrides = result.channelOverrides;
        // I destinatari finiti in PENDING_REVIEW (PEC difforme da Registro
        // Imprese, mai auto-applicata) restano fuori da questo lancio — il
        // resto della campagna procede regolarmente, verranno accodati dal
        // resolve-endpoint quando l'operatore decide.
        if (result.pendingReviewIds.size > 0) {
          sendableRecipients = recipients.filter((r) => !result.pendingReviewIds.has(r.id));
        }
      } else {
        const bulk = await startBulkOrRevert();
        if (!bulk) return inadUnavailable;
        return { launched: bulk.launched, campaignId, signatureWarning, forcedUnsignedAttachments };
      }
    }

    const { launched } = await this.createAttemptsAndEnqueue(campaign, sendableRecipients, channelOverrides);
    return { launched, campaignId, signatureWarning, forcedUnsignedAttachments };
  }

  /**
   * SEND + CF/P.IVA + almeno un allegato identico (sha256) già notificato
   * negli ultimi 30 giorni → messaggio di blocco, altrimenti null. Bug reale:
   * lo stesso atto notificato 3 volte in 5 minuti alla stessa persona; poi
   * uno solo dei due allegati di un invio precedente. Nessun hash salvato:
   * prima si cercano gli invii SEND precedenti per CF, poi si calcolano gli
   * hash solo dei destinatari che ne hanno (i file SEND restano sul disco,
   * la retention non li cancella). Contano solo invii partiti davvero (non
   * test, non bozza, destinatario non fallito/annullato/saltato, notifica
   * non annullata/rifiutata da SEND).
   */
  private async checkDuplicateSendAttachments(campaign: Campaign): Promise<string | null> {
    if (campaign.channelType !== 'SEND') return null;
    const pending = await this.recipientRepo.find({
      where: { campaignId: campaign.id, status: RecipientStatus.PENDING },
      select: { id: true, codiceFiscale: true, extraData: true },
    });
    return this.findSendDuplicates(campaign, pending);
  }

  /** Nucleo del controllo doppio invio SEND, condiviso da lancio e reinvio (retryRecipient). */
  private async findSendDuplicates(
    campaign: Campaign,
    recipients: Array<Pick<Recipient, 'id' | 'codiceFiscale' | 'extraData'>>,
  ): Promise<string | null> {
    if (campaign.channelType !== 'SEND') return null;
    // Solo destinatari con almeno un allegato sul disco: senza file non c'è
    // nulla da confrontare, nemmeno la query.
    const dir = getUploadsDir(campaign.id);
    const slots = Math.max(resolveAttachmentsConfig(campaign.channelConfig).length, 1);
    recipients = recipients.filter((r) => Array.from({ length: slots }, (_, i) =>
      resolveCustomAttachmentFilename({ campaign, extraData: r.extraData } as unknown as Recipient, i),
    ).some((f) => !!f && fs.existsSync(join(dir, f))));
    if (recipients.length === 0) return null;
    const cfKey = (cf: string) => cf.trim().toUpperCase();
    const cfs = [...new Set(recipients.flatMap((r) => [r.codiceFiscale, cfKey(r.codiceFiscale)]))];
    const rows: Array<{ id: string; codice_fiscale: string; extra_data: Record<string, unknown>; campaign_id: string; campaign_name: string; channel_config: Record<string, unknown>; created_at: Date }> = await this.recipientRepo.query(
      `SELECT r.id, r.codice_fiscale, r.extra_data, r.campaign_id, r.created_at AT TIME ZONE 'UTC' AS created_at,
              c.name AS campaign_name, c.channel_config
         FROM recipients r
         JOIN campaigns c ON c.id = r.campaign_id
        WHERE r.codice_fiscale = ANY($1)
          AND r.campaign_id <> $2
          AND c.channel_type = 'SEND'
          AND c.is_test = false
          AND c.status <> 'draft'
          AND r.status NOT IN ('failed', 'cancelled', 'skipped')
          AND r.created_at > (now() AT TIME ZONE 'UTC') - make_interval(days => $3)
          -- Notifica annullata/rifiutata da SEND (o annullamento già chiesto
          -- dal dettaglio notifica): nulla di valido notificato, il reinvio
          -- corretto non è un doppione.
          AND NOT EXISTS (
            SELECT 1 FROM (
              SELECT a.send_status, a.response_payload FROM notification_attempts a
               WHERE a.recipient_id = r.id ORDER BY a.attempt_number DESC LIMIT 1
            ) last
             WHERE last.send_status IN ('CANCELLED', 'REFUSED')
                OR last.response_payload ? 'cancellationRequestedAt'
          )`,
      [cfs, campaign.id, DUPLICATE_ATTACHMENT_WINDOW_DAYS],
    );
    if (rows.length === 0) return null;

    // Hash solo dove serve: destinatari attuali con un invio precedente allo stesso CF.
    const previousCfs = new Set(rows.map((r) => cfKey(r.codice_fiscale)));
    const current = await this.hashRecipientAttachments(campaign, recipients.filter((r) => previousCfs.has(cfKey(r.codiceFiscale))));
    if (current.every((c) => c.hashes.length === 0)) return null;

    const previous: PreviousSend[] = [];
    const byCampaign = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byCampaign.get(row.campaign_id) ?? [];
      list.push(row);
      byCampaign.set(row.campaign_id, list);
    }
    for (const [campaignId, list] of byCampaign) {
      const prevCampaign = { id: campaignId, channelConfig: list[0].channel_config } as Campaign;
      const computed = await this.hashRecipientAttachments(
        prevCampaign,
        list.map((r) => ({ id: r.id, codiceFiscale: r.codice_fiscale, extraData: r.extra_data }) as Recipient),
      );
      computed.forEach((c, i) => {
        const row = list[i];
        previous.push({ codiceFiscale: row.codice_fiscale, hashes: c.hashes, campaignId, campaignName: row.campaign_name, createdAt: new Date(row.created_at) });
      });
    }

    const duplicates = findDuplicateSends(current, previous);
    return duplicates.length > 0 ? duplicateSendsMessage(duplicates) : null;
  }

  /**
   * Avviso pagoPA (creditorTaxId + noticeCode, stessa risoluzione di
   * SendDispatchService) già usato da un'altra notifica SEND o ripetuto tra
   * i destinatari da inviare → messaggio di blocco, altrimenti null (vedi
   * send-notice-duplicates.util.ts). Nessuna finestra temporale: SEND rifiuta
   * il doppione per sempre. Contano le righe partite o in coda (sent/queued)
   * di campagne SEND non di prova, esclusa la notifica annullata/rifiutata.
   */
  private async findSendNoticeDuplicates(
    campaign: Campaign,
    recipients: Array<Pick<Recipient, 'id' | 'codiceFiscale' | 'extraData'> & Partial<Recipient>>,
  ): Promise<string | null> {
    if (campaign.channelType !== 'SEND') return null;
    const paymentConfig = campaign.channelConfig?.['paymentConfig'] as PaymentConfig | undefined;
    if (!paymentConfig?.enabled) return null;
    const senderTaxId = (await this.settings.get<string>('send.senderTaxId')) || '';
    const notice = (r: Recipient, cfg: PaymentConfig): { creditorTaxId: string; noticeCode: string } | null => {
      const p = resolvePaymentData(r, cfg);
      return p?.noticeCode && p.amountCents != null ? { creditorTaxId: p.creditorTaxId || senderTaxId, noticeCode: p.noticeCode } : null;
    };
    const current: NoticeRow[] = recipients.flatMap((r) => {
      const n = notice(r as Recipient, paymentConfig);
      return n ? [{ id: r.id, codiceFiscale: r.codiceFiscale, ...n }] : [];
    });
    if (current.length === 0) return null;
    const rows: Array<{ codice_fiscale: string; full_name: string | null; email: string | null; pec: string | null; extra_data: Record<string, unknown>; campaign_name: string; channel_config: Record<string, unknown> }> = await this.recipientRepo.query(
      `SELECT r.codice_fiscale, r.full_name, r.email, r.pec, r.extra_data, c.name AS campaign_name, c.channel_config
         FROM recipients r
         JOIN campaigns c ON c.id = r.campaign_id
        WHERE c.channel_type = 'SEND'
          AND c.is_test = false
          AND c.channel_config->'paymentConfig'->>'enabled' = 'true'
          AND r.status IN ('sent', 'queued')
          AND r.id <> ALL($2::uuid[])
          AND EXISTS (
            SELECT 1 FROM jsonb_each_text(r.extra_data) kv
             WHERE lower(trim(kv.key)) = lower(trim(c.channel_config->'paymentConfig'->>'noticeNumberColumn'))
               AND regexp_replace(kv.value, '\\s', '', 'g') = ANY($1)
          )
          AND NOT EXISTS (
            SELECT 1 FROM (
              SELECT a.send_status, a.response_payload FROM notification_attempts a
               WHERE a.recipient_id = r.id ORDER BY a.attempt_number DESC LIMIT 1
            ) last
             WHERE last.send_status IN ('CANCELLED', 'REFUSED')
                OR last.response_payload ? 'cancellationRequestedAt'
          )`,
      [[...new Set(current.map((c) => c.noticeCode))], recipients.map((r) => r.id)],
    );
    const previous: PreviousNotice[] = rows.flatMap((row) => {
      const cfg = row.channel_config?.['paymentConfig'] as PaymentConfig | undefined;
      const n = cfg ? notice({ codiceFiscale: row.codice_fiscale, fullName: row.full_name, email: row.email, pec: row.pec, extraData: row.extra_data } as Recipient, cfg) : null;
      return n ? [{ ...n, campaignName: row.campaign_name }] : [];
    });
    const duplicates = findNoticeDuplicates(current, previous);
    return duplicates.length > 0 ? noticeDuplicatesMessage(duplicates) : null;
  }

  /**
   * sha256 di ogni allegato del destinatario (file mancante saltato, non
   * annulla gli altri). Hash per file in cache: un allegato comune a tutta
   * la campagna si legge una volta.
   */
  private async hashRecipientAttachments(
    campaign: Campaign,
    recipients: Array<Pick<Recipient, 'id' | 'codiceFiscale' | 'extraData'>>,
  ): Promise<Array<{ id: string; codiceFiscale: string; hashes: string[] }>> {
    const dir = getUploadsDir(campaign.id);
    const count = Math.max(resolveAttachmentsConfig(campaign.channelConfig).length, 1);
    const cache = new Map<string, string | null>();
    const out: Array<{ id: string; codiceFiscale: string; hashes: string[] }> = [];
    for (const r of recipients) {
      const hashes: string[] = [];
      for (let i = 0; i < count; i++) {
        const filename = resolveCustomAttachmentFilename({ campaign, extraData: r.extraData } as unknown as Recipient, i);
        if (!filename) continue;
        if (!cache.has(filename)) {
          const path = join(dir, filename);
          cache.set(filename, fs.existsSync(path) ? await hashFile(path) : null);
        }
        const h = cache.get(filename);
        if (h) hashes.push(h);
      }
      out.push({ id: r.id, codiceFiscale: r.codiceFiscale, hashes: uniqueHashes(hashes) });
    }
    return out;
  }

  /** Impostazioni → SEND: firma valida obbligatoria sugli allegati in ogni caso. */
  async isSendSignatureRequired(): Promise<boolean> {
    return (await this.settings.get<boolean>('send.requireSignedAttachments')) === true;
  }

  async launchTestSend(
    parentCampaignId: string,
    dto: TestSendDto,
    requester: CampaignRequester,
  ): Promise<{ attemptId: string; testCampaignId: string; blocked?: boolean; message?: string }> {
    const parent = await this.campaignRepo.findOneBy({ id: parentCampaignId });
    if (!parent) throw new NotFoundException(`Campaign ${parentCampaignId} not found`);
    this.assertOwnership(parent, requester);

    // Invio di prova solo dove c'è un testo da controllare e nessun costo per
    // notifica: Email, PEC, App IO. La Postalizzazione è ammessa solo con App IO
    // o con il controllo INAD attivi, e la prova arriva solo da lì: la
    // raccomandata non parte mai (vedi NotificationProcessor, campagne isTest).
    const isPostalTest = parent.channelType === 'POSTAL';
    const parentSingleMode = parent.channelConfig?.['wizSingleMode'] === true;
    const postalAppIo = isPostalTest && hasSecondaryAppIo(parent.channelConfig);
    const postalInad = isPostalTest && !parentSingleMode && (await this.settings.get<boolean>('inad.checkEnabled')) === true;
    if (!TEST_SEND_CHANNELS.includes(parent.channelType) && !postalAppIo && !postalInad) {
      throw new BadRequestException(
        `Invio di prova non disponibile per il canale ${parent.channelType}: è previsto per Email, PEC, App IO e per la Postalizzazione con App IO o controllo INAD attivi.`,
      );
    }

    let child = await this.campaignRepo.findOneBy({ parentCampaignId, isTest: true });
    if (!child) {
      const created = this.campaignRepo.create({
        name: `[TEST] ${parent.name}`,
        channelType: parent.channelType,
        channelConfig: parent.channelConfig,
        status: CampaignStatus.QUEUED,
        createdBy: parent.createdBy,
        // Il firmatario della madre deve poter leggere gli allegati del test.
        signerUsername: parent.signerUsername ?? null,
        isTest: true,
        parentCampaignId,
      });
      child = await this.campaignRepo.save(created);
    } else {
      // _QueryDeepPartialEntity non gestisce bene un index signature generico
      // (Record<string, unknown>) su colonna jsonb: cast al tipo del parametro di update.
      await this.campaignRepo.update({ id: child.id }, { channelConfig: parent.channelConfig } as Parameters<Repository<Campaign>['update']>[1]);
      child = { ...child, channelConfig: parent.channelConfig };
    }

    // Copia fisica isolata: la campagna test non deve mai riferire i file
    // della madre, altrimenti la sua retention/cancellazione rischierebbe
    // di cancellare allegati ancora necessari alla bozza madre non lanciata.
    const parentDir = getUploadsDir(parentCampaignId);
    const childDir = getUploadsDir(child.id);
    if (fs.existsSync(parentDir)) {
      fs.rmSync(childDir, { recursive: true, force: true });
      fs.mkdirSync(childDir, { recursive: true });
      fs.cpSync(parentDir, childDir, { recursive: true });
    }

    // Il destinatario di prova va creato PRIMA del controllo allegati:
    // findMissingAttachments() pesca solo i recipient PENDING della campagna
    // figlia — al primo invio di prova non ce n'è ancora nessuno (il check
    // sarebbe sempre no-op), ai successivi l'unico eventuale PENDING è
    // proprio quello appena creato (i precedenti sono già QUEUED dopo
    // createAttemptsAndEnqueue). Creandolo prima, il check valida
    // esattamente il file atteso per QUESTO CF di test.
    const recipient = this.recipientRepo.create({
      campaignId: child.id,
      codiceFiscale: dto.codiceFiscale,
      email: dto.email ?? null,
      pec: dto.pec ?? null,
      fullName: dto.extraData['full_name'] ?? null,
      extraData: dto.extraData,
      status: RecipientStatus.PENDING,
    });
    const savedRecipient = await this.recipientRepo.save(recipient);

    const attachmentsBlock = await this.checkAttachmentsBlocking(child);
    if (attachmentsBlock) {
      // Elimina il recipient appena creato: coerente col pattern di `launch()`
      // (che riporta la campagna a DRAFT su blocco) — nessuna riga PENDING
      // orfana che non verrà mai processata, la campagna figlia resta pulita
      // per un successivo tentativo di test-send.
      await this.recipientRepo.delete({ id: savedRecipient.id });
      return { attemptId: '', testCampaignId: child.id, ...attachmentsBlock };
    }

    // Stessa logica INAD del lancio reale (launch()): il test deve rispecchiare
    // esattamente cosa succederebbe al destinatario nella campagna vera, non un
    // percorso semplificato — altrimenti un test "riuscito" mostra un canale
    // (es. POSTAL) che nella campagna reale verrebbe dirottato a PEC da INAD.
    // Un solo destinatario di prova: mai sopra INAD_BULK_THRESHOLD, nessun ramo
    // bulk-batch da gestire qui.
    const isWizSingleMode = child.channelConfig?.['wizSingleMode'] === true;
    const inadCheckEnabled =
      !isWizSingleMode &&
      (await this.settings.get<boolean>('inad.checkEnabled'));
    // blockPecReview=false: un invio di prova è un singolo destinatario
    // sintetico, non deve restare bloccato in PENDING_REVIEW in attesa di
    // una decisione operatore (quel pannello esiste solo per campagne reali).
    const channelOverrides = inadCheckEnabled
      ? (await this.runInadExtractLoop(child, [{ id: savedRecipient.id }], false)).channelOverrides
      : undefined;

    // Postalizzazione senza App IO: la prova ha senso solo se INAD dirotta il
    // CF di prova su PEC. Altrimenti non c'è niente da inviare (la raccomandata
    // non parte mai): si blocca subito invece di creare un tentativo fallito.
    if (isPostalTest && !postalAppIo && channelOverrides?.get(savedRecipient.id) !== 'PEC') {
      await this.recipientRepo.delete({ id: savedRecipient.id });
      return {
        attemptId: '',
        testCampaignId: child.id,
        blocked: true,
        message: 'Il Codice Fiscale di prova non ha un domicilio digitale su INAD: la prova sulla Postalizzazione non spedisce la raccomandata, arriva solo via PEC (INAD) o App IO. Usa un Codice Fiscale con domicilio digitale.',
      };
    }

    const { launched } = await this.createAttemptsAndEnqueue(child, [{ id: savedRecipient.id }], channelOverrides);
    if (launched === 0) {
      throw new BadRequestException('Invio di prova non accodato');
    }

    const attempt = await this.attemptRepo.findOne({
      where: { recipientId: savedRecipient.id },
      order: { createdAt: 'DESC' },
    });

    return { attemptId: attempt!.id, testCampaignId: child.id };
  }

  /**
   * Check "dirottamento domicilio digitale" per campagne piccole (< INAD_BULK_THRESHOLD,
   * sincrono nella richiesta di lancio): un CF persona fisica (16 char) passa
   * da INAD, una Partita IVA (11 cifre, isPartitaIva) da Registro Imprese —
   * mai la stessa fonte per entrambi, stesso smistamento già in uso in
   * DomicilioService.cercaDomicilio(). Registro Imprese non ha un limite
   * giornaliero condiviso noto come INAD /extract, ma stessa CONCURRENCY per
   * restare comunque sotto il rate-limiter reale (5/sec, vedi
   * RegistroImpreseVerifyProcessor) anche in caso di verifica massiva
   * concorrente dall'ad-hoc "Verifica INAD Massiva".
   */
  /**
   * `blockPecReview` (default true) gate solo per campagne PEC su PIVA con
   * `diverted`: non sovrascrive `recipient.pec`, mette il destinatario in
   * PENDING_REVIEW (invio bloccato finché l'operatore non decide, vedi
   * resolvePecReview) invece di applicare in automatico la PEC trovata da
   * Registro Imprese — a differenza di INAD (persona fisica) e dello
   * switch-canale EMAIL/POSTAL/APP_IO→PEC, sempre auto-applicati. Disattivato
   * per l'invio di prova (`launchTestSend`): un singolo destinatario
   * sintetico non deve restare bloccato in attesa di revisione operatore.
   */
  private async runInadExtractLoop(
    campaign: Campaign,
    recipients: Array<{ id: string }>,
    blockPecReview = true,
  ): Promise<{ channelOverrides: Map<string, NotificationChannel>; pendingReviewIds: Set<string>; quotaExceeded: boolean }> {
    const fullRecipients = await this.recipientRepo.find({
      where: { id: In(recipients.map((r) => r.id)) },
      select: { id: true, codiceFiscale: true, pec: true, email: true },
    });
    const channelOverrides = new Map<string, NotificationChannel>();
    const pendingReviewIds = new Set<string>();
    let quotaExceeded = false;
    const CONCURRENCY = 5;
    for (let i = 0; i < fullRecipients.length; i += CONCURRENCY) {
      if (quotaExceeded) break;
      const batch = fullRecipients.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (recipient) => {
          if (!recipient.codiceFiscale) return;
          const originalAddress = campaign.channelType === 'PEC' ? recipient.pec : recipient.email;
          let found: boolean;
          let digitalAddress: string | null;
          let isPiva = false;
          if (isPartitaIva(recipient.codiceFiscale)) {
            isPiva = true;
            try {
              const result = await this.registroImpreseService.dettaglioImpresa(recipient.codiceFiscale);
              found = result.found;
              digitalAddress = found ? result.pec ?? null : null;
            } catch (err) {
              this.logger.warn(`Check Registro Imprese fallito per destinatario ${recipient.id} (PIVA ${recipient.codiceFiscale}): ${err instanceof Error ? err.message : err}`);
              return;
            }
          } else {
            let result: Awaited<ReturnType<InadService['extractDigitalAddress']>>;
            try {
              result = await this.inadService.extractDigitalAddress(recipient.codiceFiscale);
            } catch (err) {
              if (err instanceof InadQuotaExceededError) {
                // Quota giornaliera esaurita: non ha senso continuare a
                // chiamare INAD per gli altri destinatari (falliranno tutti
                // identicamente) — il chiamante (launch()) converte l'intero
                // lancio nel percorso bulk differito invece di proseguire
                // senza protezione.
                quotaExceeded = true;
                return;
              }
              this.logger.warn(`Check INAD fallito per destinatario ${recipient.id} (CF ${recipient.codiceFiscale}): ${err instanceof Error ? err.message : err}`);
              return;
            }
            digitalAddress = result.found ? resolveInadDigitalAddress(result.data?.digitalAddress) : null;
            found = digitalAddress !== null;
          }
          // Per PIVA (Registro Imprese) found=true significa solo "impresa
          // trovata", MAI "ha una PEC" — result.pec può essere null anche a
          // impresa trovata (es. ditta individuale, PEC non censita). Senza
          // !!digitalAddress, un'impresa trovata-senza-PEC forzava comunque
          // il canale a PEC (digitalAddress=null !== recipient.pec) — invio
          // fallito "Recipient non ha indirizzo PEC" (bug reale, campagna
          // EMAIL). Per INAD (persona fisica) found già implica un indirizzo
          // non vuoto, questa guardia è ridondante ma innocua.
          // samePecAddress: le fonti differiscono spesso solo per maiuscole (CSV in maiuscolo,
          // Registro Imprese in minuscolo) — non è una PEC diversa.
          const diverted = found && !!digitalAddress && !samePecAddress(digitalAddress, recipient.pec);
          const needsReview = blockPecReview && diverted && isPiva && campaign.channelType === 'PEC';
          await this.recipientRepo.update(
            { id: recipient.id },
            {
              inadCheck: {
                found,
                diverted,
                originalChannel: campaign.channelType,
                originalAddress,
                foundAddress: needsReview ? digitalAddress : undefined,
                checkedAt: new Date().toISOString(),
              },
              ...(needsReview ? { status: RecipientStatus.PENDING_REVIEW } : diverted ? { pec: digitalAddress } : {}),
            },
          );
          if (needsReview) {
            pendingReviewIds.add(recipient.id);
          } else if (diverted) {
            channelOverrides.set(recipient.id, 'PEC');
          }
        }),
      );
    }
    return { channelOverrides, pendingReviewIds, quotaExceeded };
  }

  /**
   * Percorso async (>= INAD_BULK_THRESHOLD): CF persona fisica va sui batch
   * bulk propri di INAD (startBulkExtraction, polling via InadCheckSyncService
   * su getBulkState), Partite IVA vanno sulla coda BullMQ registro-imprese-verify
   * (job VERIFY_PIVA_CAMPAIGN_JOB_NAME, un job per destinatario — Registro
   * Imprese non ha un meccanismo bulk-batch proprio come INAD, solo query
   * singola con rate-limiter 5/sec). Entrambi i meccanismi convergono sulla
   * stessa campagna in CHECKING_INAD; InadCheckSyncService attende il
   * completamento di ENTRAMBI prima di chiamare finalizeInadCheck().
   */
  private async startInadBulkCheck(
    campaign: Campaign,
    recipients: Array<{ id: string }>,
  ): Promise<{ launched: number }> {
    const fullRecipients = await this.recipientRepo.find({
      where: { id: In(recipients.map((r) => r.id)) },
      select: { id: true, codiceFiscale: true, pec: true, email: true },
    });
    const cfRecipients = fullRecipients.filter((r) => r.codiceFiscale && !isPartitaIva(r.codiceFiscale));
    const pivaRecipients = fullRecipients.filter((r) => r.codiceFiscale && isPartitaIva(r.codiceFiscale));

    const BATCH = 1000;
    const batches: Array<{ id: string | null; recipientIds: string[]; done: boolean }> = [];
    // Quota giornaliera INAD esaurita: al primo 401 di questo tipo, tutti i
    // chunk restanti (compreso quello corrente) vengono marcati "non ancora
    // sottomessi" (id: null) invece di far fallire l'intero launch() — verranno
    // sottomessi da InadCheckSyncService al prossimo tick cron, quando la
    // quota si sarà liberata. Un'altra causa di errore (config PDND rotta,
    // rete giù) resta bloccante come oggi.
    let quotaExceeded = false;
    for (let i = 0; i < cfRecipients.length; i += BATCH) {
      const chunk = cfRecipients.slice(i, i + BATCH);
      if (quotaExceeded) {
        batches.push({ id: null, recipientIds: chunk.map((r) => r.id), done: false });
        continue;
      }
      try {
        const { id } = await this.inadService.startBulkExtraction(
          chunk.map((r) => r.codiceFiscale!),
          `comunicapa-campagna-${campaign.id}`,
        );
        batches.push({ id, recipientIds: chunk.map((r) => r.id), done: false });
      } catch (err) {
        if (!(err instanceof InadQuotaExceededError)) throw err;
        quotaExceeded = true;
        batches.push({ id: null, recipientIds: chunk.map((r) => r.id), done: false });
      }
    }

    for (const recipient of pivaRecipients) {
      const originalAddress = campaign.channelType === 'PEC' ? recipient.pec : recipient.email;
      await this.registroImpreseVerifyQueue.enqueueCampaignVerify(
        campaign.id,
        recipient.id,
        recipient.codiceFiscale!,
        campaign.channelType,
        originalAddress,
        recipient.pec,
      );
    }
    const pivaRecipientIds = pivaRecipients.map((r) => r.id);

    if (batches.length === 0 && pivaRecipientIds.length === 0) {
      // Nessun destinatario ha un CF/PIVA valorizzato (caso valido per EMAIL): non
      // c'è nulla da controllare. Entrare comunque in CHECKING_INAD
      // bloccherebbe la campagna per sempre — il demone (InadCheckSyncService)
      // salta le campagne senza batch/PIVA pendenti, quindi finalizeInadCheck
      // non verrebbe mai chiamato automaticamente. Procedi come se il check
      // fosse disabilitato per questa campagna.
      return this.createAttemptsAndEnqueue(campaign, recipients);
    }

    campaign.status = CampaignStatus.CHECKING_INAD;
    campaign.channelConfig = {
      ...campaign.channelConfig,
      inadCheck: { mechanism: 'bulk', batches, pivaRecipientIds, requestedAt: new Date().toISOString() },
    };
    await this.campaignRepo.save(campaign);
    return { launched: 0 };
  }

  /**
   * Applica i risultati di un check INAD bulk (Task 6) a una campagna in
   * CHECKING_INAD. Il chiamante (demone Task 8) deve aver già verificato che
   * i batch passati siano DISPONIBILE prima di invocare questo metodo — qui
   * si assume che `getBulkResult` per ogni batch non ancora `done` ritorni
   * risultati pronti. Riusa lo stesso audit `recipient.inadCheck` e la stessa
   * logica di override verso PEC di `runInadExtractLoop` (Task 5) — vedi
   * commento lì per il razionale found/address-diff.
   */
  async finalizeInadCheck(campaignId: string): Promise<void> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign || campaign.status !== CampaignStatus.CHECKING_INAD) return;

    const inadCheck = campaign.channelConfig?.['inadCheck'] as
      | { mechanism: 'bulk'; batches: Array<{ id: string | null; recipientIds: string[]; done: boolean }>; pivaRecipientIds?: string[]; requestedAt: string }
      | undefined;
    if (!inadCheck) return;
    const pivaRecipientIds = inadCheck.pivaRecipientIds ?? [];

    const pendingBatches = inadCheck.batches.filter((b) => !b.done);

    // Self-difesa: il chiamante "canonico" (demone Task 8) verifica già lo
    // stato DISPONIBILE prima di invocare questo metodo, ma il retry
    // manuale (`campaigns.controller.ts` `retryInadCheck`) chiama
    // finalizeInadCheck direttamente senza alcun pre-check — se un batch
    // non è ancora pronto, getBulkResult probabilmente lancia (4xx/dati
    // incompleti), che diventerebbe una pagina HTML illeggibile dietro il
    // reverse proxy di produzione. Fase 1: verifica lo stato di TUTTI i
    // batch pending PRIMA di processarne uno — se anche un solo batch non è
    // ancora pronto, abortisci senza alcun side-effect (niente getBulkResult,
    // niente scritture su recipient/batch/campagna). In caso contrario un
    // batch già pronto verrebbe processato e marcato `done` senza che il
    // save che persiste quel flag venga mai raggiunto (return anticipato su
    // un batch successivo non pronto), causando riprocessamenti ridondanti
    // ad ogni chiamata successiva. Stessa difesa per i job PIVA (Registro
    // Imprese): se anche uno solo non è ancora 'completed'/'failed', abortisci.
    for (const batch of pendingBatches) {
      // Batch non ancora sottomesso a INAD (quota giornaliera esaurita al
      // lancio/al retry precedente) — trattato come "non pronto", stesso
      // abort dei batch IN_ELABORAZIONE: nessun getBulkState(null).
      if (!batch.id) {
        return;
      }
      const state = await this.inadService.getBulkState(batch.id);
      if (state !== 'DISPONIBILE') {
        return;
      }
    }
    for (const recipientId of pivaRecipientIds) {
      const done = await this.registroImpreseVerifyQueue.isCampaignJobDone(campaignId, recipientId);
      if (!done) return;
    }

    // Fase 2: tutti i batch pending sono DISPONIBILE — procedi a processarli.
    // batch.id è garantito non-null qui: la Fase 1 sopra ha già abortito
    // (return) se anche un solo batch pending aveva id null.
    for (const batch of pendingBatches) {
      const result = await this.inadService.getBulkResult(batch.id!);
      const resultByCf = new Map(result.map((r) => [r.codiceFiscale, r]));
      const batchRecipients = await this.recipientRepo.find({
        where: { id: In(batch.recipientIds) },
        select: { id: true, codiceFiscale: true, pec: true, email: true },
      });
      for (const recipient of batchRecipients) {
        const match = recipient.codiceFiscale ? resultByCf.get(recipient.codiceFiscale) : undefined;
        const found = !!match?.digitalAddress?.length;
        const inadAddress = found ? match!.digitalAddress![0].digitalAddress : null;
        const diverted = found && !samePecAddress(inadAddress, recipient.pec);
        await this.recipientRepo.update(
          { id: recipient.id },
          {
            inadCheck: {
              found,
              diverted,
              originalChannel: campaign.channelType,
              originalAddress: campaign.channelType === 'PEC' ? recipient.pec : recipient.email,
              checkedAt: new Date().toISOString(),
            },
            ...(diverted ? { pec: inadAddress } : {}),
          },
        );
      }
      batch.done = true;
    }

    campaign.channelConfig = { ...campaign.channelConfig, inadCheck };
    await this.campaignRepo.save(campaign);

    if (inadCheck.batches.every((b) => b.done)) {
      // Guardia atomica: solo il chiamante che riesce a far avanzare lo stato
      // CHECKING_INAD -> QUEUED procede a creare gli attempt. Previene doppie
      // invocazioni concorrenti (es. cron overlap + retry manuale) dal creare
      // entrambe NotificationAttempt duplicati per gli stessi destinatari —
      // stesso idioma di `launch()`.
      const finalizeResult = await this.campaignRepo
        .createQueryBuilder()
        .update()
        .set({ status: CampaignStatus.QUEUED })
        .where('id = :id AND status = :checking', { id: campaignId, checking: CampaignStatus.CHECKING_INAD })
        .execute();

      if (finalizeResult.affected === 0) {
        // Un'altra invocazione concorrente ha già vinto la transizione: non
        // ricreare gli attempt.
        return;
      }

      const overriddenRecipients = await this.recipientRepo.find({
        where: { id: In([...inadCheck.batches.flatMap((b) => b.recipientIds), ...pivaRecipientIds]), status: RecipientStatus.PENDING },
        select: { id: true, pec: true, inadCheck: true },
      });
      const channelOverrides = new Map<string, NotificationChannel>();
      for (const r of overriddenRecipients) {
        if (r.inadCheck?.diverted && campaign.channelType !== 'PEC') {
          channelOverrides.set(r.id, 'PEC');
        }
      }
      const allRecipients = await this.recipientRepo.find({
        where: { campaignId: campaign.id, status: RecipientStatus.PENDING },
        select: { id: true },
      });
      await this.createAttemptsAndEnqueue(campaign, allRecipients, channelOverrides);
    }
  }

  async getInadCheckStatus(campaignId: string): Promise<{
    requestedAt: string | null;
    totalBatches: number;
    completedBatches: number;
    batches: Array<{
      id: string;
      recipientCount: number;
      done: boolean;
      state: string | null;
      error: string | null;
    }>;
    pivaTotal: number;
    pivaCompleted: number;
  }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const inadCheck = campaign.channelConfig?.['inadCheck'] as
      | { mechanism: 'bulk'; batches: Array<{ id: string; recipientIds: string[]; done: boolean }>; pivaRecipientIds?: string[]; requestedAt?: string }
      | undefined;

    if (!inadCheck || !Array.isArray(inadCheck.batches)) {
      return { requestedAt: null, totalBatches: 0, completedBatches: 0, batches: [], pivaTotal: 0, pivaCompleted: 0 };
    }
    const pivaRecipientIds = inadCheck.pivaRecipientIds ?? [];
    const pivaCompleted = (
      await Promise.all(pivaRecipientIds.map((id) => this.registroImpreseVerifyQueue.isCampaignJobDone(campaignId, id)))
    ).filter(Boolean).length;

    const batchStatuses = await Promise.all(
      inadCheck.batches.map(async (b) => {
        let state: string | null = null;
        let error: string | null = null;
        if (b.done) {
          state = 'DISPONIBILE';
        } else {
          try {
            state = await this.inadService.getBulkState(b.id);
          } catch (err) {
            error = err instanceof Error ? err.message : String(err);
          }
        }
        return {
          id: b.id,
          recipientCount: b.recipientIds?.length ?? 0,
          done: b.done,
          state,
          error,
        };
      }),
    );

    const completedBatches = batchStatuses.filter((b) => b.done || b.state === 'DISPONIBILE').length;

    return {
      requestedAt: inadCheck.requestedAt ?? null,
      totalBatches: inadCheck.batches.length,
      completedBatches,
      batches: batchStatuses,
      pivaTotal: pivaRecipientIds.length,
      pivaCompleted,
    };
  }

  private async createAttemptsAndEnqueue(
    campaign: Campaign,
    recipients: Array<{ id: string }>,
    channelOverrides?: Map<string, NotificationChannel>,
  ): Promise<{ launched: number }> {
    if (recipients.length === 0) return { launched: 0 };

    // Bulk insert NotificationAttempts in chunks di 500
    const CHUNK = 500;
    const attemptIds: string[] = [];
    for (let i = 0; i < recipients.length; i += CHUNK) {
      const chunk = recipients.slice(i, i + CHUNK);
      const result = await this.attemptRepo
        .createQueryBuilder()
        .insert()
        .into(NotificationAttempt)
        .values(
          chunk.map((r) => ({
            recipientId: r.id,
            channelType: channelOverrides?.get(r.id) ?? campaign.channelType,
            status: AttemptStatus.QUEUED,
          })),
        )
        .returning('id')
        .execute();
      attemptIds.push(...(result.raw as Array<{ id: string }>).map((row) => row.id));
    }

    // Accoda job BullMQ in bulk (chunk di 1000 per evitare payload Redis troppo
    // grandi). SEND non ha una propria coda di invio (SendDispatchService resta
    // poll-based, vedi pipeline-demoni-send-design) ma la protocollazione
    // (sempre richiesta per SEND, enforced sopra) sì: motore dedicato con
    // coda/UI/log come gli altri canali.
    const JOB_CHUNK = 1000;
    // La protocollazione è channel-agnostica (sempre richiesta per SEND, o
    // via channelConfig.protocolla) — vale per l'intera campagna, mai
    // sovrascritta da un dirottamento per singolo destinatario. Fuori da
    // quel caso, la coda va calcolata PER DESTINATARIO: un dirottamento INAD
    // (es. campagna POSTAL → attempt.channelType PEC) deve accodare sulla
    // coda PEC, mai restare sulla coda POSTAL del canale di campagna — bug
    // reale: PEC dirottate finivano nella coda POSTAL, bloccate dietro un
    // GlobalCom fermo insieme ai destinatari POSTAL veri (stesso motore,
    // stessa concurrency, nessun rapporto con la coda PEC reale).
    const needsProtocollazione = campaign.channelType === 'SEND' || campaign.channelConfig?.['protocolla'] === true;
    const engineFor = (recipientId: string): EngineName =>
      needsProtocollazione ? 'PROTOCOLLAZIONE' : ((channelOverrides?.get(recipientId) ?? campaign.channelType) as EngineName);
    for (let i = 0; i < recipients.length; i += JOB_CHUNK) {
      const chunk = recipients.slice(i, i + JOB_CHUNK);
      const byEngine = new Map<EngineName, Array<{ name: string; data: NotificationJobData; opts: { jobId: string } }>>();
      chunk.forEach((r, idx) => {
        const engine = engineFor(r.id);
        const job = {
          name: NOTIFICATION_JOB_SEND,
          data: {
            campaignId: campaign.id,
            recipientId: r.id,
            attemptId: attemptIds[i + idx],
            channel: channelOverrides?.get(r.id) ?? campaign.channelType,
          },
          opts: { jobId: attemptIds[i + idx] },
        };
        const bucket = byEngine.get(engine);
        if (bucket) bucket.push(job);
        else byEngine.set(engine, [job]);
      });
      for (const [engine, jobs] of byEngine) {
        await this.notificationQueues.addBulk(engine, jobs);
      }
    }

    // Scoped ai SOLI recipients passati qui, mai all'intera campagna: se
    // esistono altri destinatari ancora PENDING per motivi indipendenti
    // (es. PENDING_REVIEW risolto singolarmente via resolvePecReview,
    // chiamata con un solo destinatario) un WHERE su tutta la campagna li
    // flipperebbe a QUEUED senza mai aver creato un attempt/job per loro —
    // bug reale: destinatari "fantasma" QUEUED senza invio reale in corso.
    await this.recipientRepo.update(
      { id: In(recipients.map((r) => r.id)), status: RecipientStatus.PENDING },
      { status: RecipientStatus.QUEUED },
    );

    return { launched: recipients.length };
  }

  // Firmatario indicato (solo SEND in bozza): dà accesso a bozza, allegati e
  // invii di prova. Propagato ai figli di test già esistenti, altrimenti il
  // firmatario nominato dopo un invio di prova non li vedrebbe.
  async setSigner(
    id: string,
    signerUsername: string | null,
    requester: CampaignRequester,
  ): Promise<{ previous: string | null; signerUsername: string | null }> {
    const campaign = await this.campaignRepo.findOneBy({ id });
    if (!campaign) throw new NotFoundException(`Campaign ${id} not found`);
    this.assertOwnership(campaign, requester);
    if (campaign.channelType !== 'SEND' || campaign.status !== CampaignStatus.DRAFT) {
      throw new BadRequestException('Il firmatario si indica solo per campagne SEND in bozza');
    }
    if (this.remoteSignJobRepo && await this.remoteSignJobRepo.exists({
      where: { campaignId: id, status: In([RemoteSignJobStatus.QUEUED, RemoteSignJobStatus.PROCESSING]) },
    })) {
      throw new BadRequestException('Firma remota in corso: attendi la fine prima di cambiare firmatario');
    }
    if (signerUsername !== null) {
      if (!this.operatorDirectory || !(await this.operatorDirectory.exists(signerUsername))) {
        throw new BadRequestException('Firmatario sconosciuto: scegli un operatore presente in elenco');
      }
    }
    const previous = campaign.signerUsername ?? null;
    await this.campaignRepo.update({ id }, { signerUsername });
    await this.campaignRepo.update({ parentCampaignId: id, isTest: true }, { signerUsername });
    return { previous, signerUsername };
  }

  async cancel(campaignId: string, requester: CampaignRequester): Promise<{ cancelled: number; campaignId: string }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    this.assertOwnership(campaign, requester);
    if (
      campaign.status !== CampaignStatus.QUEUED &&
      campaign.status !== CampaignStatus.CHECKING_INAD &&
      campaign.status !== CampaignStatus.RUNNING
    ) {
      throw new BadRequestException('Solo campagne in corso o in verifica INAD possono essere annullate');
    }

    // PENDING_REVIEW: PEC in attesa di decisione, nessun attempt/job creato —
    // annullata come i PENDING, altrimenti resterebbe "da verificare" in una
    // campagna annullata.
    const cancelableRecipients = await this.recipientRepo.find({
      where: { campaignId, status: In([RecipientStatus.QUEUED, RecipientStatus.PENDING, RecipientStatus.PENDING_REVIEW]) },
      select: { id: true, extraData: true, status: true },
    });
    const cancelableById = new Map(cancelableRecipients.map((r) => [r.id, r]));

    let cancelled = 0;
    if (cancelableRecipients.length > 0) {
      const withoutJob = (r: { status: RecipientStatus }) =>
        r.status === RecipientStatus.PENDING || r.status === RecipientStatus.PENDING_REVIEW;
      const queuedRecipients = cancelableRecipients.filter((r) => !withoutJob(r));
      const pendingRecipients = cancelableRecipients.filter(withoutJob);

      let removedRecipientIds: string[] = [];

      if (queuedRecipients.length > 0) {
        const queuedRecipientIds = queuedRecipients.map((r) => r.id);
        const liveAttempts = await this.attemptRepo.find({
          where: { recipientId: In(queuedRecipientIds), status: AttemptStatus.QUEUED },
        });

        if (campaign.channelType === 'SEND') {
          const candidateAttemptIds = liveAttempts.map((a) => a.id);
          if (candidateAttemptIds.length > 0) {
            const recipientByAttemptId = new Map(liveAttempts.map((a) => [a.id, a.recipientId]));
            const updateResult = await this.attemptRepo
              .createQueryBuilder()
              .update(NotificationAttempt)
              .set({ status: AttemptStatus.CANCELLED })
              .where('id IN (:...ids) AND status = :status', {
                ids: candidateAttemptIds,
                status: AttemptStatus.QUEUED,
              })
              .returning('id')
              .execute();
            const removedAttemptIds = (updateResult.raw as Array<{ id: string }>).map((row) => row.id);
            const queuedCancelledRecipientIds = removedAttemptIds.map((id) => recipientByAttemptId.get(id)!);
            removedRecipientIds.push(...queuedCancelledRecipientIds);

            for (const removedId of removedAttemptIds) {
              try {
                const job = await this.notificationQueues.getJob('PROTOCOLLAZIONE', removedId);
                if (job) await job.remove();
              } catch (err) {
                this.logger.warn(`Job protocollazione ${removedId} non rimosso: ${err instanceof Error ? err.message : err}`);
              }
            }
          }
        } else {
          const removedAttemptIds: string[] = [];
          for (const attempt of liveAttempts) {
            const job = await this.notificationQueues.getJob(
              campaign.channelType as Exclude<typeof campaign.channelType, 'SEND'>,
              attempt.id,
            );
            if (!job) continue;
            try {
              await job.remove();
              removedAttemptIds.push(attempt.id);
              removedRecipientIds.push(attempt.recipientId);
            } catch (err) {
              this.logger.warn(
                `Job ${attempt.id} non rimosso (probabilmente in elaborazione): ${err instanceof Error ? err.message : err}`,
              );
            }
          }
          if (removedAttemptIds.length > 0) {
            await this.attemptRepo.update({ id: In(removedAttemptIds) }, { status: AttemptStatus.CANCELLED });
          }
        }
      }

      if (pendingRecipients.length > 0) {
        const pendingIds = pendingRecipients.map((r) => r.id);
        removedRecipientIds.push(...pendingIds);
      }

      // Deduplica gli ID per sicurezza
      removedRecipientIds = Array.from(new Set(removedRecipientIds));

      if (removedRecipientIds.length > 0) {
        await this.recipientRepo.update({ id: In(removedRecipientIds) }, { status: RecipientStatus.CANCELLED });

        // Il destinatario cancellato non riceverà mai la notifica: l'allegato
        // personalizzato non serve più (non c'è download da servire), elimina
        // subito invece di aspettare la scadenza retention.
        const attachmentsConfig = resolveAttachmentsConfig(campaign.channelConfig);
        const totalSlots = Math.max(attachmentsConfig.length, 1);
        const dir = getUploadsDir(campaignId);
        for (const recipientId of removedRecipientIds) {
          const recipient = cancelableById.get(recipientId);
          if (!recipient) continue;
          for (let index = 0; index < totalSlots; index++) {
            const filename = resolveCustomAttachmentFilename(
              { campaign, extraData: recipient.extraData } as unknown as Recipient,
              index,
            );
            if (!filename) continue;
            try {
              await unlink(join(dir, filename));
            } catch {
              this.logger.warn(`Allegato già assente o non eliminabile: ${filename}`);
            }
          }
        }
        await this.recipientRepo.update({ id: In(removedRecipientIds) }, { attachmentDeletedAt: new Date() });
      }
      cancelled = removedRecipientIds.length;
    }

    await this.campaignRepo
      .createQueryBuilder()
      .update()
      .set({ status: CampaignStatus.CANCELLED, completedAt: new Date() })
      .where('id = :id AND status IN (:...statuses)', {
        id: campaignId,
        statuses: [CampaignStatus.QUEUED, CampaignStatus.CHECKING_INAD, CampaignStatus.RUNNING],
      })
      .execute();

    return { cancelled, campaignId };
  }

  /**
   * Sblocco manuale (Task 9, bottone "Salta verifica") per una campagna
   * bloccata in CHECKING_INAD — lancia con i canali ORIGINALI di campagna,
   * nessun override PEC (a differenza di `finalizeInadCheck`, qui il check
   * INAD non viene mai completato). Usa la stessa guardia atomica di
   * `finalizeInadCheck` (Task 6) sulla transizione CHECKING_INAD -> QUEUED
   * per restare sicuro anche in caso di race con `finalizeInadCheck` o con
   * un'altra chiamata concorrente a `skipInadCheck` sulla stessa campagna.
   */
  async skipInadCheck(campaignId: string): Promise<{ launched: number; campaignId: string }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    if (campaign.status !== CampaignStatus.CHECKING_INAD) {
      throw new BadRequestException('Solo le campagne in verifica INAD possono saltare il controllo');
    }

    const skipResult = await this.campaignRepo
      .createQueryBuilder()
      .update()
      .set({ status: CampaignStatus.QUEUED })
      .where('id = :id AND status = :checking', { id: campaignId, checking: CampaignStatus.CHECKING_INAD })
      .execute();

    if (skipResult.affected === 0) {
      // Un'altra invocazione concorrente ha già vinto la transizione (es.
      // finalizeInadCheck o un altro skipInadCheck): non ricreare gli attempt.
      return { launched: 0, campaignId };
    }

    const recipients = await this.recipientRepo.find({
      where: { campaignId, status: RecipientStatus.PENDING },
      select: { id: true },
    });
    const { launched } = await this.createAttemptsAndEnqueue(campaign, recipients);
    campaign.status = CampaignStatus.QUEUED;
    await this.campaignRepo.save(campaign);
    return { launched, campaignId };
  }

  async getStats(campaignId: string): Promise<CampaignStatsDto> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipients = await this.recipientRepo.find({
      where: { campaignId },
      select: { downloadCount: true, lastDownloadedAt: true },
    });

    const totalDownloaded = recipients.filter((r) => r.downloadCount > 0).length;
    const lastDownloadAt = recipients.reduce<Date | null>((latest, r) => {
      if (!r.lastDownloadedAt) return latest;
      if (!latest || r.lastDownloadedAt > latest) return r.lastDownloadedAt;
      return latest;
    }, null);

    return {
      campaignId,
      totalRecipients: campaign.totalRecipients,
      totalSent: campaign.sentCount,
      totalDownloaded,
      downloadPercentage: campaign.totalRecipients > 0
        ? Math.round((totalDownloaded / campaign.totalRecipients) * 100)
        : 0,
      lastDownloadAt,
    };
  }

  /**
   * Breakdown per canale/co-consegna App IO. Ritorna null se la campagna non
   * ha co-consegna configurata (nessuna sezione da mostrare). Il segnale App IO
   * NON vive solo sul primo tentativo: retryRecipient() crea un nuovo attempt
   * con un nuovo jobId per ogni retry (es. correzione indirizzo POSTAL), e
   * job.attemptsMade riparte da 0 su quel job — la co-delivery può quindi
   * rifirmare (o riuscire per la prima volta) su un attempt successivo al
   * primo (bug reale corretto: un successo App IO visibile sull'attempt 2 in
   * "Dettaglio Notifica" non veniva mai contato qui, che leggeva solo
   * attemptNumber=1 — sottostimava sistematicamente "Anche App IO
   * (parallela)"). Aggreghiamo quindi su TUTTI gli attempt del destinatario;
   * lo stato primario resta quello ATTUALE del destinatario (aggiornato
   * anche dai retry).
   */
  async getChannelBreakdown(campaignId: string): Promise<ChannelBreakdownDto | null> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipients = await this.recipientRepo.find({
      where: { campaignId },
      select: { id: true, status: true, inadCheck: true },
    });

    const appIoConfig = resolveSecondaryAppIoConfig(campaign.channelConfig);
    const hasAppIo = !!appIoConfig;
    const appIoMode: ChannelBreakdownDto['appIoMode'] = appIoConfig?.mode ?? 'none';
    // inadDiverted conta TUTTI i destinatari con un dirottamento INAD reale
    // (diverted:true), indipendentemente dallo stato — descrive una decisione
    // di instradamento presa al lancio, non un esito di invio, quindi include
    // anche i destinatari ancora PENDING (check bulk non ancora finalizzato).
    const inadDiverted = recipients.filter((r) => r.inadCheck?.diverted).length;
    // inad.checkEnabled è un setting GLOBALE (non salvato sulla campagna) —
    // l'unico modo per sapere a posteriori se il check è girato per QUESTA
    // campagna è verificare se almeno un destinatario ha inadCheck popolato
    // (found true o false, comunque scritto al lancio). Senza questo, un
    // inadDiverted=0 è ambiguo: "mai controllato" o "controllato, nessun
    // dirottamento" sono indistinguibili in UI.
    const inadCheckRan = recipients.some((r) => r.inadCheck != null);
    if (!hasAppIo && !inadCheckRan) return null;

    const breakdown: ChannelBreakdownDto = { primaryOnly: 0, both: 0, appIoOnly: 0, appIoDespitePrimaryFail: 0, neither: 0, inadDiverted, appIoMode, inadCheckRan };
    const toClassify = recipients.filter(
      (r) => r.status === RecipientStatus.SENT || r.status === RecipientStatus.FAILED,
    );
    if (toClassify.length === 0) return breakdown;

    const payloadByRecipient = await this.buildAggregatedAppIoPayloads(toClassify.map((r) => r.id));

    for (const r of toClassify) {
      const payload = payloadByRecipient.get(r.id);
      const outcome = classifyChannelOutcome(r.status, payload);
      if (outcome) breakdown[outcome]++;
    }
    return breakdown;
  }

  /**
   * Un destinatario può avere App IO riuscito su un attempt qualsiasi, non
   * solo il primo (vedi commento getChannelBreakdown sopra) — riduce TUTTI
   * gli attempt di ogni destinatario in un unico responsePayload aggregato:
   * `appIo.success` true se un QUALSIASI attempt ha avuto successo App IO,
   * `deliveredVia` 'APP_IO' se un QUALSIASI attempt ha consegnato in
   * esclusiva. Condiviso da getChannelBreakdown/getRecipientIdsByChannelOutcome
   * per restare coerenti tra loro.
   */
  private async buildAggregatedAppIoPayloads(recipientIds: string[]): Promise<Map<string, Record<string, unknown>>> {
    const allAttempts = await this.attemptRepo.find({
      where: { recipientId: In(recipientIds) },
      select: { recipientId: true, responsePayload: true },
    });
    const payloadByRecipient = new Map<string, Record<string, unknown>>();
    for (const a of allAttempts) {
      const appIo = a.responsePayload?.['appIo'] as { success?: boolean } | undefined;
      const deliveredViaAppIo = a.responsePayload?.['deliveredVia'] === 'APP_IO';
      if (!appIo?.success && !deliveredViaAppIo) continue;
      const existing = payloadByRecipient.get(a.recipientId) ?? {};
      if (appIo?.success) existing.appIo = { success: true };
      if (deliveredViaAppIo) existing.deliveredVia = 'APP_IO';
      payloadByRecipient.set(a.recipientId, existing);
    }
    return payloadByRecipient;
  }

  async getRecipientIdsByChannelOutcome(campaignId: string, outcome: ChannelOutcome): Promise<string[]> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipients = await this.recipientRepo.find({
      where: { campaignId },
      select: { id: true, status: true },
    });
    const toClassify = recipients.filter(
      (r) => r.status === RecipientStatus.SENT || r.status === RecipientStatus.FAILED,
    );
    if (toClassify.length === 0) return [];

    const payloadByRecipient = await this.buildAggregatedAppIoPayloads(toClassify.map((r) => r.id));

    return toClassify
      .filter((r) => classifyChannelOutcome(r.status, payloadByRecipient.get(r.id)) === outcome)
      .map((r) => r.id);
  }

  /**
   * Canale effettivo di consegna per i destinatari notificati con successo
   * (SENT), a prescindere dal canale di campagna: unifica i due meccanismi
   * di dirottamento esistenti (App IO esclusiva a runtime via
   * responsePayload.deliveredVia, override INAD già scritto in
   * attempt.channelType al momento della creazione dell'attempt) in un'unica
   * vista "chi ha ricevuto cosa dove". Bucket mutuamente esclusivi: se App IO
   * ha consegnato in esclusiva vince APP_IO, altrimenti il canale è quello
   * dell'attempt (che è già PEC se INAD ha dirottato quel destinatario).
   */
  async getEffectiveChannelBreakdown(campaignId: string): Promise<EffectiveChannelBreakdownDto> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const sentRecipients = await this.recipientRepo.find({
      where: { campaignId, status: RecipientStatus.SENT },
      select: { id: true },
    });
    if (sentRecipients.length === 0) return {};

    const firstAttempts = await this.attemptRepo.find({
      where: { recipientId: In(sentRecipients.map((r) => r.id)), attemptNumber: 1 },
      select: { recipientId: true, channelType: true, responsePayload: true },
    });

    // Raggruppa i canali effettivi per destinatario: un destinatario con co-delivery
    // parallela (PEC + App IO entrambi con attemptNumber=1) deve produrre UNA sola
    // voce combinata (es. "APP_IO + PEC"), non due voci separate.
    const channelsByRecipient = new Map<string, Set<string>>();
    for (const attempt of firstAttempts) {
      const deliveredViaAppIo = attempt.responsePayload?.['deliveredVia'] === 'APP_IO';
      const effectiveChannel = deliveredViaAppIo ? 'APP_IO' : attempt.channelType;
      if (!channelsByRecipient.has(attempt.recipientId)) {
        channelsByRecipient.set(attempt.recipientId, new Set());
      }
      channelsByRecipient.get(attempt.recipientId)!.add(effectiveChannel);
    }

    const breakdown: Record<string, number> = {};
    for (const channels of channelsByRecipient.values()) {
      const key = [...channels].sort().join(' + ');
      breakdown[key] = (breakdown[key] ?? 0) + 1;
    }
    return breakdown;
  }

  /**
   * Conteggi a stadi per la barra di progresso SEND nel dettaglio di UNA
   * campagna (versione scoped di `GET admin/engines/send/stage-counts`, che
   * conta invece su tutte le campagne). Stessa forma `{queued, protocollato,
   * inviato, fallito}`.
   */
  async getSendStageCounts(campaignId: string): Promise<{ queued: number; protocollato: number; inviato: number; fallito: number }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipients = await this.recipientRepo.find({ where: { campaignId }, select: { id: true } });
    if (recipients.length === 0) {
      return { queued: 0, protocollato: 0, inviato: 0, fallito: 0 };
    }

    const recipientIds = recipients.map((r) => r.id);
    const attempts = await this.attemptRepo.find({
      where: { recipientId: In(recipientIds) },
      select: { recipientId: true, attemptNumber: true, status: true, protocolledAt: true },
    });

    const latestByRecipient = new Map<string, NotificationAttempt>();
    for (const a of attempts) {
      const current = latestByRecipient.get(a.recipientId);
      if (!current || a.attemptNumber > current.attemptNumber) {
        latestByRecipient.set(a.recipientId, a);
      }
    }

    let queued = 0;
    let protocollato = 0;
    let inviato = 0;
    let fallito = 0;

    for (const r of recipients) {
      const latest = latestByRecipient.get(r.id);
      if (!latest) {
        queued += 1;
      } else if (latest.status === AttemptStatus.FAILED) {
        fallito += 1;
      } else if (latest.status === AttemptStatus.SUCCESS) {
        inviato += 1;
      } else if (latest.status === AttemptStatus.QUEUED && latest.protocolledAt) {
        protocollato += 1;
      } else {
        queued += 1;
      }
    }

    return { queued, protocollato, inviato, fallito };
  }

  /**
   * Combinazione canali di download per destinatario, tra i soli destinatari
   * notificati con successo (primario SENT, oppure App IO co-consegna
   * riuscita nonostante il primario fallito). I destinatari mai notificati
   * (falliti, senza alcun canale riuscito) non hanno mai avuto un link da
   * scaricare: mescolarli nel bucket "nessun download" renderebbe la
   * percentuale fuorviante su campagne con molti fallimenti — restano
   * visibili nel grafico "Esito Invio", non qui.
   * Generico per qualsiasi tipo di campagna: raggruppa per i canali
   * realmente osservati nei DownloadEvent (portale, primario, App IO...),
   * non assume quali esistano. Se un destinatario NON notificato risulta
   * comunque avere scaricato (es. link portale ancora valido da un invio
   * precedente), la combinazione viene marcata `sentSuccessfully: false` e va
   * mostrata separatamente lato UI, fuori dalla percentuale sul totale.
   *
   * POSTAL, ulteriore distinzione (bug reale corretto: il grafico marcava
   * "non scaricato" anche i destinatari con SOLA lettera cartacea, senza
   * alcuna co-consegna digitale — fuorviante, per definizione non hanno mai
   * avuto nulla da scaricare, non è un mancato download). Un destinatario
   * POSTAL ha un'opzione di download reale solo se: App IO parallela/
   * esclusiva riuscita (su un attempt qualsiasi, non solo il primo — vedi
   * buildAggregatedAppIoPayloads), oppure dirottato INAD su PEC
   * (`inadCheck.diverted`, notifica realmente digitale). Un destinatario
   * POSTAL "puro" (nessuna delle due) viene escluso da sentCount/
   * combinations — se però un DownloadEvent esiste comunque per lui (es.
   * portale cittadino raggiunto con CF nonostante nessun link fosse mai
   * stato notificato), viene contato separatamente in
   * `postalNoDigitalDownloaded`, mai perso silenziosamente.
   */
  async getDownloadCombinationStats(campaignId: string): Promise<DownloadCombinationStatsDto> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipients = await this.recipientRepo.find({ where: { campaignId }, select: { id: true, status: true, inadCheck: true } });
    if (recipients.length === 0) return { sentCount: 0, combinations: [], postalNoDigitalDownloaded: 0 };

    const isPostal = campaign.channelType === 'POSTAL';
    const appIoSuccessByRecipient = new Map<string, boolean>();
    if (resolveSecondaryAppIoConfig(campaign.channelConfig)) {
      const payloadByRecipient = await this.buildAggregatedAppIoPayloads(recipients.map((r) => r.id));
      for (const [recipientId, payload] of payloadByRecipient) {
        if ((payload['appIo'] as { success?: boolean } | undefined)?.success) {
          appIoSuccessByRecipient.set(recipientId, true);
        }
      }
    }
    const wasNotified = (r: { id: string; status: RecipientStatus }) =>
      r.status === RecipientStatus.SENT || appIoSuccessByRecipient.get(r.id) === true;
    // Non-POSTAL: ogni canale primario (EMAIL/PEC/APP_IO/SEND) è di per sé
    // digitale, sempre un'opzione di download reale se notificato.
    const hasDigitalOption = (r: { id: string; inadCheck: Recipient['inadCheck'] }) =>
      !isPostal || appIoSuccessByRecipient.get(r.id) === true || r.inadCheck?.diverted === true;

    const rows = await this.downloadEventRepo
      .createQueryBuilder('de')
      .innerJoin('de.recipient', 'r')
      .select('de.recipientId', 'recipientId')
      .addSelect('de.channel', 'channel')
      .where('r.campaignId = :campaignId', { campaignId })
      .getRawMany<{ recipientId: string; channel: string }>();

    const channelsByRecipient = new Map<string, Set<string>>();
    for (const row of rows) {
      if (!channelsByRecipient.has(row.recipientId)) channelsByRecipient.set(row.recipientId, new Set());
      channelsByRecipient.get(row.recipientId)!.add(row.channel);
    }

    const countByKey = new Map<string, DownloadCombinationDto>();
    let sentCount = 0;
    let notDownloadedSent = 0;
    let postalNoDigitalDownloaded = 0;
    for (const recipient of recipients) {
      const notified = wasNotified(recipient);
      const channels = channelsByRecipient.get(recipient.id);

      if (notified && !hasDigitalOption(recipient)) {
        // POSTAL puro (nessuna co-consegna digitale): non ha mai avuto un
        // link da scaricare, escluso dal denominatore. Se però risulta un
        // download reale comunque, va segnalato come anomalia a parte.
        if (channels && channels.size > 0) postalNoDigitalDownloaded += 1;
        continue;
      }

      if (notified) sentCount++;

      if (!channels || channels.size === 0) {
        if (notified) notDownloadedSent++;
        // Non notificato e non scaricato: nessun link è mai esistito, non
        // interessante per questo grafico (già coperto da "Esito Invio").
        continue;
      }
      const sorted = [...channels].sort();
      const key = `${notified}|${sorted.join('+')}`;
      const existing = countByKey.get(key);
      if (existing) existing.count++;
      else countByKey.set(key, { channels: sorted, count: 1, sentSuccessfully: notified });
    }

    const combinations = [...countByKey.values()];
    if (notDownloadedSent > 0) combinations.push({ channels: [], count: notDownloadedSent, sentSuccessfully: true });
    return { sentCount, combinations, postalNoDigitalDownloaded };
  }

  async getRecentActivity(requester: CampaignRequester): Promise<Array<{
    id: string;
    name: string;
    channelType: string;
    status: string;
    totalRecipients: number;
    sentCount: number;
    failedCount: number;
    lastActivityAt: string;
  }>> {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const qb = this.campaignRepo
      .createQueryBuilder('c')
      .select('c.id', 'id')
      .addSelect('c.name', 'name')
      .addSelect('c.channelType', 'channelType')
      .addSelect('c.status', 'status')
      .addSelect('c.totalRecipients', 'totalRecipients')
      .addSelect('c.sentCount', 'sentCount')
      .addSelect('c.failedCount', 'failedCount')
      .addSelect(
        `GREATEST(
          c.updatedAt,
          COALESCE((SELECT MAX(na.send_status_updated_at) FROM notification_attempts na
                      INNER JOIN recipients r ON r.id = na.recipient_id WHERE r.campaign_id = c.id), c.updatedAt),
          COALESCE((SELECT MAX(na.postal_status_updated_at) FROM notification_attempts na
                      INNER JOIN recipients r ON r.id = na.recipient_id WHERE r.campaign_id = c.id), c.updatedAt)
        )`,
        'lastActivityAt',
      )
      .where("c.isTest = false AND c.status != 'draft'")
      .andWhere(
        `(c.status IN (:...activeStatuses) OR EXISTS (
          SELECT 1 FROM notification_attempts na
          INNER JOIN recipients r ON r.id = na.recipient_id
          WHERE r.campaign_id = c.id
            AND (na.send_status_updated_at >= :since OR na.postal_status_updated_at >= :since)
        ))`,
        { activeStatuses: [CampaignStatus.QUEUED, CampaignStatus.RUNNING], since },
      );
    // Le bozze sono già escluse sopra: il filtro di visibilità è difesa in
    // profondità, nel caso quella condizione cambi.
    const visible = visibleCampaignSql('c', requester);
    if (visible) qb.andWhere(visible.sql, visible.params);
    const rows = await qb
      .orderBy('"lastActivityAt"', 'DESC')
      .limit(15)
      .getRawMany();

    return rows.map((r: Record<string, string>) => ({
      id: r.id,
      name: r.name,
      channelType: r.channelType,
      status: r.status,
      totalRecipients: Number(r.totalRecipients),
      sentCount: Number(r.sentCount),
      failedCount: Number(r.failedCount),
      lastActivityAt: r.lastActivityAt,
    }));
  }

  /**
   * Campagne con destinatari PENDING_REVIEW (PEC difforme da Registro Imprese
   * in attesa di decisione), per l'avviso in dashboard. Qualunque stato
   * campagna: comprende anche quelle chiuse "Completata" prima del fix che
   * le tiene aperte (OPEN_RECIPIENT_STATUSES).
   */
  async getPecReviewAlerts(requester: CampaignRequester): Promise<Array<{ id: string; name: string; status: string; pendingReviewCount: number }>> {
    const qb = this.campaignRepo
      .createQueryBuilder('c')
      .innerJoin(Recipient, 'r', 'r.campaign_id = c.id AND r.status = :reviewStatus', { reviewStatus: RecipientStatus.PENDING_REVIEW })
      .select('c.id', 'id')
      .addSelect('c.name', 'name')
      .addSelect('c.status', 'status')
      .addSelect('COUNT(r.id)', 'pendingReviewCount')
      .where("c.isTest = false AND c.status != 'draft'");
    const visible = visibleCampaignSql('c', requester);
    if (visible) qb.andWhere(visible.sql, visible.params);
    const rows = await qb
      .groupBy('c.id')
      .addGroupBy('c.name')
      .addGroupBy('c.status')
      .orderBy('"pendingReviewCount"', 'DESC')
      .limit(20)
      .getRawMany();
    return rows.map((r: Record<string, string>) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      pendingReviewCount: Number(r.pendingReviewCount),
    }));
  }

  async getGlobalStats(dateFrom?: string, dateTo?: string, taxonomyCode?: string): Promise<GlobalStatsDto> {
    const range = buildDateRangeWhere('c', dateFrom, dateTo, taxonomyCode);

    // Conteggi dallo stato ATTUALE dei destinatari, mai dai contatori
    // campaign.sentCount/failedCount: quelli sono incrementi per tentativo
    // (retry, rinvii, correzioni contenuto) e possono superare il numero di
    // destinatari (visto dal vivo: 9 "inviati" su 3 destinatari).
    const sentParam = { sentStatus: RecipientStatus.SENT, failedStatus: RecipientStatus.FAILED };
    const recipientsInRange = () => this.recipientRepo
      .createQueryBuilder('r')
      .innerJoin('r.campaign', 'c')
      .where(range.sql, range.params)
      .andWhere('c.isTest = false');

    const totalsRow = await recipientsInRange()
      .select('COUNT(*)', 'totalRecipients')
      .addSelect('COUNT(*) FILTER (WHERE r.status = :sentStatus)', 'totalSent')
      .addSelect('COUNT(*) FILTER (WHERE r.status = :failedStatus)', 'totalFailed')
      .addSelect(`COUNT(*) FILTER (WHERE ${SENT_DOWNLOADABLE_SQL})`, 'totalDownloadable')
      .addSelect(`COUNT(*) FILTER (WHERE ${SENT_DOWNLOADABLE_SQL} AND ${HAS_DOWNLOAD_SQL})`, 'totalDownloaded')
      .setParameters(sentParam)
      .getRawOne<{ totalRecipients: string; totalSent: string; totalFailed: string; totalDownloadable?: string; totalDownloaded: string }>();
    const totalDownloaded = Number(totalsRow?.totalDownloaded ?? 0);
    const totalDownloadable = Number(totalsRow?.totalDownloadable ?? 0);

    const monthlyRows = await recipientsInRange()
      .select("to_char(date_trunc('month', c.createdAt), 'YYYY-MM')", 'month')
      .addSelect('COUNT(*) FILTER (WHERE r.status = :sentStatus)', 'sent')
      .addSelect(`COUNT(*) FILTER (WHERE ${SENT_DOWNLOADABLE_SQL} AND ${HAS_DOWNLOAD_SQL})`, 'downloaded')
      .setParameters(sentParam)
      .groupBy("date_trunc('month', c.createdAt)")
      .orderBy("date_trunc('month', c.createdAt)", 'ASC')
      .getRawMany<{ month: string; sent: string; downloaded: string }>();

    const dailyTrendRows = await recipientsInRange()
      .select("to_char(date_trunc('day', c.createdAt), 'YYYY-MM-DD')", 'date')
      .addSelect('COUNT(*) FILTER (WHERE r.status = :sentStatus)', 'sent')
      .addSelect('COUNT(*) FILTER (WHERE r.status = :failedStatus)', 'failed')
      .setParameters(sentParam)
      .groupBy("date_trunc('day', c.createdAt)")
      .orderBy("date_trunc('day', c.createdAt)", 'ASC')
      .getRawMany<{ date: string; sent: string; failed: string }>();

    const channelRows = await recipientsInRange()
      .select('c.channelType', 'channel')
      .addSelect('COUNT(*) FILTER (WHERE r.status = :sentStatus)', 'sent')
      .setParameters(sentParam)
      .groupBy('c.channelType')
      .getRawMany<{ channel: string; sent: string }>();

    const downloadChannelRows = await this.downloadEventRepo
      .createQueryBuilder('de')
      .innerJoin('de.recipient', 'r')
      .innerJoin('r.campaign', 'c')
      .select('de.channel', 'channel')
      // Destinatari distinti: lo stesso cittadino che riscarica non conta doppio.
      .addSelect('COUNT(DISTINCT de.recipientId)', 'count')
      .where(range.sql, range.params)
      .andWhere('c.isTest = false')
      .groupBy('de.channel')
      .getRawMany<{ channel: string; count: string }>();

    const leaderboardRows = await this.campaignRepo
      .createQueryBuilder('c')
      .leftJoin('c.recipients', 'r')
      .select('c.id', 'campaignId')
      .addSelect('c.name', 'campaignName')
      .addSelect('COUNT(r.id)', 'totalRecipients')
      .addSelect('COUNT(r.id) FILTER (WHERE r.status = :sentStatus)', 'sentCount')
      .addSelect(`COUNT(r.id) FILTER (WHERE ${SENT_DOWNLOADABLE_SQL})`, 'downloadableCount')
      .addSelect(`COUNT(r.id) FILTER (WHERE ${SENT_DOWNLOADABLE_SQL} AND ${HAS_DOWNLOAD_SQL})`, 'downloadedCount')
      .setParameters(sentParam)
      .where(range.sql, range.params)
      .andWhere('c.isTest = false')
      // Invii singoli (wizard "destinatario singolo"): un tasso 0%/100% su un
      // solo destinatario non dice nulla e inquinava la classifica.
      .andWhere("(c.channelConfig ->> 'wizSingleMode') IS DISTINCT FROM 'true'")
      .groupBy('c.id')
      // Anche per numero reale di destinatari, non solo il flag: campagne da 1
      // destinatario create prima del flag (test, E2E) non fanno testo.
      // Almeno un destinatario con download possibile: una campagna solo
      // cartacea non ha un tasso di download, non è "la peggiore".
      .having(`COUNT(r.id) FILTER (WHERE ${SENT_DOWNLOADABLE_SQL}) > 0`)
      .andHaving('COUNT(r.id) > 1')
      .getRawMany<{ campaignId: string; campaignName: string; totalRecipients: string; sentCount: string; downloadableCount?: string; downloadedCount: string }>();

    const neverDownloadedCount = await this.recipientRepo
      .createQueryBuilder('r')
      .innerJoin('r.campaign', 'c')
      .where(`NOT ${HAS_DOWNLOAD_SQL}`)
      .andWhere(SENT_DOWNLOADABLE_SQL, { sentStatus: RecipientStatus.SENT })
      .andWhere(range.sql, range.params)
      .andWhere('c.isTest = false')
      .getCount();

    const costRow = await this.attemptRepo
      .createQueryBuilder('a')
      .innerJoin('a.recipient', 'r')
      .innerJoin('r.campaign', 'c')
      .select('COALESCE(SUM(a.costCents), 0)', 'totalCostCents')
      .where('a.channelType IN (:...channels)', { channels: ['SEND', 'POSTAL'] })
      .andWhere('a.costCents IS NOT NULL')
      .andWhere(range.sql, range.params)
      .andWhere('c.isTest = false')
      .getRawOne<{ totalCostCents: string }>();

    const totalSavingCents = await this.computeSendSavingCents(range);

    const totalRecipients = Number(totalsRow?.totalRecipients ?? 0);
    const totalSent = Number(totalsRow?.totalSent ?? 0);
    const totalFailed = Number(totalsRow?.totalFailed ?? 0);

    return {
      totals: {
        totalRecipients,
        totalSent,
        totalFailed,
        totalDownloaded,
        totalDownloadable,
        // Sugli inviati con un download possibile, mai sul totale: un fallito
        // o una lettera solo cartacea non hanno mai avuto nulla da scaricare
        // (stesso criterio del dettaglio campagna).
        downloadPercentage: computeDownloadPercentage(totalDownloaded, totalDownloadable),
        totalCostCents: Number(costRow?.totalCostCents ?? 0),
        totalSavingCents,
      },
      monthlyTrend: mergeMonthlyTrend(monthlyRows, monthlyRows),
      dailyTrend: dailyTrendRows.map((r) => ({ date: r.date, sent: Number(r.sent), failed: Number(r.failed) })),
      channelTotals: channelRows.map((r) => ({ channel: r.channel, sent: Number(r.sent) })),
      downloadChannelTotals: downloadChannelRows.map((r) => ({ channel: r.channel, count: Number(r.count) })),
      campaignLeaderboard: leaderboardRows
        .map((r) => ({
          campaignId: r.campaignId,
          campaignName: r.campaignName,
          totalRecipients: Number(r.totalRecipients),
          sentCount: Number(r.sentCount),
          downloadableCount: Number(r.downloadableCount ?? 0),
          downloadPercentage: computeDownloadPercentage(Number(r.downloadedCount), Number(r.downloadableCount ?? 0)),
        }))
        // Ordinamento totale (mai solo per %): a parità di tasso l'ordine
        // SQL non è garantito e le righe saltavano a ogni refresh.
        .sort((a, b) => b.downloadPercentage - a.downloadPercentage
          || b.sentCount - a.sentCount
          || a.campaignName.localeCompare(b.campaignName, 'it')),
      neverDownloadedCount,
    };
  }

  /** Risparmio SEND stimato nel periodo: stessa stima della vista Statistiche (buildCostAnalytics). */
  private async computeSendSavingCents(range: { sql: string; params: Record<string, string> }): Promise<number> {
    const rows = await this.loadCostRows((qb) => qb
      .andWhere("a.channelType = 'SEND'")
      .andWhere(range.sql, range.params)
      .andWhere('c.isTest = false'));
    const analytics = buildCostAnalytics(rows, { postalDivertedByCampaign: {}, sendFallbackShipCents: await this.recentSendShipAvgCents() });
    return analytics.savings.sendCents;
  }

  /**
   * Analisi costi SEND/POSTAL del periodo (vista Statistiche): digitale vs
   * cartaceo, componenti GlobalCom, trend mensile, campagne più costose,
   * risparmio stimato. Aggregazione in cost-analytics.util.ts (pura, testata).
   */
  async getCostAnalytics(requester: CampaignRequester, dateFrom?: string, dateTo?: string, taxonomyCode?: string): Promise<CostAnalyticsDto> {
    const range = buildDateRangeWhere('c', dateFrom, dateTo, taxonomyCode);
    // Bozze non visibili al richiedente mai tra le "campagne più costose"
    // (stessa regola di findAll); admin → null, nessun filtro.
    const visible = visibleCampaignSql('c', requester);

    const rows = await this.loadCostRows((qb) => {
      qb.andWhere('a.channelType IN (:...channels)', { channels: ['SEND', 'POSTAL'] })
        .andWhere(range.sql, range.params)
        .andWhere('c.isTest = false');
      return visible ? qb.andWhere(visible.sql, visible.params) : qb;
    });

    // POSTAL mai spediti perché dirottati su PEC da INAD, per campagna: il
    // risparmio si stima col costo medio di spedizione DELLA STESSA campagna.
    const divertedQb = this.recipientRepo
      .createQueryBuilder('r')
      .innerJoin('r.campaign', 'c')
      .select('c.id', 'campaignId')
      .addSelect('COUNT(*)', 'diverted')
      .where("c.channelType = 'POSTAL'")
      .andWhere("(r.inadCheck ->> 'diverted') = 'true'")
      .andWhere(range.sql, range.params)
      .andWhere('c.isTest = false');
    if (visible) divertedQb.andWhere(visible.sql, visible.params);
    const divertedRows = await divertedQb
      .groupBy('c.id')
      .getRawMany<{ campaignId: string; diverted: string }>();

    return buildCostAnalytics(rows, {
      postalDivertedByCampaign: Object.fromEntries(divertedRows.map((d) => [d.campaignId, Number(d.diverted)])),
      sendFallbackShipCents: await this.recentSendShipAvgCents(),
    });
  }

  /**
   * Stima costo di una campagna prima del lancio (riepilogo del wizard), dagli
   * attempt costati (costo > 0) degli ultimi 180 giorni: stesso perimetro di
   * getCostAnalytics (campagne non di test, visibilità del richiedente).
   * Solo campagne dello stesso canale: il prodotto e le opzioni si leggono dal
   * loro channel_config (default come postal.strategy / send-dispatch).
   * Conteggi e percentili per gruppo in SQL (percentile_cont, interpolazione
   * lineare); scelta del gruppo e somma in cost-estimate.util.ts (puro, testato).
   */
  async getCostEstimate(
    requester: CampaignRequester,
    q: {
      channel: 'POSTAL' | 'SEND';
      product: string;
      domestic: number;
      foreign: number;
      /** Solo POSTAL: opzioni di stampa scelte nel wizard. */
      postal?: { returnReceipt: boolean; color: boolean; duplex: boolean };
    },
  ): Promise<CostEstimateResponse> {
    const visible = visibleCampaignSql('c', requester);
    const base = () => {
      const qb = this.attemptRepo
        .createQueryBuilder('a')
        .innerJoin('a.recipient', 'r')
        .innerJoin('r.campaign', 'c')
        .where('a.channelType = :channel', { channel: q.channel })
        .andWhere('c.channelType = :channel')
        .andWhere('a.costCents > 0')
        .andWhere('c.isTest = false')
        // created_at senza fuso, scritto in UTC: confronto con l'ora UTC.
        .andWhere("c.createdAt >= (now() AT TIME ZONE 'UTC') - interval '180 days'");
      if (visible) qb.andWhere(visible.sql, visible.params);
      return qb;
    };
    const stat = (value: string, filter = '') => {
      const f = filter ? ` FILTER (WHERE ${filter})` : '';
      return {
        count: `COUNT(*)${f}`,
        p10: `percentile_cont(0.1) WITHIN GROUP (ORDER BY ${value})${f}`,
        p50: `percentile_cont(0.5) WITHIN GROUP (ORDER BY ${value})${f}`,
        p90: `percentile_cont(0.9) WITHIN GROUP (ORDER BY ${value})${f}`,
      };
    };

    if (q.channel === 'POSTAL') {
      const productExpr = "COALESCE(NULLIF(c.channelConfig ->> 'postalServiceType', ''), 'Raccomandata')";
      // Valore JSON "vero" come !!cfg[k] di postal.strategy.ts.
      const truthy = (k: string) => `(c.channelConfig -> '${k}' IS NOT NULL AND c.channelConfig -> '${k}' NOT IN ('false'::jsonb, 'null'::jsonb, '0'::jsonb, '""'::jsonb))`;
      const arExpr = `(${productExpr} LIKE 'Agol%' OR (${productExpr} LIKE 'Raccomandata%' AND ${truthy('postalReturnReceipt')}))`;
      const colorExpr = truthy('postalColorPrint');
      // Fronte/retro: assente = sì (default di postal.strategy.ts).
      const duplexExpr = `(c.channelConfig -> 'postalDuplex' IS NULL OR ${truthy('postalDuplex')})`;
      // cost_breakdown.nazionale false = estero; assente/null = Italia (come cost-analytics).
      const zoneExpr = "CASE WHEN a.costBreakdown -> 'nazionale' = 'false'::jsonb THEN 'foreign' ELSE 'domestic' END";
      const opts = q.postal ?? { returnReceipt: false, color: false, duplex: true };
      const exactFilter = `${arExpr} = :ar AND ${colorExpr} = :color AND ${duplexExpr} = :duplex`;
      const all = stat('a.costCents');
      const exact = stat('a.costCents', exactFilter);
      const rows = await base()
        .select(zoneExpr, 'zone')
        .addSelect(all.count, 'count').addSelect(all.p10, 'p10').addSelect(all.p50, 'p50').addSelect(all.p90, 'p90')
        .addSelect(exact.count, 'xCount').addSelect(exact.p10, 'xP10').addSelect(exact.p50, 'xP50').addSelect(exact.p90, 'xP90')
        // Sostituiti da App IO esclusiva: mai spediti.
        .andWhere("a.postalStatus IS DISTINCT FROM 'AppIoSostituito'")
        .andWhere(`${productExpr} = :product`, { product: q.product })
        .setParameters({ ar: postalArOf(q.product, opts.returnReceipt), color: opts.color, duplex: opts.duplex })
        .groupBy(zoneExpr)
        .getRawMany<GroupStatsRow & { zone: 'domestic' | 'foreign'; xCount: string; xP10: string; xP50: string; xP90: string }>();
      const zone = (z: 'domestic' | 'foreign') => rows.find((r) => r.zone === z);
      const exactOf = (z: 'domestic' | 'foreign') => {
        const r = zone(z);
        return groupStatsOf(r && { count: r.xCount, p10: r.xP10, p50: r.xP50, p90: r.xP90 });
      };
      const estimate = estimatePostal(
        {
          exact: { domestic: exactOf('domestic'), foreign: exactOf('foreign') },
          product: { domestic: groupStatsOf(zone('domestic')), foreign: groupStatsOf(zone('foreign')) },
        },
        { domestic: q.domestic, foreign: q.foreign },
      );
      return estimate ? { estimate } : { estimate: null, reason: 'few-samples' };
    }

    // SEND: quota PA di ogni attempt (baseFeeCents, altrimenti costo meno la
    // parte cartacea) qualunque prodotto — non dipende dalla carta; costo
    // totale degli attempt andati su carta SOLO del prodotto richiesto.
    const productExpr = "COALESCE(NULLIF(c.channelConfig ->> 'physicalCommunicationType', ''), 'AR_REGISTERED_LETTER')";
    // Somma analogEvents[].analogCostCents numerici, come sendShipCentsOf.
    const shipExpr = `COALESCE((SELECT SUM((e ->> 'analogCostCents')::numeric) FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(a.costBreakdown -> 'analogEvents') = 'array' THEN a.costBreakdown -> 'analogEvents' ELSE '[]'::jsonb END) e
        WHERE jsonb_typeof(e -> 'analogCostCents') = 'number'), 0)`;
    const feeExpr = `CASE WHEN jsonb_typeof(a.costBreakdown -> 'baseFeeCents') = 'number'
        THEN (a.costBreakdown ->> 'baseFeeCents')::numeric ELSE a.costCents - ${shipExpr} END`;
    const fee = stat(feeExpr);
    const analog = stat('a.costCents', `${shipExpr} > 0 AND ${productExpr} = :product`);
    const row = await base()
      .select(fee.count, 'count').addSelect(fee.p10, 'p10').addSelect(fee.p50, 'p50').addSelect(fee.p90, 'p90')
      .addSelect(analog.count, 'aCount').addSelect(analog.p10, 'aP10').addSelect(analog.p50, 'aP50').addSelect(analog.p90, 'aP90')
      .setParameters({ product: q.product })
      .getRawOne<GroupStatsRow & { aCount: string; aP10: string; aP50: string; aP90: string }>();
    // SEND non distingue Italia/estero: conta tutti i destinatari.
    const estimate = estimateSend(
      groupStatsOf(row ?? undefined),
      groupStatsOf(row ? { count: row.aCount, p10: row.aP10, p50: row.aP50, p90: row.aP90 } : undefined),
      q.domestic + q.foreign,
    );
    return estimate ? { estimate } : { estimate: null, reason: 'few-samples' };
  }

  /**
   * SEND per tassonomia nel periodo (vista Statistiche): campagne,
   * destinatari, esito dall'ULTIMO tentativo SEND di ciascun destinatario e
   * costo. Mai filtrato per tassonomia: la tabella fa anche da elenco delle
   * tassonomie usate, per i filtri di Statistiche e Ricerca Notifiche.
   */
  async getSendTaxonomyStats(requester: CampaignRequester, dateFrom?: string, dateTo?: string): Promise<SendTaxonomyStatDto[]> {
    const range = buildDateRangeWhere('c', dateFrom, dateTo);
    const visible = visibleCampaignSql('c', requester);
    const taxonomyExpr = "(c.channelConfig ->> 'taxonomyCode')";

    const countQb = this.recipientRepo
      .createQueryBuilder('r')
      .innerJoin('r.campaign', 'c')
      // Solo tentativi SEND: la subquery DISTINCT ON non scorre gli altri canali.
      .leftJoin(
        `(SELECT DISTINCT ON (recipient_id) recipient_id, send_status
          FROM notification_attempts WHERE channel_type = 'SEND'
          ORDER BY recipient_id, attempt_number DESC)`,
        'la',
        'la.recipient_id = r.id',
      )
      .select(taxonomyExpr, 'taxonomyCode')
      .addSelect('COUNT(DISTINCT c.id)', 'campaigns')
      .addSelect('COUNT(r.id)', 'recipients')
      .addSelect(`COUNT(r.id) FILTER (WHERE ${NOT_FAILED_SQL} AND la.send_status IN ('VIEWED', 'EFFECTIVE_DATE', 'PAID'))`, 'perfected')
      .addSelect(`COUNT(r.id) FILTER (WHERE ${NOT_FAILED_SQL} AND la.send_status IN ('UNREACHABLE', 'RETURNED_TO_SENDER'))`, 'unreachable')
      .addSelect(`COUNT(r.id) FILTER (WHERE NOT ${NOT_FAILED_SQL})`, 'failed')
      .addSelect(`COUNT(r.id) FILTER (WHERE ${NOT_FAILED_SQL} AND (r.status IN (:...cancelledStatuses) OR la.send_status = 'CANCELLED'))`, 'cancelled')
      .setParameters({ failedStatus: RecipientStatus.FAILED, cancelledStatuses: [RecipientStatus.CANCELLED, RecipientStatus.SKIPPED] })
      .where("c.channelType = 'SEND'")
      .andWhere('c.isTest = false')
      .andWhere(range.sql, range.params);
    if (visible) countQb.andWhere(visible.sql, visible.params);
    const counts = await countQb.groupBy(taxonomyExpr).getRawMany<SendTaxonomyCountRow>();

    const costQb = this.attemptRepo
      .createQueryBuilder('a')
      .innerJoin('a.recipient', 'r')
      .innerJoin('r.campaign', 'c')
      .select(taxonomyExpr, 'taxonomyCode')
      .addSelect('COALESCE(SUM(a.costCents), 0)', 'costCents')
      .where("a.channelType = 'SEND'")
      .andWhere('a.costCents IS NOT NULL')
      .andWhere("c.channelType = 'SEND'")
      .andWhere('c.isTest = false')
      .andWhere(range.sql, range.params);
    if (visible) costQb.andWhere(visible.sql, visible.params);
    const costs = await costQb.groupBy(taxonomyExpr).getRawMany<SendTaxonomyCostRow>();

    return buildSendTaxonomyStats(counts, costs);
  }

  /** Righe attempt per l'aggregazione costi (cost-analytics.util.ts); `filter` aggiunge i where. */
  private async loadCostRows(
    filter: (qb: SelectQueryBuilder<NotificationAttempt>) => SelectQueryBuilder<NotificationAttempt>,
  ): Promise<CostAttemptRow[]> {
    const qb = this.attemptRepo
      .createQueryBuilder('a')
      .innerJoin('a.recipient', 'r')
      .innerJoin('r.campaign', 'c')
      .select('a.channelType', 'channelType')
      .addSelect('a.status', 'status')
      .addSelect('a.costCents', 'costCents')
      .addSelect('a.costBreakdown', 'costBreakdown')
      .addSelect('a.sendDigitalDomicile', 'sendDigitalDomicile')
      .addSelect('a.postalStatus', 'postalStatus')
      .addSelect('c.id', 'campaignId')
      .addSelect('c.name', 'campaignName')
      .addSelect("to_char(date_trunc('month', c.createdAt), 'YYYY-MM')", 'month')
      .where('1 = 1');
    const rows = await filter(qb).getRawMany<CostAttemptRow & { costCents: number | string | null }>();
    return rows.map((r) => ({ ...r, costCents: r.costCents === null ? null : Number(r.costCents) }));
  }

  /**
   * Spedizione cartacea media degli ultimi 100 invii SEND andati su carta
   * (tutte le campagne non di test): riferimento del risparmio per le
   * campagne SEND senza nemmeno un cartaceo proprio. null se non ce n'è
   * nessuno. Solo la parte cartacea: la base fee PN si paga comunque.
   */
  private async recentSendShipAvgCents(): Promise<number | null> {
    const rows = await this.attemptRepo
      .createQueryBuilder('a')
      .innerJoin('a.recipient', 'r')
      .innerJoin('r.campaign', 'c')
      .select('a.costBreakdown', 'costBreakdown')
      .where("a.channelType = 'SEND'")
      .andWhere('a.costCents IS NOT NULL')
      .andWhere("jsonb_array_length(COALESCE(a.costBreakdown -> 'analogEvents', '[]'::jsonb)) > 0")
      .andWhere('c.isTest = false')
      .orderBy('a.costCalculatedAt', 'DESC', 'NULLS LAST')
      .limit(100)
      .getRawMany<{ costBreakdown: Record<string, unknown> | null }>();
    const ships = rows.map((r) => sendShipCentsOf(r)).filter((c) => c > 0);
    return ships.length > 0 ? ships.reduce((sum, c) => sum + c, 0) / ships.length : null;
  }

  async getNeverDownloadedRecipients(requester: CampaignRequester, dateFrom?: string, dateTo?: string, taxonomyCode?: string): Promise<NeverDownloadedRowDto[]> {
    const range = buildDateRangeWhere('c', dateFrom, dateTo, taxonomyCode);
    const qb = this.recipientRepo
      .createQueryBuilder('r')
      .innerJoinAndSelect('r.campaign', 'c')
      .where(`NOT ${HAS_DOWNLOAD_SQL}`)
      .andWhere(SENT_DOWNLOADABLE_SQL, { sentStatus: RecipientStatus.SENT })
      .andWhere(range.sql, range.params)
      .andWhere('c.isTest = false');
    // Righe di bozze non visibili al richiedente mai nel CSV (stessa regola di findAll).
    const visible = visibleCampaignSql('c', requester);
    if (visible) qb.andWhere(visible.sql, visible.params);
    const rows = await qb.orderBy('r.createdAt', 'DESC').getMany();

    return rows.map((r) => ({
      codiceFiscale: r.codiceFiscale,
      fullName: r.fullName,
      campaignName: r.campaign.name,
      channelType: r.campaign.channelType,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async getFailures(campaignId: string): Promise<FailureRowDto[]> {
    // Query singola con subquery DISTINCT ON invece di una findOne per
    // destinatario: con decine di migliaia di FAILED la versione N+1
    // precedente rendeva il caricamento del dettaglio campagna impraticabile.
    const rows = await this.recipientRepo
      .createQueryBuilder('r')
      .leftJoin(
        `(SELECT DISTINCT ON (recipient_id) recipient_id, error_message, attempt_number, created_at
          FROM notification_attempts ORDER BY recipient_id, attempt_number DESC)`,
        'la',
        'la.recipient_id = r.id',
      )
      .select('r.id', 'recipientId')
      .addSelect('r.codiceFiscale', 'codiceFiscale')
      .addSelect('r.fullName', 'fullName')
      .addSelect('la.error_message', 'errorMessage')
      .addSelect('la.attempt_number', 'attemptNumber')
      .addSelect('la.created_at', 'lastAttemptAt')
      .addSelect('r.createdAt', 'recipientCreatedAt')
      .where('r.campaignId = :campaignId', { campaignId })
      .andWhere('r.status = :status', { status: RecipientStatus.FAILED })
      .orderBy('r.createdAt', 'DESC')
      .getRawMany<{
        recipientId: string;
        codiceFiscale: string;
        fullName: string | null;
        errorMessage: string | null;
        attemptNumber: number | null;
        lastAttemptAt: Date | null;
        recipientCreatedAt: Date;
      }>();

    return rows.map((r) => ({
      recipientId: r.recipientId,
      codiceFiscale: r.codiceFiscale,
      fullName: r.fullName,
      errorMessage: r.errorMessage,
      attemptNumber: r.attemptNumber ?? 0,
      lastAttemptAt: (r.lastAttemptAt ?? r.recipientCreatedAt).toISOString(),
    }));
  }

  async getFailuresByReason(campaignId: string): Promise<FailureGroupDto[]> {
    const failures = await this.getFailures(campaignId);
    const groups = new Map<string, FailureGroupDto>();

    for (const f of failures) {
      // Motivo normalizzato (failureReasonKey): lo stesso errore SEND cambia
      // traceId/timestamp a ogni chiamata, raggruppato tale e quale dava un
      // gruppo da 1 per ogni destinatario.
      const key = failureReasonKey(f.errorMessage);
      if (!groups.has(key)) groups.set(key, { errorMessage: key, count: 0, recipientIds: [] });
      const group = groups.get(key)!;
      group.count++;
      group.recipientIds.push(f.recipientId);
    }

    return Array.from(groups.values()).sort((a, b) => b.count - a.count);
  }

  /**
   * Elenco recipientId FAILED per un motivo di errore, risolto interamente
   * lato server — mai chiesto al browser di rimandare indietro l'array (bug
   * reale: POST retry-bulk con migliaia di UUID nel body superava il limite
   * default 100kb del body-parser Express, "PayloadTooLargeError" su un
   * batch TARI da 20100 destinatari). Stessa chiave (failureReasonKey) di
   * getFailuresByReason, per restare coerente con il gruppo mostrato in UI.
   * errorMessage null = tutti i destinatari FAILED, qualunque sia il motivo.
   */
  async getFailedRecipientIdsByReason(campaignId: string, errorMessage: string | null): Promise<string[]> {
    const failures = await this.getFailures(campaignId);
    return failures
      .filter((f) => errorMessage === null || failureReasonKey(f.errorMessage) === errorMessage)
      .map((f) => f.recipientId);
  }

  async retryRecipient(campaignId: string, recipientId: string): Promise<{ requeued: true; attemptId: string }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    if (campaign.status === CampaignStatus.CANCELLED) {
      throw new BadRequestException('Non è possibile rimettere in coda destinatari di una campagna annullata');
    }

    const recipient = await this.recipientRepo.findOne({ where: { id: recipientId } });
    if (!recipient || recipient.campaignId !== campaignId) {
      throw new NotFoundException(`Recipient ${recipientId} non trovato in questa campagna`);
    }
    if (recipient.status !== RecipientStatus.FAILED) {
      throw new BadRequestException('Solo i destinatari in stato FAILED possono essere rimessi in coda');
    }

    // Stesso controllo del lancio: un reinvio non deve rinotificare un atto
    // che lo stesso CF ha già ricevuto da un'altra campagna SEND nei 30 giorni
    // (es. campagna fallita rimessa in coda dopo averla rifatta da capo). Il
    // bulk retry registra il messaggio come motivo del singolo scarto.
    const duplicate = await this.findSendDuplicates(campaign, [recipient]);
    if (duplicate) throw new BadRequestException(duplicate);
    const noticeDuplicate = await this.findSendNoticeDuplicates(campaign, [recipient]);
    if (noticeDuplicate) throw new BadRequestException(noticeDuplicate);

    const lastAttempt = await this.attemptRepo.findOne({
      where: { recipientId },
      order: { attemptNumber: 'DESC' },
    });
    const nextAttemptNumber = (lastAttempt?.attemptNumber ?? 0) + 1;
    const protoSource = lastAttempt?.protocolNumber
      ? lastAttempt
      : (await this.attemptRepo.findOne({
          where: { recipientId, protocolNumber: Not(IsNull()) },
          order: { attemptNumber: 'DESC' },
        })) ?? lastAttempt;

    // SEND/POSTAL: se un tentativo precedente era già protocollato, il nuovo attempt eredita
    // lo stesso protocolNumber/protocolYear/protocolledAt invece di richiedere un
    // nuovo protocollo reale al demone — il documento non è cambiato, un retry
    // (es. dopo un errore di configurazione/rete o riaccodamento) non giustifica una
    // nuova protocollazione. Riprotocolla da zero solo se nessun tentativo precedente
    // era mai arrivato a protocollare (protocolledAt/protocolNumber ancora null).
    const inheritedProtocol =
      (campaign.channelType === 'SEND' || campaign.channelConfig?.['protocolla'] === true) && (protoSource?.protocolledAt || protoSource?.protocolNumber)
        ? {
            protocolNumber: protoSource.protocolNumber,
            protocolYear: protoSource.protocolYear,
            protocolledAt: protoSource.protocolledAt,
          }
        : {};

    // SEND: se l'ultimo tentativo aveva già caricato allegati su PN, il nuovo
    // attempt li eredita — l'oggetto è già su S3 (key/versionToken restano
    // validi), ricaricarlo sprecherebbe tempo/banda senza motivo se il
    // documento non è cambiato tra un retry e l'altro.
    const inheritedUploads =
      campaign.channelType === 'SEND' && lastAttempt?.uploadedDocuments?.length
        ? { uploadedDocuments: lastAttempt.uploadedDocuments }
        : {};

    // Il canale effettivo del destinatario può divergere da campaign.channelType
    // se l'ultimo tentativo era stato overridden (es. domicilio INAD trovato →
    // PEC su una campagna EMAIL) — il retry deve rispettare quel canale, non
    // tornare silenziosamente al canale di campagna (bug reale: un retry
    // ripristinava EMAIL su un destinatario che INAD aveva dirottato su PEC).
    const effectiveChannel = (lastAttempt?.channelType as NotificationChannel | undefined) ?? campaign.channelType;

    const result = await this.attemptRepo
      .createQueryBuilder()
      .insert()
      .into(NotificationAttempt)
      .values({
        recipientId,
        channelType: effectiveChannel,
        status: AttemptStatus.QUEUED,
        attemptNumber: nextAttemptNumber,
        ...inheritedProtocol,
        ...inheritedUploads,
      })
      .returning('id')
      .execute();
    const attemptId = (result.raw as Array<{ id: string }>)[0].id;

    await this.recipientRepo.update({ id: recipientId }, { status: RecipientStatus.QUEUED });
    await this.campaignRepo.decrement({ id: campaignId }, 'failedCount', 1);

    // Bug reale segnalato dal vivo: una campagna COMPLETED/FAILED (marcata
    // tale perché a quel momento nessun destinatario era più PENDING/QUEUED)
    // che riceve un retry (singolo o bulk) torna ad avere destinatari
    // realmente in coda — ma restava "Completata" per sempre in UI, nessun
    // punto la riportava a uno stato non terminale. checkAndComplete() la
    // riporterà a COMPLETED da solo quando l'ultimo di questi retry sarà
    // stato processato (stesso meccanismo già usato al lancio), quindi
    // basta sbloccarla qui senza duplicare quella logica.
    if (campaign.status === CampaignStatus.COMPLETED || campaign.status === CampaignStatus.FAILED) {
      await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.QUEUED, completedAt: null });
    }

    const needsProtocolla = campaign.channelConfig?.['protocolla'] === true;
    if (effectiveChannel !== 'SEND' && !needsProtocolla) {
      await this.notificationQueues.addBulk(effectiveChannel as Exclude<NotificationChannel, 'SEND'>, [
        { name: NOTIFICATION_JOB_SEND, data: { campaignId, recipientId, attemptId, channel: effectiveChannel }, opts: { jobId: attemptId } },
      ]);
    } else if (effectiveChannel !== 'SEND' && needsProtocolla && inheritedProtocol.protocolledAt) {
      await this.notificationQueues.addBulk(effectiveChannel as Exclude<NotificationChannel, 'SEND'>, [
        { name: NOTIFICATION_JOB_SEND, data: { campaignId, recipientId, attemptId, channel: effectiveChannel }, opts: { jobId: attemptId } },
      ]);
    } else if (!inheritedProtocol.protocolledAt) {
      // Non eredita un protocollo già fatto: va (ri)protocollato dal motore dedicato.
      await this.notificationQueues.addBulk('PROTOCOLLAZIONE', [
        { name: NOTIFICATION_JOB_SEND, data: { campaignId, recipientId, attemptId, channel: effectiveChannel }, opts: { jobId: attemptId } },
      ]);
    }

    // Il job fallito del tentativo precedente non richiede più azioni: fuori dai
    // contatori "job falliti" (best-effort, gli altri superati li toglie il cron).
    if (lastAttempt?.id) {
      try {
        await this.notificationQueues.removeFailedJob(lastAttempt.id);
      } catch (err) {
        this.logger.warn(`Rimozione job fallito ${lastAttempt.id} non riuscita: ${String(err)}`);
      }
    }

    return { requeued: true, attemptId };
  }

  /**
   * Destinatari fermi in PENDING_REVIEW per la campagna (PEC su PIVA con PEC
   * Registro Imprese difforme da quella su file, mai auto-applicata — vedi
   * runInadExtractLoop/RegistroImpreseVerifyProcessor). Solo lettura,
   * l'operatore decide con resolvePecReview.
   */
  async getPendingPecReview(campaignId: string): Promise<Array<{
    recipientId: string;
    fullName: string | null;
    codiceFiscale: string;
    pecOriginale: string | null;
    pecTrovata: string | null;
  }>> {
    const recipients = await this.recipientRepo.find({
      where: { campaignId, status: RecipientStatus.PENDING_REVIEW },
      select: { id: true, fullName: true, codiceFiscale: true, pec: true, inadCheck: true },
    });
    return recipients.map((r) => ({
      recipientId: r.id,
      fullName: r.fullName,
      codiceFiscale: r.codiceFiscale,
      pecOriginale: r.inadCheck?.originalAddress ?? r.pec,
      pecTrovata: r.inadCheck?.foundAddress ?? null,
    }));
  }

  /**
   * Decisione operatore su un destinatario PENDING_REVIEW: mantenere la PEC
   * già su file o usare quella trovata da Registro Imprese. In entrambi i
   * casi sblocca l'invio (status torna PENDING, poi createAttemptsAndEnqueue
   * lo porta a QUEUED come un lancio normale per questo solo destinatario) —
   * mai un retry: è il PRIMO attempt per questo destinatario.
   */
  async resolvePecReview(campaignId: string, recipientId: string, useFoundAddress: boolean): Promise<{ requeued: true }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipient = await this.recipientRepo.findOne({ where: { id: recipientId } });
    if (!recipient || recipient.campaignId !== campaignId) {
      throw new NotFoundException(`Recipient ${recipientId} non trovato in questa campagna`);
    }
    if (recipient.status !== RecipientStatus.PENDING_REVIEW) {
      throw new BadRequestException('Destinatario non in attesa di revisione PEC');
    }

    const foundAddress = recipient.inadCheck?.foundAddress ?? null;
    await this.recipientRepo.update(
      { id: recipientId },
      {
        status: RecipientStatus.PENDING,
        ...(useFoundAddress && foundAddress ? { pec: foundAddress } : {}),
      },
    );

    await this.createAttemptsAndEnqueue(campaign, [{ id: recipientId }]);

    // Stesso pattern di retryRecipient: se il resto della campagna era già
    // arrivato a COMPLETED/FAILED mentre questo destinatario restava in
    // attesa di revisione, riaprirla — checkAndComplete la richiuderà da
    // sola quando anche questo attempt sarà terminale.
    if (campaign.status === CampaignStatus.COMPLETED || campaign.status === CampaignStatus.FAILED) {
      await this.campaignRepo.update({ id: campaignId }, { status: CampaignStatus.QUEUED, completedAt: null });
    }

    return { requeued: true };
  }

  /**
   * Corregge l'indirizzo fisico di un singolo destinatario FAILED (es.
   * GlobalCom "Impossibile validare l'indirizzo", CAP/via non riconosciuti)
   * e lo rimette subito in coda — un solo giro per non lasciare la
   * correzione "salvata ma non ritentata". Scrive le colonne mappate da
   * `channelConfig.physicalAddressConfig` (stesse lette da
   * `resolvePhysicalAddress`, sia POSTAL che SEND): se la campagna non ha
   * ancora un mapping indirizzo (caricamento originale senza colonne
   * indirizzo dedicate, es. solo CF+contatti), ne crea uno nuovo puntato su
   * chiavi extraData dedicate — self-bootstrap, nessuna colonna CSV da
   * modificare a mano.
   */
  async updateRecipientAddressAndRetry(
    campaignId: string,
    recipientId: string,
    dto: { address: string; municipality: string; zip?: string; province?: string; country?: string; fullName?: string },
  ): Promise<{ requeued: true; attemptId: string }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    if (campaign.channelType !== 'POSTAL' && campaign.channelType !== 'SEND') {
      throw new BadRequestException('Correzione indirizzo disponibile solo per campagne POSTAL o SEND');
    }

    const countryRaw = (dto.country || '').trim();
    const matchedCountry = countryRaw ? matchCountry(countryRaw) : null;
    const isForeign = !!matchedCountry && matchedCountry !== 'Italia';
    if (!isForeign && !dto.province?.trim()) {
      throw new BadRequestException('La provincia è obbligatoria per gli indirizzi italiani');
    }
    // Uno dei 5 comuni italiani noti oltre 30 caratteri (vedi
    // abbreviateLongMunicipality) → forma abbreviata applicata qui,
    // nessun blocco. Qualunque altro caso oltre soglia resta bloccato
    // come prima (nome comune non mappato).
    dto.municipality = abbreviateLongMunicipality(dto.municipality.trim());
    if (dto.municipality.length > 30) {
      throw new BadRequestException('La città non può superare i 30 caratteri');
    }

    const recipient = await this.recipientRepo.findOne({ where: { id: recipientId } });
    if (!recipient || recipient.campaignId !== campaignId) {
      throw new NotFoundException(`Recipient ${recipientId} non trovato in questa campagna`);
    }

    let cfg = campaign.channelConfig?.['physicalAddressConfig'] as
      | { enabled: boolean; addressColumn: string; municipalityColumn: string; zipColumn?: string; provinceColumn?: string; countryColumn?: string }
      | undefined;
    if (!cfg?.enabled) {
      cfg = {
        enabled: true,
        addressColumn: '_editAddress',
        municipalityColumn: '_editMunicipality',
        zipColumn: '_editZip',
        provinceColumn: '_editProvince',
        countryColumn: '_editCountry',
      };
    } else if (!cfg.countryColumn) {
      // Mapping esistente (bulk originale) senza colonna paese: nessun CSV
      // aveva un indirizzo estero al momento del caricamento — aggiungiamo
      // solo qui la colonna dedicata, senza toccare le altre già in uso.
      cfg = { ...cfg, countryColumn: '_editCountry' };
    }
    campaign.channelConfig = { ...campaign.channelConfig, physicalAddressConfig: cfg };
    await this.campaignRepo.save(campaign);

    const extraData = { ...recipient.extraData };
    extraData[cfg.addressColumn] = dto.address;
    extraData[cfg.municipalityColumn] = dto.municipality;
    if (cfg.zipColumn) extraData[cfg.zipColumn] = dto.zip ?? '';
    if (cfg.provinceColumn) extraData[cfg.provinceColumn] = dto.province ?? '';
    if (cfg.countryColumn) extraData[cfg.countryColumn] = dto.country ?? '';
    // _QueryDeepPartialEntity non gestisce bene un index signature generico (Record<string, unknown>)
    // su colonna jsonb (vedi launchTestSend/channelConfig sopra).
    const updateFields: Record<string, unknown> = { extraData };
    if (dto.fullName?.trim()) updateFields.fullName = dto.fullName.trim();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- vedi nota sopra su extraData/_QueryDeepPartialEntity
    await this.recipientRepo.update(recipientId, updateFields as any);

    // Un errore di consegna POSTAL post-accettazione (es. GlobalCom
    // "Impossibile validare l'indirizzo", CodiceErrore reale su un attempt
    // che resta comunque status=SUCCESS — vedi gotcha CLAUDE.md "CodiceErrore
    // non legato allo Stato") non fa mai transitare recipient.status a
    // FAILED: nessun demone lo fa oggi. retryRecipient() richiede FAILED, quindi
    // qui — SOLO in risposta a un'azione esplicita dell'operatore (salva
    // correzione indirizzo), mai in automatico — forziamo la transizione prima
    // del retry, aggiornando i contatori campagna coerentemente.
    if (recipient.status !== RecipientStatus.FAILED) {
      await this.recipientRepo.update(recipientId, { status: RecipientStatus.FAILED });
      if (recipient.status === RecipientStatus.SENT) {
        await this.campaignRepo.decrement({ id: campaignId }, 'sentCount', 1);
      }
      await this.campaignRepo.increment({ id: campaignId }, 'failedCount', 1);
    }

    return this.retryRecipient(campaignId, recipientId);
  }

  /**
   * Ricontrollo manuale stato GlobalCom per l'ultimo attempt POSTAL di un
   * destinatario — caso reale: raccomandata `Errore` corretta a mano sul
   * portale GlobalCom (mai tramite un nostro retry), quindi mai più
   * ripollata dal cron perché già a stato terminale con costo calcolato
   * (vedi PostalStatusSyncService.handleCron). Nessuna modifica a
   * recipient.status/attempt.status: solo postalStatus/costCents, stesso
   * identico effetto di un giro di poll automatico ma su richiesta esplicita.
   */
  async refreshPostalStatus(campaignId: string, recipientId: string): Promise<{ changed: boolean; postalStatus: string | null }> {
    const recipient = await this.recipientRepo.findOne({ where: { id: recipientId } });
    if (!recipient || recipient.campaignId !== campaignId) {
      throw new NotFoundException(`Recipient ${recipientId} non trovato in questa campagna`);
    }
    const lastAttempt = await this.attemptRepo.findOne({
      where: { recipientId, channelType: 'POSTAL' },
      order: { attemptNumber: 'DESC' },
    });
    if (!lastAttempt) throw new BadRequestException('Nessun tentativo POSTAL per questo destinatario');

    return this.postalStatusSync.refreshOne(lastAttempt.id);
  }

  /**
   * Aggancio manuale IDPRO GlobalCom su un attempt SPECIFICO (attemptNumber
   * esplicito, mai "l'ultimo" implicito) — un destinatario può avere più
   * tentativi POSTAL, e più di uno può essere senza IDPRO: l'operatore deve
   * poter scegliere a quale riga dello storico agganciarlo, non solo
   * all'ultimo. Caso reale: invio davvero arrivato a GlobalCom (l'operatore
   * lo trova cercando a mano sul portale), ma il nostro attempt è rimasto
   * senza postalTrackingId per un bug di mapping (`isGoodExistingSubmission`/
   * dedup, vedi postal.strategy.ts) o un fallimento di parsing risposta.
   * Non tocca status/postalStatus da solo: dopo aver scritto l'IDPRO,
   * richiama subito refreshOne() per validarlo contro GlobalCom (se l'IDPRO
   * è sbagliato/inesistente, dettagliDocumento fallisce e l'errore risale
   * al chiamante — niente salvato a metà).
   */
  async attachPostalTrackingId(campaignId: string, recipientId: string, attemptNumber: number, idPro: string): Promise<{ changed: boolean; postalStatus: string | null }> {
    const trimmed = idPro.trim();
    if (!trimmed) throw new BadRequestException('IDPRO obbligatorio');

    const recipient = await this.recipientRepo.findOne({ where: { id: recipientId } });
    if (!recipient || recipient.campaignId !== campaignId) {
      throw new NotFoundException(`Recipient ${recipientId} non trovato in questa campagna`);
    }
    const attempt = await this.attemptRepo.findOne({
      where: { recipientId, channelType: 'POSTAL', attemptNumber },
    });
    if (!attempt) throw new NotFoundException(`Tentativo #${attemptNumber} POSTAL non trovato per questo destinatario`);
    if (attempt.postalTrackingId) {
      throw new BadRequestException(`Questo tentativo ha già un IDPRO salvato (${attempt.postalTrackingId}) — usa "Ricontrolla stato" per aggiornarlo, non un aggancio manuale`);
    }

    await this.attemptRepo.update(attempt.id, { postalTrackingId: trimmed });
    const result = await this.postalStatusSync.refreshOne(attempt.id);

    // L'IDPRO è stato validato da GlobalCom (refreshOne non ha lanciato) — se
    // l'attempt era FAILED lato nostro (es. eccezione dopo una chiamata SOAP
    // che in realtà era passata), non è più un fallimento: era solo il nostro
    // stato locale a non saperlo. Promuove a SUCCESS e allinea recipient/
    // contatori campagna, stesso pattern (invertito) di updateRecipientAddressAndRetry.
    // Senza questo, il destinatario resta FAILED in ogni report/breakdown pur
    // avendo un invio reale accettato, e retryRecipient() (gate su FAILED)
    // permetterebbe un secondo invio reale — rischio doppia spedizione.
    if (attempt.status === AttemptStatus.FAILED) {
      await this.attemptRepo.update(attempt.id, { status: AttemptStatus.SUCCESS });
      if (recipient.status === RecipientStatus.FAILED) {
        await this.recipientRepo.update(recipientId, { status: RecipientStatus.SENT });
        await this.campaignRepo.decrement({ id: campaignId }, 'failedCount', 1);
        await this.campaignRepo.increment({ id: campaignId }, 'sentCount', 1);
      }
    }

    return result;
  }

  /**
   * Reset di massa per l'intera campagna — vedi PostalStatusSyncService.resetErrorsForRecheck
   * per il razionale (raccomandate corrette a mano su GlobalCom, il cron non
   * le ripolla più da sola perché già a stato terminale).
   */
  async resetPostalErrorsForRecheck(campaignId: string): Promise<{ resetCount: number }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    if (campaign.channelType !== 'POSTAL') {
      throw new BadRequestException('Ricontrollo stato disponibile solo per campagne POSTAL');
    }
    return this.postalStatusSync.resetErrorsForRecheck(campaignId);
  }

  /**
   * Id dei destinatari che la vista "Destinatari" mostra per questi filtri
   * (stessa where di getRecipientStats, senza paginazione). Usata dal
   * reinvio: l'insieme scansionato deve coincidere con quello a schermo.
   */
  async findRecipientIdsByFilter(campaignId: string, f: RecipientListFilters): Promise<string[]> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    const qb = this.recipientRepo.createQueryBuilder('r').select('r.id', 'id').where('r.campaignId = :campaignId', { campaignId });
    this.applyRecipientFilters(qb, campaign, f);
    const rows: Array<{ id: string }> = await qb.getRawMany();
    return rows.map((r) => r.id);
  }

  private applyRecipientFilters(qb: SelectQueryBuilder<Recipient>, campaign: Campaign, f: RecipientListFilters): void {
    const { search, status, deliveryStatus, tags, hasDownload, postalDeliveryStatus, downloadChannels } = f;
    if (f.resent === 'yes') qb.andWhere(RESENT_EXISTS_SQL);
    else if (f.resent === 'no') qb.andWhere(`NOT ${RESENT_EXISTS_SQL}`);
    if (search && search.trim()) {
      // Anche OCR / External ID e numero raccomandata.
      qb.andWhere(`(${foldedLikeSql('r.fullName', 'search')} OR r.codiceFiscale ILIKE :search OR ${identifierSearchSql('r', 'CAST(:searchExtCol AS text)', 'search')})`, {
        search: containsPattern(search),
        searchExtCol: externalIdColumnOf(campaign),
      });
    }
    const tracksRead = READ_STATUS_CHANNELS.includes(campaign.channelType);
    const isPostal = campaign.channelType === 'POSTAL';
    const isSend = campaign.channelType === 'SEND';
    if (isSend && status === SEND_STATUS_DEPOSITED) {
      qb.andWhere(`r.status = 'sent' AND ${SEND_LATEST_IUN_SQL}`);
    } else if (isSend && status === SEND_STATUS_REQUESTED) {
      qb.andWhere(`r.status = 'sent' AND NOT ${SEND_LATEST_IUN_SQL}`);
    } else if (isSend && status === SEND_STATUS_PROTOCOLLED) {
      qb.andWhere(`r.status = 'queued' AND ${SEND_PROTOCOL_SQL}`);
    } else if (status === READ_STATUS && tracksRead) {
      qb.andWhere('r.status = :status', { status: 'sent' });
      qb.andWhere(HAS_DOWNLOAD_SQL);
    } else if (status === 'failed' && isPostal) {
      // Errore GlobalCom dopo l'accettazione: mostrato Fallito, recipient.status resta sent.
      qb.andWhere(`(r.status = 'failed' OR (r.status = 'sent' AND ${POSTAL_GLOBALCOM_ERROR_SQL}))`);
    } else if (status) {
      qb.andWhere('r.status = :status', { status });
      // "Inviato" su canale digitale = inviato e non ancora letto.
      if (status === 'sent' && tracksRead) qb.andWhere(`NOT ${HAS_DOWNLOAD_SQL}`);
      if (status === 'sent' && isPostal) qb.andWhere(`NOT ${POSTAL_GLOBALCOM_ERROR_SQL}`);
    }
    // POSTAL: "Stato documento" = esito legale. Il valore del filtro è un
    // codice esito, mai un postal_status grezzo.
    const legalFilter = isPostal && isPostalLegalOutcome(deliveryStatus);
    if (legalFilter) {
      qb.andWhere(`${postalLegalOutcomeSql(hasPostalArTracking(campaign))} = :legalOutcome`, { legalOutcome: deliveryStatus });
    }
    const rawDeliveryStatus = legalFilter ? undefined : deliveryStatus;
    // Dirottato INAD: mai un postal_status/postal_delivery_status reale
    // sull'attempt (che è su PEC, non POSTAL) — filtro diretto sul flag
    // Recipient.inadCheck.diverted, stesso identico criterio usato per
    // contarli in getRecipientFilterOptions. Esclude i due rami EXISTS
    // sotto (mai valori reali per 'DirottatoAPec' su na.send_status/
    // na.postal_status/na.postal_delivery_status — combinati in AND
    // darebbero sempre zero risultati).
    if (rawDeliveryStatus === 'DirottatoAPec' || postalDeliveryStatus === 'DirottatoAPec') {
      qb.andWhere(`(r.inad_check->>'diverted')::boolean = true`);
    }
    if (rawDeliveryStatus === PENDING_DELIVERY_STATUS_SENTINEL) {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM notification_attempts na
          WHERE na.recipient_id = r.id
            AND na.attempt_number = (SELECT MAX(na2.attempt_number) FROM notification_attempts na2 WHERE na2.recipient_id = r.id)
            AND na.channel_type = :campaignChannelType AND na.status = 'success' AND na.send_status IS NULL AND na.postal_status IS NULL
        )`,
        { campaignChannelType: campaign.channelType },
      );
    } else if (rawDeliveryStatus && rawDeliveryStatus !== 'DirottatoAPec') {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM notification_attempts na
          WHERE na.recipient_id = r.id
            AND na.attempt_number = (SELECT MAX(na2.attempt_number) FROM notification_attempts na2 WHERE na2.recipient_id = r.id)
            AND (na.send_status = :deliveryStatus OR na.postal_status = :deliveryStatus)
        )`,
        { deliveryStatus: rawDeliveryStatus },
      );
    }
    if (postalDeliveryStatus === POSTAL_DELIVERY_PENDING_SENTINEL) {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM notification_attempts na
          WHERE na.recipient_id = r.id
            AND na.attempt_number = (SELECT MAX(na2.attempt_number) FROM notification_attempts na2 WHERE na2.recipient_id = r.id)
            AND na.channel_type = :campaignChannelType AND na.status != 'failed' AND na.postal_delivery_status IS NULL
        )`,
        { campaignChannelType: campaign.channelType },
      );
    } else if (postalDeliveryStatus === 'AppIoSostituito') {
      // Bucket sintetico (getRecipientFilterOptions): postal_status='AppIoSostituito',
      // mai un postal_delivery_status reale (mai spedito a GlobalCom) — il
      // ramo generico sotto (match su na.postal_delivery_status) darebbe
      // sempre zero risultati per questo valore, stesso identico criterio
      // usato per calcolare il conteggio nel dropdown.
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM notification_attempts na
          WHERE na.recipient_id = r.id
            AND na.attempt_number = (SELECT MAX(na2.attempt_number) FROM notification_attempts na2 WHERE na2.recipient_id = r.id)
            AND na.channel_type = :campaignChannelType AND na.postal_status = 'AppIoSostituito'
        )`,
        { campaignChannelType: campaign.channelType },
      );
    } else if (postalDeliveryStatus === 'NonTracciato') {
      // Bucket sintetico: nessuna AR configurata, postal_delivery_status
      // resta sempre NULL per design (mai un evento di tracciamento fisico
      // possibile) — stesso criterio di pendingPostalDeliveryRow in
      // getRecipientFilterOptions, mai il match letterale sotto.
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM notification_attempts na
          WHERE na.recipient_id = r.id
            AND na.attempt_number = (SELECT MAX(na2.attempt_number) FROM notification_attempts na2 WHERE na2.recipient_id = r.id)
            AND na.channel_type = :campaignChannelType AND na.status != 'failed' AND na.postal_delivery_status IS NULL
            AND (na.postal_status IS NULL OR na.postal_status != 'AppIoSostituito')
        )`,
        { campaignChannelType: campaign.channelType },
      );
    } else if (postalDeliveryStatus === POSTE_DELIVERED_BUCKET) {
      // Bucket sintetico verifica Poste — mai un postal_delivery_status reale.
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM notification_attempts na
          WHERE na.recipient_id = r.id
            AND na.attempt_number = (SELECT MAX(na2.attempt_number) FROM notification_attempts na2 WHERE na2.recipient_id = r.id)
            AND ${posteDeliveredSql('na')}
        )`,
      );
    } else if (postalDeliveryStatus && postalDeliveryStatus !== 'DirottatoAPec') {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM notification_attempts na
          WHERE na.recipient_id = r.id
            AND na.attempt_number = (SELECT MAX(na2.attempt_number) FROM notification_attempts na2 WHERE na2.recipient_id = r.id)
            AND na.postal_delivery_status = :postalDeliveryStatus
            AND NOT ${posteDeliveredSql('na')}
        )`,
        { postalDeliveryStatus },
      );
    }

    if (tags?.includes('diverted')) {
      qb.andWhere(`(r.inad_check->>'diverted')::boolean = true`);
    }
    if (tags?.includes('primary')) {
      qb.andWhere(`COALESCE((r.inad_check->>'diverted')::boolean, false) = false`);
    }
    if (tags?.includes('posteChecked')) {
      qb.andWhere(POSTE_CHECKED_SQL);
    }
    if (tags?.includes('appio')) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM notification_attempts na WHERE na.recipient_id = r.id AND na.response_payload -> 'appIo' IS NOT NULL)`,
      );
    }
    if (hasDownload === 'yes') {
      qb.andWhere(HAS_DOWNLOAD_SQL);
    } else if (hasDownload === 'no') {
      qb.andWhere(`NOT ${HAS_DOWNLOAD_SQL}`);
    }
    if (downloadChannels === DOWNLOAD_NONE_SENTINEL) {
      qb.andWhere(`NOT ${HAS_DOWNLOAD_SQL}`);
    } else if (downloadChannels) {
      // Combinazione ESATTA (mai "almeno"): un destinatario con App IO + PEC
      // non deve comparire filtrando solo "App IO" — stesso criterio di
      // aggregazione di getDownloadCombinationStats/getRecipientFilterOptions.
      qb.andWhere(
        `(SELECT string_agg(DISTINCT de.channel, '+' ORDER BY de.channel) FROM download_events de WHERE de.recipient_id = r.id) = :downloadChannels`,
        { downloadChannels },
      );
    }
  }

  async getRecipientStats(
    campaignId: string,
    page: number,
    pageSize: number,
    search?: string,
    status?: string,
    deliveryStatus?: string,
    tags?: string[],
    hasDownload?: string,
    postalDeliveryStatus?: string,
    sortBy?: string,
    sortDir?: string,
    downloadChannels?: string,
    resent?: string,
  ): Promise<RecipientStatsPageDto> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const qb = this.recipientRepo
      .createQueryBuilder('r')
      .select([
        'r.id', 'r.fullName', 'r.codiceFiscale', 'r.email', 'r.pec', 'r.status',
        'r.downloadCount', 'r.firstDownloadedAt', 'r.lastDownloadedAt', 'r.attachmentDeletedAt',
        'r.inadCheck', 'r.signatureCheck',
      ])
      .where('r.campaignId = :campaignId', { campaignId });

    this.applyRecipientFilters(qb, campaign, { search, status, deliveryStatus, tags, hasDownload, postalDeliveryStatus, downloadChannels, resent });
    const isPostal = campaign.channelType === 'POSTAL';

    const dir = sortDir?.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';

    if (sortBy === 'alphabetical' || sortBy === 'name') {
      qb.orderBy("COALESCE(NULLIF(TRIM(r.fullName), ''), r.codiceFiscale)", dir);
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    } else if (sortBy === 'contacts') {
      qb.orderBy("COALESCE(NULLIF(TRIM(r.email), ''), NULLIF(TRIM(r.pec), ''))", dir, 'NULLS LAST');
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    } else if (sortBy === 'protocol') {
      qb.orderBy(
        `(SELECT na.protocol_number FROM notification_attempts na WHERE na.recipient_id = r.id AND na.protocol_number IS NOT NULL ORDER BY na.attempt_number DESC LIMIT 1)`,
        dir,
        'NULLS LAST',
      );
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    } else if (sortBy === 'status') {
      qb.orderBy('r.status', dir);
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    } else if (sortBy === 'iun') {
      qb.orderBy(
        `(SELECT na.iun FROM notification_attempts na WHERE na.recipient_id = r.id AND na.iun IS NOT NULL ORDER BY na.attempt_number DESC LIMIT 1)`,
        dir,
        'NULLS LAST',
      );
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    } else if (sortBy === 'sendStatus') {
      qb.orderBy(
        `(SELECT na.send_status FROM notification_attempts na WHERE na.recipient_id = r.id AND na.send_status IS NOT NULL ORDER BY na.attempt_number DESC LIMIT 1)`,
        dir,
        'NULLS LAST',
      );
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    } else if (sortBy === 'postalStatus') {
      if (isPostal) {
        qb.orderBy(postalLegalOutcomeSql(hasPostalArTracking(campaign)), dir);
      } else {
        qb.orderBy(
          `(SELECT na.postal_status FROM notification_attempts na WHERE na.recipient_id = r.id AND na.postal_status IS NOT NULL ORDER BY na.attempt_number DESC LIMIT 1)`,
          dir,
          'NULLS LAST',
        );
      }
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    } else if (sortBy === 'postalDeliveryStatus') {
      qb.orderBy(
        `(SELECT na.postal_delivery_status FROM notification_attempts na WHERE na.recipient_id = r.id AND na.postal_delivery_status IS NOT NULL ORDER BY na.attempt_number DESC LIMIT 1)`,
        dir,
        'NULLS LAST',
      );
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    } else if (sortBy === 'updatedAt') {
      // notification_attempts non ha colonna updated_at (solo created_at,
      // send_status_updated_at, postal_status_updated_at) — bug reale: la
      // versione precedente referenziava na.updated_at, colonna inesistente,
      // Postgres rigettava la query con HTTP 500 silenzioso lato frontend
      // (nessun ordinamento visibile, nessun errore mostrato). sent_at è il
      // fallback corretto per EMAIL/PEC/APP_IO (quando l'attempt è stato
      // realmente inviato), created_at ultimo fallback (sempre presente).
      if (campaign.channelType === 'SEND') {
        // Colonna "Stato SEND dal": stessa data mostrata (sendStatusSince
        // dell'ultimo tentativo), non il momento in cui il sync l'ha letta.
        qb.orderBy(
          `(SELECT ${sendStatusSinceSql('na')} FROM notification_attempts na WHERE na.recipient_id = r.id ORDER BY na.attempt_number DESC LIMIT 1)`,
          dir,
          'NULLS LAST',
        );
      } else {
        qb.orderBy(
          `COALESCE((SELECT MAX(COALESCE(na.postal_status_updated_at, na.send_status_updated_at, na.sent_at, na.created_at)) FROM notification_attempts na WHERE na.recipient_id = r.id), r.created_at)`,
          dir,
          'NULLS LAST',
        );
      }
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    } else if (sortBy === 'download') {
      qb.orderBy(DOWNLOAD_COUNT_SQL, dir);
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    } else if (sortBy === 'cost') {
      qb.orderBy(
        `(SELECT na.cost_cents FROM notification_attempts na WHERE na.recipient_id = r.id AND na.cost_cents IS NOT NULL ORDER BY na.attempt_number DESC LIMIT 1)`,
        dir,
        'NULLS LAST',
      );
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    } else {
      // Default: ordine deterministico per data creazione / id per evitare riordinamenti ad ogni polling
      qb.orderBy('r.createdAt', 'ASC');
      if (typeof qb.addOrderBy === 'function') qb.addOrderBy('r.id', 'ASC');
    }

    const [rawItems, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    const items: RecipientStatDto[] = rawItems;

    if (items.length > 0) {
      const recipientIds = items.map((r) => r.id);
      const attempts = (await this.attemptRepo.find({
        where: { recipientId: In(recipientIds) },
      })) || [];
      const latestByRecipient = new Map<string, NotificationAttempt>();
      const protocolByRecipient = new Map<string, { protocolNumber: number; protocolYear: number }>();
      for (const a of attempts) {
        const current = latestByRecipient.get(a.recipientId);
        if (!current || a.attemptNumber > current.attemptNumber) {
          latestByRecipient.set(a.recipientId, a);
        }
        if (a.protocolNumber !== null && a.protocolNumber !== undefined) {
          const currentProto = protocolByRecipient.get(a.recipientId);
          if (!currentProto) {
            protocolByRecipient.set(a.recipientId, { protocolNumber: a.protocolNumber, protocolYear: a.protocolYear! });
          }
        }
      }
      // Download mostrati in colonna: il maggiore tra contatore del link e
      // DownloadEvent (Portale/App IO non toccano il contatore).
      const downloadEvents = (await this.downloadEventRepo.find({
        where: { recipientId: In(recipientIds) },
        select: { recipientId: true, downloadedAt: true },
      })) || [];
      const eventsByRecipient = new Map<string, number>();
      const firstEventByRecipient = new Map<string, Date>();
      for (const e of downloadEvents) {
        eventsByRecipient.set(e.recipientId, (eventsByRecipient.get(e.recipientId) ?? 0) + 1);
        const prev = firstEventByRecipient.get(e.recipientId);
        if (e.downloadedAt && (!prev || e.downloadedAt < prev)) firstEventByRecipient.set(e.recipientId, e.downloadedAt);
      }
      const attemptsCountByRecipient = new Map<string, number>();
      for (const a of attempts) attemptsCountByRecipient.set(a.recipientId, (attemptsCountByRecipient.get(a.recipientId) ?? 0) + 1);
      const posteByAttempt = await this.loadPosteTrackingByAttempt(
        [...latestByRecipient.values()].filter((a) => a.channelType === 'POSTAL').map((a) => a.id),
      );
      for (const item of items) {
        item.downloadCount = Math.max(item.downloadCount ?? 0, eventsByRecipient.get(item.id) ?? 0);
        // Primo download da qualunque fonte (link email/PEC o evento portale/App IO).
        const firstEvent = firstEventByRecipient.get(item.id) ?? null;
        const firstLink = item.firstDownloadedAt ?? null;
        item.firstReadAt = firstEvent && firstLink ? (firstEvent < firstLink ? firstEvent : firstLink) : (firstEvent ?? firstLink);
        item.attemptsCount = attemptsCountByRecipient.get(item.id) ?? 0;
        const latest = latestByRecipient.get(item.id);
        item.sentAt = latest?.sentAt ?? null;
        item.lastError = latest?.status === AttemptStatus.FAILED ? (latest.errorMessage ?? null) : null;
        if (latest) {
          item.iun = latest.iun;
          item.sendStatus = latest.sendStatus;
          item.sendStatusUpdatedAt = latest.sendStatusUpdatedAt;
          item.sendStatusSince = sendStatusSince(latest.sendStatus, latest.sendStatusHistory, latest.sendStatusUpdatedAt);
          item.sendLastCheckedAt = latest.sendLastCheckedAt;
          item.sendLegalAt = sendLegalDateOf(latest.sendStatusHistory);
          item.sendEntityLegalAt = sendEntityLegalDateOf(latest.sendStatusHistory);
          const protoFallback = protocolByRecipient.get(item.id);
          item.protocolNumber = latest.protocolNumber ?? protoFallback?.protocolNumber ?? null;
          item.protocolYear = latest.protocolYear ?? protoFallback?.protocolYear ?? null;
          item.postalTrackingId = latest.postalTrackingId;
          item.postalStatus = latest.postalStatus;
          item.postalStatusUpdatedAt = latest.postalStatusUpdatedAt;
          item.postalDeliveryStatus = latest.postalDeliveryStatus;
          item.postalDeliveryCode = latest.postalDeliveryCode;
          item.postalDeliveryDate = latest.postalDeliveryDate;
          item.postalAcceptanceId = latest.postalAcceptanceId;
          const poste = posteByAttempt.get(latest.id);
          item.posteVerificationStatus = poste?.status ?? null;
          item.posteDeliveredAt = poste?.deliveredAt ?? null;
          item.costCents = latest.costCents ?? null;
        }
        if (isPostal) {
          const poste = latest ? posteByAttempt.get(latest.id) : undefined;
          const legal = postalLegalOutcome({
            diverted: !!item.inadCheck?.diverted,
            arTracking: hasPostalArTracking(campaign),
            attempt: latest ?? null,
            poste: poste ? { status: poste.status, outcomeAt: poste.outcomeAt ?? null } : null,
          });
          item.legalOutcome = legal.outcome;
          item.legalOutcomeReason = legal.reason;
          item.legalOutcomeAt = legal.at;
          if (item.status === 'sent' && latest?.postalStatus === 'Errore') {
            item.status = 'failed';
            item.lastError = item.lastError ?? legal.reason;
          }
        }
      }

      // «Rimandato»: campagna di reinvio in cui la riga è stata inviata, anche
      // con esito fallito (la più recente). Stessa regola di RESENT_EXISTS_SQL.
      const resentRows = ((await this.recipientRepo.query(
        `SELECT DISTINCT ON (r.id) r.id AS "recipientId", rc.id AS id, rc.name AS name
         FROM recipients r JOIN recipients rr ON ${RESEND_REF_INDEX_PREDICATE('rr')} AND rr.extra_data->>'${RESEND_REF_KEY}' = r.id::text
         JOIN campaigns rc ON rc.id = rr.campaign_id
         WHERE r.id = ANY($1::uuid[]) AND rr.status IN ('sent', 'failed') AND rc.is_test = false
         ORDER BY r.id, rr.created_at DESC`,
        [recipientIds],
      )) as Array<{ recipientId: string; id: string; name: string }> | undefined) ?? [];
      const resentBy = new Map(resentRows.map((row) => [row.recipientId, { id: row.id, name: row.name }]));
      for (const item of items) item.resentCampaign = resentBy.get(item.id) ?? null;
    }

    return { campaignId, page, pageSize, total, items };
  }

  /**
   * Valori distinti REALMENTE presenti tra i destinatari di questa campagna
   * (non l'intero enum) — popola le select filtro "Stato Notifica"/"Stato
   * Consegna" senza mostrare opzioni che non produrrebbero mai risultati.
   */
  async getRecipientFilterOptions(campaignId: string): Promise<{
    statuses: Array<{ value: string; count: number }>;
    deliveryStatuses: Array<{ value: string; count: number }>;
    postalDeliveryStatuses: Array<{ value: string; count: number }>;
    /** Destinatari con almeno una risposta valida del tracking Poste (tag posteChecked). */
    posteCheckedCount: number;
    /** Destinatari rimandati (reinvio partito): il filtro «Reinvio» compare solo se > 0. */
    resentCount: number;
    downloadChannelCombos: Array<{ value: string; count: number }>;
  }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    // Canali digitali: "read" (inviato + download) separato da "sent" nella
    // stessa query, stesso criterio HAS_DOWNLOAD_SQL del filtro.
    // POSTAL: "failed" include gli Errore GlobalCom dopo l'accettazione
    // (derivato, recipient.status resta sent).
    const statusExpr = READ_STATUS_CHANNELS.includes(campaign.channelType)
      ? `CASE WHEN r.status = 'sent' AND ${HAS_DOWNLOAD_SQL} THEN '${READ_STATUS}' ELSE r.status::text END`
      : campaign.channelType === 'POSTAL'
        ? `CASE WHEN r.status = 'sent' AND ${POSTAL_GLOBALCOM_ERROR_SQL} THEN 'failed' ELSE r.status::text END`
        : campaign.channelType === 'SEND'
          ? SEND_RECIPIENT_STATUS_SQL
          : 'r.status';
    const statusRows = await this.recipientRepo
      .createQueryBuilder('r')
      .select(statusExpr, 'value')
      .addSelect('COUNT(r.id)', 'count')
      .where('r.campaignId = :campaignId', { campaignId })
      .groupBy(statusExpr)
      .getRawMany<{ value: string; count: string }>();

    const deliveryRows = await this.recipientRepo
      .createQueryBuilder('r')
      .select('COALESCE(la.send_status, la.postal_status)', 'value')
      .addSelect('COUNT(r.id)', 'count')
      .leftJoin(
        `(SELECT DISTINCT ON (recipient_id) recipient_id, send_status, postal_status
          FROM notification_attempts ORDER BY recipient_id, attempt_number DESC)`,
        'la',
        'la.recipient_id = r.id',
      )
      .where('r.campaignId = :campaignId', { campaignId })
      .andWhere('COALESCE(la.send_status, la.postal_status) IS NOT NULL')
      .groupBy('COALESCE(la.send_status, la.postal_status)')
      .getRawMany<{ value: string; count: string }>();

    // Bucket sintetico verifica Poste: stesso predicato di posteDeliveredSql,
    // così il conteggio del valore GlobalCom originale scala da solo.
    const postalDeliveryValueSql = `CASE WHEN ${posteDeliveredSql('la')} THEN '${POSTE_DELIVERED_BUCKET}' ELSE la.postal_delivery_status END`;
    const postalDeliveryRows = await this.recipientRepo
      .createQueryBuilder('r')
      .select(postalDeliveryValueSql, 'value')
      .addSelect('COUNT(r.id)', 'count')
      .leftJoin(
        `(SELECT DISTINCT ON (recipient_id) id, recipient_id, postal_status, postal_delivery_status
          FROM notification_attempts ORDER BY recipient_id, attempt_number DESC)`,
        'la',
        'la.recipient_id = r.id',
      )
      .where('r.campaignId = :campaignId', { campaignId })
      .andWhere('la.postal_delivery_status IS NOT NULL')
      .groupBy(postalDeliveryValueSql)
      .getRawMany<{ value: string; count: string }>();

    const pendingCount = await this.recipientRepo
      .createQueryBuilder('r')
      .leftJoin(
        `(SELECT DISTINCT ON (recipient_id) recipient_id, send_status, postal_status, status, channel_type
          FROM notification_attempts ORDER BY recipient_id, attempt_number DESC)`,
        'la',
        'la.recipient_id = r.id',
      )
      .where('r.campaignId = :campaignId', { campaignId })
      .andWhere(`la.channel_type = :campaignChannelType AND la.status = 'success' AND la.send_status IS NULL AND la.postal_status IS NULL`, { campaignChannelType: campaign.channelType })
      .getCount();

    // AR (ricevuta di ritorno) è l'unico meccanismo che genera eventi di
    // tracciamento fisico lato Poste: Agol la forza sempre, Raccomandata solo
    // col checkbox — stessa condizione di ricevutaDiRitorno in
    // postal.strategy.ts. Senza AR (Ordinaria, o Raccomandata senza
    // checkbox) un postal_delivery_status non arriverà MAI: quei destinatari
    // vanno nel bucket "NonTracciato", mai nel bucket "In corso" (che implica
    // un dato ancora atteso).
    const arTracking = campaign.channelType === 'POSTAL' ? hasPostalArTracking(campaign) : true;

    const pendingPostalDeliveryRow = await this.recipientRepo
      .createQueryBuilder('r')
      .leftJoin(
        `(SELECT DISTINCT ON (recipient_id) recipient_id, postal_delivery_status, postal_status, status, channel_type
          FROM notification_attempts ORDER BY recipient_id, attempt_number DESC)`,
        'la',
        'la.recipient_id = r.id',
      )
      .where('r.campaignId = :campaignId', { campaignId })
      // Un attempt "Sostituito da App IO" (esclusiva riuscita, mai spedito a
      // GlobalCom) non ha e non avrà mai un postal_delivery_status — va
      // escluso da qui, ha il suo bucket dedicato sotto.
      .andWhere(`la.channel_type = :campaignChannelType AND la.status != 'failed' AND la.postal_delivery_status IS NULL AND (la.postal_status IS NULL OR la.postal_status != 'AppIoSostituito')`, { campaignChannelType: campaign.channelType })
      .getCount();
    const pendingPostalDeliveryCount = arTracking ? pendingPostalDeliveryRow : 0;
    const nonTracciatoCount = arTracking ? 0 : pendingPostalDeliveryRow;

    const appIoSostituitoPostalDeliveryCount = await this.recipientRepo
      .createQueryBuilder('r')
      .leftJoin(
        `(SELECT DISTINCT ON (recipient_id) recipient_id, postal_status, channel_type
          FROM notification_attempts ORDER BY recipient_id, attempt_number DESC)`,
        'la',
        'la.recipient_id = r.id',
      )
      .where('r.campaignId = :campaignId', { campaignId })
      .andWhere(`la.channel_type = :campaignChannelType AND la.postal_status = 'AppIoSostituito'`, { campaignChannelType: campaign.channelType })
      .getCount();

    // Combinazione canali di download per destinatario — stesso principio del
    // grafico "Download Combinations" (getDownloadCombinationStats) ma qui
    // per-destinatario e senza la logica "notificato/opzione digitale" (il
    // filtro deve poter trovare QUALUNQUE destinatario con quella
    // combinazione esatta, non solo quelli notificati con successo).
    const downloadComboRows = await this.recipientRepo
      .createQueryBuilder('r')
      .select('combo.channels', 'value')
      .addSelect('COUNT(*)', 'count')
      .innerJoin(
        `(SELECT de.recipient_id, string_agg(DISTINCT de.channel, '+' ORDER BY de.channel) AS channels
          FROM download_events de GROUP BY de.recipient_id)`,
        'combo',
        'combo.recipient_id = r.id',
      )
      .where('r.campaignId = :campaignId', { campaignId })
      .groupBy('combo.channels')
      .getRawMany<{ value: string; count: string }>();

    const notDownloadedCount = await this.recipientRepo
      .createQueryBuilder('r')
      .where('r.campaignId = :campaignId', { campaignId })
      .andWhere(`NOT ${HAS_DOWNLOAD_SQL}`)
      .getCount();

    // Dirottati INAD (attempt reale su PEC, mai su POSTAL): stesso bucket
    // "DirottatoAPec" già usato in getPostalStatusBreakdown/
    // getPostalDeliveryStatusBreakdown — un dirottato non ha e non avrà mai
    // un postal_status/postal_delivery_status reale, quindi mai in
    // deliveryRows/postalDeliveryRows (letti dall'attempt); è un flag sul
    // Recipient, contato qui direttamente.
    const divertedCount = campaign.channelType === 'POSTAL'
      ? await this.recipientRepo
        .createQueryBuilder('r')
        .where('r.campaignId = :campaignId', { campaignId })
        .andWhere(`(r.inad_check->>'diverted')::boolean = true`)
        .getCount()
      : 0;

    // Query diretta sul repo verifica Poste (opzionale): nessun
    // createQueryBuilder in più, le spec esistenti ne mockano una sequenza fissa.
    const posteCheckedCount = campaign.channelType === 'POSTAL' && this.posteTrackingRepo
      ? Number(((await this.posteTrackingRepo.query(
        `SELECT COUNT(*)::int AS n FROM recipients r WHERE r.campaign_id = $1 AND ${POSTE_CHECKED_SQL}`,
        [campaignId],
      )) as Array<{ n: number }> | undefined)?.[0]?.n ?? 0)
      : 0;

    // POSTAL: "Stato documento" = esito legale. Query raw (niente
    // createQueryBuilder in più: le spec ne mockano una sequenza fissa).
    const legalOutcomeRows = campaign.channelType === 'POSTAL'
      ? ((await this.recipientRepo.query(
        `SELECT ${postalLegalOutcomeSql(hasPostalArTracking(campaign))} AS value, COUNT(*)::int AS count
         FROM recipients r WHERE r.campaign_id = $1 GROUP BY 1`,
        [campaignId],
      )) as Array<{ value: string; count: number }> | undefined) ?? []
      : null;

    // Dopo la query esito legale: le spec ne mockano i risultati in sequenza.
    const resentCount = Number(((await this.recipientRepo.query(
      `SELECT COUNT(*)::int AS n FROM recipients r WHERE r.campaign_id = $1 AND ${RESENT_EXISTS_SQL}`,
      [campaignId],
    )) as Array<{ n: number }> | undefined)?.[0]?.n ?? 0);

    return {
      statuses: statusRows.map((r) => ({ value: r.value, count: Number(r.count) })),
      deliveryStatuses: legalOutcomeRows
        ? legalOutcomeRows.map((r) => ({ value: r.value, count: Number(r.count) }))
        : [
          ...deliveryRows.map((r) => ({ value: r.value, count: Number(r.count) })),
          ...(pendingCount > 0 ? [{ value: PENDING_DELIVERY_STATUS_SENTINEL, count: pendingCount }] : []),
          ...(divertedCount > 0 ? [{ value: 'DirottatoAPec', count: divertedCount }] : []),
        ],
      postalDeliveryStatuses: [
        ...postalDeliveryRows.map((r) => ({ value: r.value, count: Number(r.count) })),
        ...(nonTracciatoCount > 0 ? [{ value: 'NonTracciato', count: nonTracciatoCount }] : []),
        ...(pendingPostalDeliveryCount > 0 ? [{ value: POSTAL_DELIVERY_PENDING_SENTINEL, count: pendingPostalDeliveryCount }] : []),
        ...(appIoSostituitoPostalDeliveryCount > 0 ? [{ value: 'AppIoSostituito', count: appIoSostituitoPostalDeliveryCount }] : []),
        ...(divertedCount > 0 ? [{ value: 'DirottatoAPec', count: divertedCount }] : []),
      ],
      posteCheckedCount,
      resentCount,
      downloadChannelCombos: [
        ...(notDownloadedCount > 0 ? [{ value: DOWNLOAD_NONE_SENTINEL, count: notDownloadedCount }] : []),
        ...downloadComboRows.map((r) => ({ value: r.value, count: Number(r.count) })),
      ],
    };
  }

  async getDownloadReportRows(campaignId: string): Promise<DownloadReportDto> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const rows = await this.recipientRepo.find({
      where: { campaignId },
      select: { id: true, codiceFiscale: true, fullName: true, email: true, pec: true, status: true, downloadCount: true, lastDownloadedAt: true, extraData: true },
      order: { createdAt: 'ASC' },
    });

    // Download da Portale Cittadino/App IO scrivono solo DownloadEvent (il
    // contatore del recipient lo aggiorna solo il link email/PEC): numero e
    // data ultimo download = il maggiore tra le due fonti.
    const eventRows = await this.downloadEventRepo
      .createQueryBuilder('de')
      .innerJoin('de.recipient', 'r')
      .select('de.recipientId', 'recipientId')
      .addSelect('COUNT(*)', 'count')
      .addSelect('MAX(de.downloadedAt)', 'last')
      .where('r.campaignId = :campaignId', { campaignId })
      .groupBy('de.recipientId')
      .getRawMany<{ recipientId: string; count: string; last: Date | string | null }>();
    const eventsByRecipient = new Map(eventRows.map((e) => [e.recipientId, e]));

    return { hasExternalId: rows.some((r) => resolveExternalId(campaign, r) !== null), rows: rows.map((r) => {
      const ev = eventsByRecipient.get(r.id);
      const evLast = ev?.last ? new Date(ev.last) : null;
      const last = [r.lastDownloadedAt, evLast].filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
      return {
        codiceFiscale: r.codiceFiscale,
        fullName: r.fullName,
        email: r.email,
        pec: r.pec,
        status: r.status,
        downloadCount: Math.max(r.downloadCount ?? 0, Number(ev?.count ?? 0)),
        lastDownloadedAt: last ? last.toISOString() : null,
        externalId: resolveExternalId(campaign, r),
      };
    }) };
  }

  async getSendStatusBreakdown(campaignId: string): Promise<SendStatusBreakdownDto[]> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipientIds = (await this.recipientRepo.find({ where: { campaignId }, select: { id: true } })).map((r) => r.id);
    if (recipientIds.length === 0) return [];

    // Stesso pattern di getRecipientStats: due query separate invece di
    // leftJoinAndSelect (bug TypeORM con orderBy+take su relazione per
    // stringa), riduzione "ultimo attempt per destinatario" in JS.
    const attempts = await this.attemptRepo.find({
      where: { recipientId: In(recipientIds), channelType: 'SEND' },
      select: { recipientId: true, attemptNumber: true, sendStatus: true, status: true },
    });

    const latestByRecipient = new Map<string, NotificationAttempt>();
    for (const a of attempts) {
      const current = latestByRecipient.get(a.recipientId);
      if (!current || a.attemptNumber > current.attemptNumber) latestByRecipient.set(a.recipientId, a);
    }

    const counts = new Map<string | null, number>();
    for (const a of latestByRecipient.values()) {
      const key = a.status === AttemptStatus.FAILED ? 'FAILED' : a.sendStatus;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    return Array.from(counts.entries()).map(([status, count]) => ({ status, count }));
  }

  async getSendReportRows(campaignId: string): Promise<SendReportDto> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipients = await this.recipientRepo.find({
      where: { campaignId },
      select: { id: true, codiceFiscale: true, fullName: true, extraData: true },
      order: { createdAt: 'ASC' },
    });
    if (recipients.length === 0) return { hasAppIoCoDelivery: false, hasExternalId: false, rows: [] };

    const recipientIds = recipients.map((r) => r.id);
    const attempts = await this.attemptRepo.find({
      where: { recipientId: In(recipientIds), channelType: 'SEND' },
    });

    const latestByRecipient = new Map<string, NotificationAttempt>();
    const firstByRecipient = new Map<string, NotificationAttempt>();
    const attemptsByRecipient = new Map<string, NotificationAttempt[]>();
    for (const a of attempts) {
      attemptsByRecipient.set(a.recipientId, [...(attemptsByRecipient.get(a.recipientId) ?? []), a]);
      const current = latestByRecipient.get(a.recipientId);
      if (!current || a.attemptNumber > current.attemptNumber) latestByRecipient.set(a.recipientId, a);
      // Segnale App IO esiste solo sul primo tentativo (mai ritentato),
      // stesso vincolo già documentato in getChannelBreakdown().
      if (a.attemptNumber === 1) firstByRecipient.set(a.recipientId, a);
    }

    const hasAppIoCoDelivery = !!resolveSecondaryAppIoConfig(campaign.channelConfig);

    const addressCfg = campaign.channelConfig?.['physicalAddressConfig'] as PhysicalAddressConfig | undefined;
    const rows: SendReportRowDto[] = recipients.map((r) => {
      const latest = latestByRecipient.get(r.id);
      const first = firstByRecipient.get(r.id);
      const appIo = hasAppIoCoDelivery
        ? ((first?.responsePayload as Record<string, unknown> | undefined)?.['appIo'] as { success?: boolean; error?: string } | undefined)
        : undefined;

      return {
        codiceFiscale: r.codiceFiscale,
        fullName: r.fullName,
        iun: latest?.iun ?? null,
        digitalDomicileType: latest?.sendDigitalDomicile?.type ?? null,
        digitalDomicileAddress: latest?.sendDigitalDomicile?.address ?? null,
        sendStatus: latest?.status === AttemptStatus.FAILED ? 'FAILED' : (latest?.sendStatus ?? null),
        sendStatusHistory: latest?.sendStatusHistory ?? [],
        ...reportPhysicalAddress(r, addressCfg),
        appIoOutcome: appIo ? { success: !!appIo.success, error: appIo.error ?? null } : null,
        externalId: resolveExternalId(campaign, r),
        sendDeliveryKind: latest ? sendDeliveryKind(latest.sendStatusHistory, latest.sendTimeline, latest.sendDigitalDomicile?.type) : null,
        sendRegisteredLetterCode: sendRegisteredLetterOf(latest?.sendTimeline),
        protocol: protocolOf(attemptsByRecipient.get(r.id) ?? []),
      };
    });

    return { hasAppIoCoDelivery, hasExternalId: rows.some((r) => r.externalId !== null), rows };
  }

  async getPostalStatusBreakdown(campaignId: string): Promise<PostalStatusBreakdownDto[]> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipients = await this.recipientRepo.find({ where: { campaignId }, select: { id: true, inadCheck: true } });
    if (recipients.length === 0) return [];
    const recipientIds = recipients.map((r) => r.id);
    // Dirottati INAD (attempt reale su PEC, mai su POSTAL): bucket dedicato,
    // mai esclusi dal totale — prima sparivano del tutto dal grafico,
    // "Totale" disallineato dal conteggio reale destinatari (bug reale
    // segnalato dal vivo).
    const divertedIds = new Set(recipients.filter((r) => r.inadCheck?.diverted).map((r) => r.id));

    const attempts = await this.attemptRepo.find({
      where: { recipientId: In(recipientIds), channelType: 'POSTAL' },
      select: { recipientId: true, attemptNumber: true, postalStatus: true, status: true },
    });

    const latestByRecipient = new Map<string, NotificationAttempt>();
    for (const a of attempts) {
      const current = latestByRecipient.get(a.recipientId);
      if (!current || a.attemptNumber > current.attemptNumber) latestByRecipient.set(a.recipientId, a);
    }

    const counts = new Map<string | null, number>();
    for (const rId of recipientIds) {
      const key = divertedIds.has(rId)
        ? 'DirottatoAPec'
        : (() => {
            const a = latestByRecipient.get(rId);
            return !a ? null : (a.status === AttemptStatus.FAILED ? 'FAILED' : a.postalStatus);
          })();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    return Array.from(counts.entries()).map(([status, count]) => ({ status, count }));
  }

  /** Righe verifica Poste per attempt id — mappa vuota senza repo o senza id. */
  private async loadPosteTrackingByAttempt(attemptIds: string[]): Promise<Map<string, PostalPosteTracking>> {
    if (!this.posteTrackingRepo || attemptIds.length === 0) return new Map();
    // Più righe per attempt SEND (una per raccomandata): in mappa resta la più recente.
    const rows = (await this.posteTrackingRepo.find({ where: { attemptId: In(attemptIds) }, order: { createdAt: 'ASC' } })) ?? [];
    return new Map(rows.map((r) => [r.attemptId, r]));
  }

  async getPostalDeliveryStatusBreakdown(campaignId: string): Promise<PostalStatusBreakdownDto[]> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipients = await this.recipientRepo.find({ where: { campaignId }, select: { id: true, inadCheck: true } });
    if (recipients.length === 0) return [];
    const recipientIds = recipients.map((r) => r.id);
    // Stesso principio di getPostalStatusBreakdown sopra: dirottati mai
    // esclusi, bucket dedicato — un dirottato non avrà mai un recapito
    // Poste (attempt reale su PEC), ma va comunque contato nel totale.
    const divertedIds = new Set(recipients.filter((r) => r.inadCheck?.diverted).map((r) => r.id));

    const attempts = await this.attemptRepo.find({
      where: { recipientId: In(recipientIds), channelType: 'POSTAL' },
      select: { id: true, recipientId: true, attemptNumber: true, postalDeliveryStatus: true, postalStatus: true, status: true },
    });

    const latestByRecipient = new Map<string, NotificationAttempt>();
    for (const a of attempts) {
      const current = latestByRecipient.get(a.recipientId);
      if (!current || a.attemptNumber > current.attemptNumber) latestByRecipient.set(a.recipientId, a);
    }
    const posteByAttempt = await this.loadPosteTrackingByAttempt([...latestByRecipient.values()].map((a) => a.id));

    const arTracking = hasPostalArTracking(campaign);
    const counts = new Map<string | null, number>();
    for (const rId of recipientIds) {
      if (divertedIds.has(rId)) {
        counts.set('DirottatoAPec', (counts.get('DirottatoAPec') ?? 0) + 1);
        continue;
      }
      const a = latestByRecipient.get(rId);
      // Sostituito da App IO esclusiva: mai spedito a GlobalCom, nessun
      // recapito Poste arriverà mai — va nel proprio bucket, mai in "In
      // corso" (null), altrimenti resta bloccato lì per sempre. Stesso
      // discorso per un servizio senza AR (Ordinaria): nessun evento di
      // tracciamento fisico esisterà mai, "In corso" indefinito sarebbe
      // fuorviante quanto il caso App IO — bucket "NonTracciato" dedicato.
      const key = !a
        ? null
        : a.status === AttemptStatus.FAILED
          ? 'FAILED'
          : a.postalStatus === 'AppIoSostituito'
            ? 'AppIoSostituito'
            : isPosteDeliveredOverride(a.postalStatus, posteByAttempt.get(a.id)?.status)
              ? POSTE_DELIVERED_BUCKET
              : (a.postalDeliveryStatus ?? (arTracking ? null : 'NonTracciato'));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    return Array.from(counts.entries()).map(([status, count]) => ({ status, count }));
  }

  async getCampaignCost(campaignId: string): Promise<CampaignCostDto> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipientIds = (await this.recipientRepo.find({ where: { campaignId }, select: { id: true } })).map((r) => r.id);
    if (recipientIds.length === 0) return { campaignId, totalCostCents: 0, byChannel: [] };

    const attempts = await this.attemptRepo.find({
      where: { recipientId: In(recipientIds), channelType: In(['SEND', 'POSTAL']) },
      select: { recipientId: true, channelType: true, costCents: true, status: true, postalStatus: true },
    });

    const byChannelMap = new Map<string, { totalCostCents: number; uncalculatedCount: number }>();
    for (const a of attempts) {
      // Sostituito da App IO esclusiva (postalStatus sentinel
      // 'AppIoSostituito', notification.processor.ts): mai spedito a
      // GlobalCom, mai avrà un costo — non è "non ancora calcolato" (che
      // implica un costo in arrivo), va escluso del tutto da entrambi i
      // conteggi. Bug reale segnalato: gonfiava "non calcolati" per ogni
      // destinatario dirottato su App IO esclusiva.
      if (a.postalStatus === 'AppIoSostituito') continue;
      const entry = byChannelMap.get(a.channelType) ?? { totalCostCents: 0, uncalculatedCount: 0 };
      // costCents === 0 trattato come "non ancora calcolato" alla pari di
      // NULL (stesso placeholder GlobalCom durante la lavorazione già noto
      // da postal-status-sync.service.ts/getCampaignCostSavings) — bug
      // reale segnalato: finiva silenziosamente nel totale come "già
      // costato a 0€" invece che nel conteggio "non calcolati", facendo
      // sembrare il costo totale fermo/basso mentre centinaia di record
      // aspettavano ancora il costo reale da GlobalCom.
      const notYetCosted = a.costCents === null || a.costCents === 0;
      if (notYetCosted && a.status !== AttemptStatus.FAILED) entry.uncalculatedCount += 1;
      else if (!notYetCosted && a.costCents !== null) entry.totalCostCents += a.costCents;
      byChannelMap.set(a.channelType, entry);
    }

    const byChannel = Array.from(byChannelMap.entries()).map(([channel, v]) => ({
      channel: channel as 'SEND' | 'POSTAL',
      totalCostCents: v.totalCostCents,
      uncalculatedCount: v.uncalculatedCount,
    }));

    return {
      campaignId,
      totalCostCents: byChannel.reduce((sum, c) => sum + c.totalCostCents, 0),
      byChannel,
    };
  }

  async getCampaignCostSavings(campaignId: string): Promise<CampaignCostSavingsDto> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    if (campaign.channelType === 'POSTAL') {
      // Un destinatario POSTAL dirottato (INAD su PEC, oppure App IO
      // esclusiva riuscita — skipPrimary, mai spedita la lettera) ha
      // risparmiato il costo di una spedizione reale. Prima si rispondeva
      // sempre "non stimabile" (nessun costo nozionale fisso per POSTAL, a
      // differenza di SEND che ha `send.digitalBaseFeeCents`): stimiamo ora
      // il risparmio come costo medio delle spedizioni POSTAL REALMENTE
      // inviate in questa campagna (uniche per destinatario — l'ultimo
      // attempt costato, per non sommare più volte un retry dello stesso
      // invio) moltiplicato per il numero di dirottati, quando esiste
      // almeno un invio POSTAL costato da cui ricavare una media.
      const recipients = await this.recipientRepo.find({ where: { campaignId }, select: { id: true, inadCheck: true } });
      const recipientIds = recipients.map((r) => r.id);
      const divertedIds = new Set<string>(recipients.filter((r) => r.inadCheck?.diverted).map((r) => r.id));

      if (resolveSecondaryAppIoConfig(campaign.channelConfig)) {
        const payloadByRecipient = await this.buildAggregatedAppIoPayloads(recipientIds);
        for (const [recipientId, payload] of payloadByRecipient) {
          if (payload['deliveredVia'] === 'APP_IO') divertedIds.add(recipientId);
        }
      }
      const divertedCount = divertedIds.size;
      if (divertedCount === 0) return { campaignId, totalSavingCents: 0, postalNotEstimableCount: 0 };

      const postalAttempts = await this.attemptRepo.find({
        where: { recipientId: In(recipientIds), channelType: 'POSTAL' },
        select: { recipientId: true, attemptNumber: true, costCents: true },
      });
      // Un solo costo per destinatario (l'attempt POSTAL costato più recente):
      // un retry rispedisce la STESSA lettera, sommare i costi di più
      // attempt dello stesso destinatario gonfierebbe la media.
      // cost_cents = 0 escluso alla pari di NULL (stesso principio di
      // postal-status-sync.service.ts): è un placeholder GlobalCom durante
      // la lavorazione, mai un costo reale — includerlo nella media abbassa
      // artificialmente la stima (bug reale segnalato: media tirata giù da
      // centinaia di record ancora "non calcolati", risparmio sottostimato).
      const lastCostedAttemptNumber = new Map<string, number>();
      const costByRecipient = new Map<string, number>();
      for (const a of postalAttempts) {
        if (a.costCents === null || a.costCents === 0) continue;
        const prevAttemptNumber = lastCostedAttemptNumber.get(a.recipientId) ?? -1;
        if (a.attemptNumber > prevAttemptNumber) {
          lastCostedAttemptNumber.set(a.recipientId, a.attemptNumber);
          costByRecipient.set(a.recipientId, a.costCents);
        }
      }
      const costedValues = [...costByRecipient.values()];
      if (costedValues.length === 0) {
        // Nessun invio POSTAL di questa campagna ha ancora un costo
        // calcolato (es. GlobalCom non ha ancora restituito il costo reale):
        // resta non stimabile, nessuna media disponibile da cui partire.
        return { campaignId, totalSavingCents: 0, postalNotEstimableCount: divertedCount };
      }
      const avgCostCents = costedValues.reduce((sum, c) => sum + c, 0) / costedValues.length;
      const totalSavingCents = Math.round(avgCostCents * divertedCount);
      return { campaignId, totalSavingCents, postalNotEstimableCount: 0 };
    }

    if (campaign.channelType !== 'SEND') {
      return { campaignId, totalSavingCents: 0, postalNotEstimableCount: 0 };
    }

    // Risparmio SEND = notifiche recapitate in digitale × spedizione cartacea
    // evitata (media dei cartacei di questa campagna, o degli ultimi 100
    // invii cartacei se la campagna non ne ha: stima). Stessa funzione della
    // vista Statistiche. Bug reale corretto: prima era base fee − costo reale
    // per ogni destinatario, così un invio FALLITO (costo 0) risultava 1 €
    // di "risparmio" e un digitale riuscito (costo 1 €) nessuno.
    const rows = await this.loadCostRows((qb) => qb
      .andWhere("a.channelType = 'SEND'")
      .andWhere('c.id = :campaignId', { campaignId }));
    const { savings } = buildCostAnalytics(rows, { postalDivertedByCampaign: {}, sendFallbackShipCents: await this.recentSendShipAvgCents() });
    return { campaignId, totalSavingCents: savings.sendCents, postalNotEstimableCount: 0, sendEstimatedCount: savings.sendEstimatedCount };
  }

  /**
   * Somma degli importi PagoPA (channelConfig.paymentConfig, la stessa
   * mappatura colonna già usata da resolvePaymentData per SEND — vedi
   * payment-config.util.ts) su tutti i destinatari della campagna. Un solo
   * valore per destinatario, qualunque cosa rappresenti la colonna mappata
   * (rata unica o totale rate: dipende da cosa ha scelto l'operatore in
   * Impostazioni, non deciso qui). Nessuna sezione da mostrare se la
   * campagna non ha paymentConfig abilitato.
   */
  async getCampaignPaymentTotal(campaignId: string): Promise<CampaignPaymentTotalDto> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const paymentConfig = campaign.channelConfig?.['paymentConfig'] as PaymentConfig | undefined;
    if (!paymentConfig?.enabled) {
      return { campaignId, enabled: false, totalAmountCents: 0, recipientsWithPaymentCount: 0 };
    }

    const recipients = await this.recipientRepo.find({
      where: { campaignId },
      select: { id: true, codiceFiscale: true, fullName: true, email: true, pec: true, extraData: true },
    });

    let totalAmountCents = 0;
    let recipientsWithPaymentCount = 0;
    for (const recipient of recipients) {
      const resolved = resolvePaymentData(recipient, paymentConfig);
      if (resolved?.amountCents) {
        totalAmountCents += resolved.amountCents;
        recipientsWithPaymentCount += 1;
      }
    }

    return { campaignId, enabled: true, totalAmountCents, recipientsWithPaymentCount };
  }

  /**
   * Esiti per Sicr@Web (tracciati "Service Maggioli"), chiave = OCR in
   * external ID. SEND e Postalizzazione (data legale), PEC (data d'invio,
   * vedi maggioliFromPec).
   */
  async getMaggioliExport(campaignId: string): Promise<MaggioliExport> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    if (campaign.channelType === 'POSTAL') return maggioliFromPostal((await this.getPostalReportRows(campaignId)).rows);
    if (campaign.channelType === 'SEND') return maggioliFromSend((await this.getSendReportRows(campaignId)).rows);
    if (campaign.channelType === 'PEC') return maggioliFromPec(await this.getPecMaggioliRows(campaign));
    throw new BadRequestException('Esportazione Maggioli disponibile solo per campagne SEND, PEC e Postalizzazione');
  }

  /** Ultimo tentativo PEC di ogni destinatario, con OCR e protocollo, per maggioliFromPec. */
  private async getPecMaggioliRows(campaign: Campaign): Promise<MaggioliPecRow[]> {
    const recipients = await this.recipientRepo.find({
      where: { campaignId: campaign.id },
      select: { id: true, extraData: true },
      order: { createdAt: 'ASC' },
    });
    if (recipients.length === 0) return [];
    const attempts = await this.attemptRepo.find({
      where: { recipientId: In(recipients.map((r) => r.id)), channelType: 'PEC' },
      select: { recipientId: true, attemptNumber: true, status: true, sentAt: true, protocolNumber: true, protocolYear: true },
    });
    const byRecipient = new Map<string, NotificationAttempt[]>();
    for (const a of attempts) byRecipient.set(a.recipientId, [...(byRecipient.get(a.recipientId) ?? []), a]);
    return recipients.map((r) => {
      const list = byRecipient.get(r.id) ?? [];
      const latest = list.reduce<NotificationAttempt | undefined>((best, a) => (!best || a.attemptNumber > best.attemptNumber ? a : best), undefined);
      return {
        externalId: resolveExternalId(campaign, r),
        status: latest?.status ?? null,
        sentAt: latest?.sentAt ? latest.sentAt.toISOString() : null,
        protocol: protocolOf(list),
      };
    });
  }

  /**
   * Abbina a posteriori l'OCR Maggioli (External ID) per CF/P.IVA, solo
   * dove manca (con `overwrite` anche dove è diverso). Scrive nella colonna External ID mappata della campagna
   * (default `external_id`), così export e report lo leggono come se fosse
   * arrivato nel tracciato originale.
   */
  /**
   * Imposta l'External ID di un destinatario che non ce l'ha (dettaglio
   * notifica). Mai sovrascrive: un valore già presente resta.
   */
  async setRecipientExternalId(campaignId: string, recipientId: string, rawValue: string): Promise<{ externalId: string }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    const recipient = await this.recipientRepo.findOne({
      where: { id: recipientId, campaignId },
      select: { id: true, extraData: true },
    });
    if (!recipient) throw new NotFoundException(`Recipient ${recipientId} not found`);
    if (resolveExternalId(campaign, recipient)) throw new BadRequestException('External ID già presente: non modificabile');
    const value = rawValue.trim();
    if (!value) throw new BadRequestException('External ID vuoto');
    const csvMapping = campaign.channelConfig?.['csvMapping'] as Record<string, unknown> | undefined;
    const column = (csvMapping?.['externalId'] as string | undefined) || 'external_id';
    await this.recipientRepo.query(
      `UPDATE recipients SET extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object($1::text, $2::text) WHERE id = $3 AND campaign_id = $4`,
      [column, value, recipientId, campaignId],
    );
    return { externalId: value };
  }

  async importMaggioliOcr(campaignId: string, pairs: unknown[], dryRun: boolean, overwrite = false): Promise<OcrImportResult['summary']> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    if (campaign.channelType !== 'POSTAL' && campaign.channelType !== 'SEND' && campaign.channelType !== 'PEC') {
      throw new BadRequestException('Abbinamento OCR disponibile solo per campagne SEND, PEC e Postalizzazione');
    }
    const clean = pairs.filter((p): p is [string, string] =>
      Array.isArray(p) && p.length === 2 && typeof p[0] === 'string' && typeof p[1] === 'string' && p[0].length <= 32 && p[1].length <= 64);
    if (clean.length !== pairs.length) throw new BadRequestException('Formato coppie CF/OCR non valido');

    const recipients = await this.recipientRepo.find({
      where: { campaignId },
      select: { id: true, codiceFiscale: true, extraData: true },
    });
    const { toWrite, summary } = matchOcrImport(clean, recipients.map((r) => ({
      id: r.id, codiceFiscale: r.codiceFiscale, externalId: resolveExternalId(campaign, r),
    })), { overwrite });
    if (dryRun || toWrite.length === 0) return summary;

    const csvMapping = campaign.channelConfig?.['csvMapping'] as Record<string, unknown> | undefined;
    const column = (csvMapping?.['externalId'] as string | undefined) || 'external_id';
    for (let i = 0; i < toWrite.length; i += 1000) {
      const chunk = toWrite.slice(i, i + 1000);
      await this.recipientRepo.query(
        `UPDATE recipients r SET extra_data = COALESCE(r.extra_data, '{}'::jsonb) || jsonb_build_object($1::text, v.ocr)
         FROM unnest($2::uuid[], $3::text[]) AS v(id, ocr)
         WHERE r.id = v.id AND r.campaign_id = $4`,
        [column, chunk.map((w) => w.recipientId), chunk.map((w) => w.ocr), campaignId],
      );
    }
    return summary;
  }

  async getPostalReportRows(campaignId: string): Promise<PostalReportDto> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const recipients = await this.recipientRepo.find({
      where: { campaignId },
      select: { id: true, codiceFiscale: true, fullName: true, extraData: true, inadCheck: true },
      order: { createdAt: 'ASC' },
    });
    if (recipients.length === 0) return { hasAppIoCoDelivery: false, hasExternalId: false, rows: [] };

    const recipientIds = recipients.map((r) => r.id);
    const attempts = await this.attemptRepo.find({
      where: { recipientId: In(recipientIds), channelType: 'POSTAL' },
    });

    const latestByRecipient = new Map<string, NotificationAttempt>();
    const firstByRecipient = new Map<string, NotificationAttempt>();
    const postalAttemptsByRecipient = new Map<string, NotificationAttempt[]>();
    for (const a of attempts) {
      postalAttemptsByRecipient.set(a.recipientId, [...(postalAttemptsByRecipient.get(a.recipientId) ?? []), a]);
      const current = latestByRecipient.get(a.recipientId);
      if (!current || a.attemptNumber > current.attemptNumber) latestByRecipient.set(a.recipientId, a);
      // Segnale App IO esiste solo sul primo tentativo (mai ritentato),
      // stesso vincolo già documentato in getChannelBreakdown()/getSendReportRows().
      if (a.attemptNumber === 1) firstByRecipient.set(a.recipientId, a);
    }
    const posteByAttempt = await this.loadPosteTrackingByAttempt([...latestByRecipient.values()].map((a) => a.id));

    const hasAppIoCoDelivery = !!resolveSecondaryAppIoConfig(campaign.channelConfig);
    const arTracking = hasPostalArTracking(campaign);
    // Dirottati INAD: la data legale è l'invio PEC, tentativo non POSTAL.
    const divertedIds = recipients.filter((r) => r.inadCheck?.diverted).map((r) => r.id);
    const latestPecByRecipient = new Map<string, NotificationAttempt>();
    if (divertedIds.length > 0) {
      const pecAttempts = (await this.attemptRepo.find({ where: { recipientId: In(divertedIds), channelType: 'PEC' } })) ?? [];
      for (const a of pecAttempts) {
        const cur = latestPecByRecipient.get(a.recipientId);
        if (!cur || a.attemptNumber > cur.attemptNumber) latestPecByRecipient.set(a.recipientId, a);
      }
    }

    const addressCfg = campaign.channelConfig?.['physicalAddressConfig'] as PhysicalAddressConfig | undefined;
    const rows: PostalReportRowDto[] = recipients.map((r) => {
      const latest = latestByRecipient.get(r.id);
      const poste = latest ? posteByAttempt.get(latest.id) : undefined;
      const first = firstByRecipient.get(r.id);
      const appIo = hasAppIoCoDelivery
        ? ((first?.responsePayload as Record<string, unknown> | undefined)?.['appIo'] as { success?: boolean; error?: string } | undefined)
        : undefined;
      const latestPayload = latest?.responsePayload as Record<string, unknown> | undefined;
      const diverted = !!r.inadCheck?.diverted;
      const legal = postalLegalOutcome({
        diverted,
        arTracking,
        // Dirottato: conta il tentativo PEC reale (esito e data di invio).
        attempt: diverted ? (latestPecByRecipient.get(r.id) ?? null) : (latest ?? null),
        poste: poste ? { status: poste.status, outcomeAt: poste.outcomeAt ?? null } : null,
      });

      return {
        codiceFiscale: r.codiceFiscale,
        fullName: r.fullName,
        postalTrackingId: latest?.postalTrackingId ?? null,
        postalStatus: latest?.status === AttemptStatus.FAILED ? 'FAILED' : (latest?.postalStatus ?? null),
        postalDeliveryStatus: latest?.postalDeliveryStatus ?? null,
        postalDeliveryCode: latest?.postalDeliveryCode ?? null,
        postalDeliveryDate: latest?.postalDeliveryDate ? latest.postalDeliveryDate.toISOString() : null,
        postalAcceptanceId: latest?.postalAcceptanceId ?? null,
        sentAt: latest?.sentAt ? latest.sentAt.toISOString() : null,
        // Dirottato: protocollo della PEC.
        protocol: diverted ? protocolOf([latestPecByRecipient.get(r.id)]) : protocolOf(postalAttemptsByRecipient.get(r.id) ?? []),
        postalStatusHistory: latest?.postalStatusHistory ?? [],
        ...reportPhysicalAddress(r, addressCfg),
        codiceErrore: (latestPayload?.['codiceErrore'] as string | undefined) ?? null,
        descrizioneErrore: (latestPayload?.['descrizione'] as string | undefined) ?? null,
        appIoOutcome: appIo ? { success: !!appIo.success, error: appIo.error ?? null } : null,
        externalId: resolveExternalId(campaign, r),
        posteVerification: poste
          ? { status: poste.status, checkCount: poste.checkCount, trackingUntil: poste.trackingUntil ? poste.trackingUntil.toISOString() : null, deliveredAt: poste.deliveredAt ? poste.deliveredAt.toISOString() : null, outcomeAt: poste.outcomeAt ? poste.outcomeAt.toISOString() : null, lastMovement: formatLastMovement(poste.movements), summary: posteSummaryOf(poste) }
          : null,
        posteDiscrepancy: isPosteDeliveredOverride(latest?.postalStatus, poste?.status),
        legalOutcome: legal.outcome,
        legalOutcomeReason: legal.reason,
        legalOutcomeAt: legal.at ? legal.at.toISOString() : null,
      };
    });

    return { hasAppIoCoDelivery, hasExternalId: rows.some((r) => r.externalId !== null), rows };
  }

  async assertDraftForAttachments(campaignId: string): Promise<void> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    if (campaign.status !== CampaignStatus.DRAFT) {
      throw new BadRequestException(
        'La campagna non è più in bozza: gli allegati non possono essere modificati dopo il lancio. Annulla e crea una nuova campagna per cambiarli.',
      );
    }
    // Durante la firma remota i file vengono sostituiti: un upload concorrente
    // verrebbe sovrascritto o firmato a metà.
    if (this.remoteSignJobRepo && await this.remoteSignJobRepo.exists({
      where: { campaignId, status: In([RemoteSignJobStatus.QUEUED, RemoteSignJobStatus.PROCESSING]) },
    })) {
      throw new BadRequestException('Firma remota in corso: attendi la fine prima di caricare allegati.');
    }
  }

  /**
   * Calcola gli allegati mancanti: per ogni destinatario PENDING e ogni slot
   * configurato, verifica che il file referenziato in extraData esista
   * davvero nella cartella uploads della campagna. Usato per bloccare il
   * lancio (vedi `launch()`): se un file è mancante per anche un solo
   * destinatario, l'intera campagna non deve partire.
   */
  private async findMissingAttachments(
    campaign: Campaign,
  ): Promise<Array<{ recipientId: string; codiceFiscale: string; slotIndex: number; expectedFilename: string }>> {
    const attachmentsConfig = resolveAttachmentsConfig(campaign.channelConfig);
    if (attachmentsConfig.length === 0) return [];

    const dir = getUploadsDir(campaign.id);
    const present = new Set(fs.existsSync(dir) ? fs.readdirSync(dir) : []);

    const recipients = await this.recipientRepo.find({
      where: { campaignId: campaign.id, status: RecipientStatus.PENDING },
      select: { id: true, codiceFiscale: true, extraData: true },
    });

    const missing: Array<{ recipientId: string; codiceFiscale: string; slotIndex: number; expectedFilename: string }> = [];
    for (const r of recipients) {
      for (let index = 0; index < attachmentsConfig.length; index++) {
        const filename = resolveCustomAttachmentFilename(
          { campaign, extraData: r.extraData } as unknown as Recipient,
          index,
        );
        if (filename && !present.has(filename)) {
          missing.push({ recipientId: r.id, codiceFiscale: r.codiceFiscale, slotIndex: index, expectedFilename: filename });
        }
      }
    }
    return missing;
  }

  /**
   * Risolve il path assoluto di un file già caricato nella cartella uploads
   * di una campagna bozza (usato per l'anteprima allegato dal wizard, prima
   * che esistano recipient/attempt reali). `filename` arriva da query string
   * lato utente: mai costruire il path direttamente da input — si valida per
   * uguaglianza di stringa contro l'elenco reale (whitelist), che previene
   * path traversal senza bisogno di sanitizzare `filename`.
   */
  async resolveAttachmentPreviewFilePath(
    campaignId: string,
    filename: string,
    requester: CampaignRequester,
  ): Promise<{ path: string; contentType: string }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    if (!canReadCampaignAttachments(campaign, requester)) {
      await logAttachmentDenied(this.auditLogs, requester, campaign, 'attachments/preview-file');
      throw new ForbiddenException(ATTACHMENT_DENIED_MESSAGE);
    }

    const dir = getUploadsDir(campaignId);
    const present = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    if (!present.includes(filename)) {
      throw new NotFoundException('Allegato non trovato — verifica il Passo 5');
    }

    const contentType = filename.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream';
    return { path: join(dir, filename), contentType };
  }

  /**
   * Post-processing degli allegati caricati:
   * 1. estrae i PDF dagli eventuali .zip (appiattendo i path) e rimuove gli zip;
   * 2. elimina i PDF non referenziati da alcun destinatario (extraData/allegatoKey).
   * Safety: se NESSUN destinatario referenzia un allegato, non scarta nulla
   * (evita di svuotare la cartella in flussi senza mappatura allegato).
   */
  async getReferencedAttachments(campaign: Campaign): Promise<Set<string>> {
    const recipients = await this.recipientRepo.find({
      where: { campaignId: campaign.id },
      select: { extraData: true },
    });
    const attachmentsConfig = resolveAttachmentsConfig(campaign.channelConfig);
    const totalSlots = Math.max(attachmentsConfig.length, 1); // almeno un tentativo per il fallback legacy
    const referenced = new Set<string>();
    for (const r of recipients) {
      for (let index = 0; index < totalSlots; index++) {
        const filename = resolveCustomAttachmentFilename({
          campaign,
          extraData: r.extraData,
        } as unknown as Recipient, index);
        if (filename) referenced.add(filename);
      }
    }
    return referenced;
  }

  async getAttachmentsProgress(
    campaignId: string,
  ): Promise<{ attachmentsExpected: number; attachmentsPresent: number; filenames: string[] }> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    const referenced = await this.getReferencedAttachments(campaign);
    const dir = getUploadsDir(campaignId);
    const currentFiles = fs.existsSync(dir)
      ? fs.readdirSync(dir).filter((f) => f !== 'draft_recipients.csv')
      : [];
    const attachmentsPresent = currentFiles.filter((f) => referenced.has(f)).length;

    return {
      attachmentsExpected: referenced.size,
      attachmentsPresent,
      filenames: currentFiles,
    };
  }

  /**
   * Post-processing degli allegati caricati:
   * 1. estrae i PDF dagli eventuali .zip (appiattendo i path) e rimuove gli zip;
   * 2. con mappatura allegati ESPLICITA (channelConfig.attachments non vuoto),
   *    blocca l'intero upload se anche un solo destinatario non ha un
   *    filename risolvibile per uno slot mappato, o se il file risolto non è
   *    realmente presente tra quelli caricati — mai un invio parziale
   *    "silenzioso" con alcuni destinatari orfani di allegato scoperti solo
   *    al momento dell'invio reale (bug reale: mappatura su colonna svuotata
   *    da un bug del parser CSV a monte, upload "riuscito" con 0 scartati
   *    perché nessun destinatario referenziava nulla — nessun errore visibile
   *    finché l'operatore non lanciava davvero la campagna);
   * 3. altrimenti (nessuna mappatura esplicita, fallback legacy) elimina i
   *    PDF non referenziati da alcun destinatario. Safety: se NESSUN
   *    destinatario referenzia un allegato E non c'è mappatura esplicita,
   *    non scarta nulla (evita di svuotare la cartella in flussi senza
   *    mappatura allegato).
   *
   * `validate: false` = file intermedio di un upload multi-file (il client
   * carica i file uno alla volta via chunked upload): solo estrazione ZIP,
   * niente blocco/pulizia/scarto, che si fanno sull'ultimo file. Bug reale:
   * invio singolo SEND con due PDF — il complete del primo bloccava per il
   * secondo non ancora caricato e cancellava il primo, quindi l'upload
   * falliva sempre. Il lancio resta comunque protetto da
   * `findMissingAttachments()`.
   */
  async finalizeAttachments(
    campaignId: string,
    files: Express.Multer.File[],
    opts: { validate?: boolean } = {},
  ): Promise<{
    uploaded: number;
    discarded: number;
    attachmentsExpected: number;
    attachmentsPresent: number;
    filenames: string[];
    blocked?: boolean;
    message?: string;
  }> {
    const dir = getUploadsDir(campaignId);
    fs.mkdirSync(dir, { recursive: true });

    // 1. Estrazione ZIP
    for (const file of files) {
      if (!file.originalname.toLowerCase().endsWith('.zip')) continue;
      await extractZipWithYauzl(file.path, dir);
      fs.unlinkSync(file.path);
    }

    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);

    if (opts.validate === false) {
      const progress = await this.getAttachmentsProgress(campaignId);
      return { uploaded: progress.filenames.length, discarded: 0, ...progress };
    }

    // 2. Con mappatura esplicita, ogni destinatario deve avere un allegato
    // risolvibile e realmente presente — altrimenti blocco totale.
    const attachmentsConfig = resolveAttachmentsConfig(campaign.channelConfig);
    if (attachmentsConfig.length > 0) {
      const recipients = await this.recipientRepo.find({
        where: { campaignId },
        select: { extraData: true },
      });
      const presentNow = fs.existsSync(dir)
        ? new Set(fs.readdirSync(dir).filter((f) => f !== 'draft_recipients.csv').map((f) => f.toLowerCase()))
        : new Set<string>();

      let missingCount = 0;
      const samples: string[] = [];
      for (const r of recipients) {
        for (let index = 0; index < attachmentsConfig.length; index++) {
          const filename = resolveCustomAttachmentFilename({
            campaign,
            extraData: r.extraData,
          } as unknown as Recipient, index);
          const problem = !filename
            ? `nessun valore per la colonna "${attachmentsConfig[index].key}"`
            : !presentNow.has(filename.toLowerCase())
              ? `file "${filename}" non trovato tra quelli caricati`
              : null;
          if (problem) {
            missingCount++;
            if (samples.length < 3) samples.push(problem);
          }
        }
      }

      if (missingCount > 0) {
        // Nessun file parzialmente accettato: pulisce la cartella (tranne la
        // bozza destinatari) per permettere un retry pulito dopo il fix.
        const leftover = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f !== 'draft_recipients.csv') : [];
        for (const f of leftover) fs.unlinkSync(join(dir, f));
        return {
          uploaded: 0,
          discarded: 0,
          attachmentsExpected: 0,
          attachmentsPresent: 0,
          filenames: [],
          blocked: true,
          message: `Upload bloccato: ${missingCount} allegat${missingCount === 1 ? 'o' : 'i'} mancant${missingCount === 1 ? 'e' : 'i'} (es. ${samples.join('; ')}). Verifica la mappatura CSV e i file caricati.`,
        };
      }
    }

    // 3. Set dei filename referenziati dai destinatari (fallback legacy incluso)
    const referenced = await this.getReferencedAttachments(campaign);

    // Ridenominazione per case-insensitivity e scarto dei non referenziati
    const referencedLowerMap = new Map<string, string>();
    for (const ref of referenced) {
      referencedLowerMap.set(ref.toLowerCase(), ref);
    }

    // Safety promessa dal docstring ma mai implementata (bug reale trovato
    // in E2E: caricando uno ZIP PRIMA che i Recipient fossero sincronizzati
    // in DB — o con una mappatura colonna/allegatoKey che non combacia —
    // `referenced` risultava vuoto e OGNI PDF estratto veniva scartato,
    // svuotando silenziosamente la cartella: "caricati ok X, scartati Y"
    // con Y=tutti, nessun file rimasto, anteprima vuota, nessun errore
    // visibile). Con zero destinatari referenzianti non c'è nulla da
    // scartare in sicurezza — meglio lasciare i file caricati (l'operatore
    // può comunque vederli/eliminarli a mano) che perderli silenziosamente.
    let discarded = 0;
    const present = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    if (referenced.size > 0) {
      for (const f of present) {
        if (f === 'draft_recipients.csv') continue;
        const expectedName = referencedLowerMap.get(f.toLowerCase());
        if (expectedName) {
          if (f !== expectedName) {
            fs.renameSync(join(dir, f), join(dir, expectedName));
          }
        } else {
          fs.unlinkSync(join(dir, f));
          discarded++;
        }
      }
    }

    const finalFiles = fs.existsSync(dir)
      ? fs.readdirSync(dir).filter((f) => f !== 'draft_recipients.csv')
      : [];
    const uploaded = finalFiles.length;
    const attachmentsPresent = finalFiles.filter((f) => referenced.has(f)).length;

    return {
      uploaded,
      discarded,
      attachmentsExpected: referenced.size,
      attachmentsPresent,
      filenames: finalFiles,
    };
  }

  /** Destinatari totali, ancora aperti (non falliti/annullati/saltati) e tentativi arrivati al provider. */
  private async deliveryCounts(campaignId: string): Promise<{ total: number; open: number; delivered: number }> {
    const [row]: Array<{ total: string; open: string; delivered: string }> = await this.recipientRepo.query(
      `SELECT
         (SELECT count(*) FROM recipients r WHERE r.campaign_id = $1) AS total,
         (SELECT count(*) FROM recipients r WHERE r.campaign_id = $1
             AND r.status NOT IN ('failed', 'cancelled', 'skipped')) AS open,
         (SELECT count(*) FROM notification_attempts a JOIN recipients r ON r.id = a.recipient_id
           WHERE r.campaign_id = $1
             AND (a.iun IS NOT NULL OR a.postal_acceptance_id IS NOT NULL
                  OR a.postal_tracking_id IS NOT NULL OR a.sent_at IS NOT NULL)) AS delivered`,
      [campaignId],
    );
    return { total: Number(row?.total ?? 0), open: Number(row?.open ?? 0), delivered: Number(row?.delivered ?? 0) };
  }

  /**
   * Campagna avviata in cui nessun invio è mai arrivato al provider: tutti i
   * destinatari falliti/annullati/saltati e nessun tentativo con IUN SEND,
   * raccomandata accettata/tracciata o data di invio. Nulla è stato
   * notificato, quindi anche se a valore legale si può eliminare (bug reale:
   * campagna SEND fallita per oggetto troppo lungo, non eliminabile).
   * Campagna in corso (QUEUED/RUNNING/CHECKING_INAD) mai: remove() la annulla
   * prima di chiederlo.
   */
  private async isNeverDelivered(campaign: Campaign): Promise<boolean> {
    if (![CampaignStatus.COMPLETED, CampaignStatus.FAILED, CampaignStatus.CANCELLED].includes(campaign.status)) return false;
    const { total, open, delivered } = await this.deliveryCounts(campaign.id);
    return total > 0 && open === 0 && delivered === 0;
  }

  async remove(campaignId: string, requester: CampaignRequester): Promise<{ deleted: true }> {
    let campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign) throw new NotFoundException(`Campaign ${campaignId} not found`);
    this.assertOwnership(campaign, requester);
    const legalValue = isCampaignLegalValue(campaign);
    const legalBlocked = 'Campagna a valore legale: eliminazione non consentita per campagne avviate';

    // Campagna ancora in coda/in corso: si annulla prima di eliminarla (job
    // rimossi, nessun invio parte più). Valore legale: solo se nessun invio è
    // già arrivato al provider — controllato PRIMA di annullare, per non
    // fermare una campagna che poi non si potrebbe comunque eliminare.
    if ([CampaignStatus.QUEUED, CampaignStatus.CHECKING_INAD, CampaignStatus.RUNNING].includes(campaign.status)) {
      if (legalValue && (await this.deliveryCounts(campaignId)).delivered > 0) {
        throw new BadRequestException(legalBlocked);
      }
      await this.cancel(campaignId, requester);
      campaign = (await this.campaignRepo.findOneBy({ id: campaignId })) ?? campaign;
      if (legalValue && !(await this.isNeverDelivered(campaign))) {
        throw new BadRequestException(
          'Campagna annullata, ma alcuni invii erano già in elaborazione: riprova a eliminarla tra qualche minuto. Se nel frattempo un invio arriva a destinazione, la campagna resta nello storico.',
        );
      }
    } else if (legalValue && campaign.status !== CampaignStatus.DRAFT && !(await this.isNeverDelivered(campaign))) {
      throw new BadRequestException(legalBlocked);
    }

    const linkedTestCampaign = await this.campaignRepo.findOneBy({ parentCampaignId: campaignId, isTest: true });
    if (linkedTestCampaign) {
      const testRecipients = await this.recipientRepo.find({ where: { campaignId: linkedTestCampaign.id }, select: { id: true } });
      const testRecipientIds = testRecipients.map((r) => r.id);
      if (testRecipientIds.length > 0) {
        await this.attemptRepo.delete({ recipientId: In(testRecipientIds) });
        await this.recipientRepo.delete({ id: In(testRecipientIds) });
      }
      await this.campaignRepo.delete(linkedTestCampaign.id);
      await fs.promises.rm(getUploadsDir(linkedTestCampaign.id), { recursive: true, force: true });
      await fs.promises.rm(getUnsignedBackupDir(linkedTestCampaign.id), { recursive: true, force: true });
    }

    await fs.promises.rm(getUploadsDir(campaignId), { recursive: true, force: true });
    await fs.promises.rm(getUnsignedBackupDir(campaignId), { recursive: true, force: true });
    await this.campaignRepo.delete(campaignId);

    return { deleted: true };
  }
}

