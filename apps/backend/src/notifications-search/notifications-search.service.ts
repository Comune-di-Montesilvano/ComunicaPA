import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { sendStatusSince } from '../channels/send/send-status-history.util.js';
import { externalIdColumnOfCampaignSql, identifierSearchSql } from '../campaigns/recipient-identifier-search.util.js';
import { containsPattern, foldedLikeSql } from '../common/text-search.js';
import { resolveExternalId } from '../channels/external-id-mapping.util.js';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, type EntityManager, type QueryRunner } from 'typeorm';
import { Recipient } from '../entities/recipient.entity.js';
import { NotificationAttempt } from '../entities/notification-attempt.entity.js';
import { DownloadEvent } from '../entities/download-event.entity.js';
import { CampaignsService, hasPostalArTracking, type CampaignRequester } from '../campaigns/campaigns.service.js';
import { ATTACHMENT_DENIED_MESSAGE, canReadCampaignAttachments, canViewCampaign, visibleCampaignSql } from '../campaigns/campaign-access.util.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { postalLegalOutcome } from '../campaigns/postal-legal-outcome.util.js';
import { SendLegalFactsService, type SendDocumentItem, type SendLegalFactDownloadResult } from '../channels/send/send-legal-facts.service.js';
import { AttachmentService, resolveAttachmentsConfig, resolveAttachmentLabel, resolveCustomAttachmentFilename } from '../attachments/attachment.service.js';
import { resolvePhysicalAddress, resolvePaymentData } from '../channels/payment-config.util.js';
import type { NotificationDetailDto } from './dto/notification-detail.dto.js';
import { PostalPosteTracking } from '../entities/postal-poste-tracking.entity.js';
import { posteDeliveredSql, toPosteVerificationDto } from '../channels/postal/poste-tracking/poste-tracking-effective.util.js';
import { fromUtcWallClock } from '../legal-attention/legal-attention.util.js';
import { buildSendPerfection } from '../campaigns/send-perfection.util.js';
import { sendCancelBlockReason } from '../channels/send/send-cancel.util.js';

// Canali digitali: "sent" con almeno un download = "read" (Letto), stato
// derivato mai scritto su recipient.status. Stesso criterio del dettaglio
// campagna (HAS_DOWNLOAD_SQL in campaigns.service.ts).
const READ_STATUS_CHANNELS_SQL = "campaign.channelType IN ('EMAIL', 'PEC', 'APP_IO')";
const RECIPIENT_HAS_DOWNLOAD_SQL = '(recipient.download_count > 0 OR EXISTS (SELECT 1 FROM download_events de_x WHERE de_x.recipient_id = recipient.id))';
const READ_STATUS_CHANNELS = ['EMAIL', 'PEC', 'APP_IO'];

// Ultimo tentativo del destinatario (subquery correlata: usa l'indice
// recipient_id + attempt_number DESC, niente DISTINCT ON su tutta la tabella).
const LATEST_SEND_STATUS_SQL = '(SELECT na_ls.send_status FROM notification_attempts na_ls WHERE na_ls.recipient_id = recipient.id ORDER BY na_ls.attempt_number DESC LIMIT 1)';
const LATEST_IUN_SQL = '(SELECT na_li.iun FROM notification_attempts na_li WHERE na_li.recipient_id = recipient.id ORDER BY na_li.attempt_number DESC LIMIT 1)';
const ANY_PROTOCOL_SQL = 'EXISTS (SELECT 1 FROM notification_attempts na_pr WHERE na_pr.recipient_id = recipient.id AND na_pr.protocol_number IS NOT NULL)';

/**
 * Stato come lo vede l'operatore, stesso criterio del dettaglio campagna:
 * canali digitali "read" se inviato e scaricato; SEND con gli stati derivati
 * (send-recipient-status.ts del frontend, SEND_RECIPIENT_STATUS_SQL di
 * campaigns.service.ts): protocollata, richiesta inviata (senza IUN),
 * depositata (con IUN). Usato per filtro, conteggi e colonna Stato.
 */
const DISPLAY_STATUS_SQL = `(CASE
  WHEN ${READ_STATUS_CHANNELS_SQL} AND recipient.status = 'sent' AND ${RECIPIENT_HAS_DOWNLOAD_SQL} THEN 'read'
  WHEN campaign.channelType = 'SEND' AND recipient.status = 'sent' AND ${LATEST_IUN_SQL} IS NOT NULL THEN 'send_deposited'
  WHEN campaign.channelType = 'SEND' AND recipient.status = 'sent' THEN 'send_requested'
  WHEN campaign.channelType = 'SEND' AND recipient.status = 'queued' AND ${ANY_PROTOCOL_SQL} THEN 'send_protocolled'
  ELSE recipient.status::text END)`;
const SEND_TAXONOMY_SQL = "(campaign.channelConfig ->> 'taxonomyCode')";

export type SearchFacet = 'channelType' | 'status' | 'sendStatus' | 'taxonomyCode';
export interface SearchFilterOptionsDto {
  channels: Array<{ value: string; count: number }>;
  statuses: Array<{ value: string; count: number }>;
  /** Stato della notifica su SEND (ultimo tentativo); vuoto se nessuna campagna SEND tra i risultati. */
  sendStatuses: Array<{ value: string; count: number }>;
  taxonomies: Array<{ value: string; count: number }>;
}

/** Stato del bottone "Annulla notifica SEND" nel dettaglio (vedi cancelSendNotification). */
export function sendCancelState(
  campaign: { channelType: string; createdBy?: string | null },
  latestAttempt: Pick<NotificationAttempt, 'iun' | 'sendStatus' | 'responsePayload' | 'sendTimeline'> | null,
  requester: CampaignRequester,
): { allowed: boolean; requestedAt: string | null; blockedReason: string | null } | null {
  if (campaign.channelType !== 'SEND' || !latestAttempt?.iun) return null;
  const requestedAt = (latestAttempt.responsePayload?.['cancellationRequestedAt'] as string | undefined) ?? null;
  const owner = requester.role === 'admin' || campaign.createdBy === requester.username;
  // Timeline salvata dall'ultima sincronizzazione: guida il bottone; al
  // click il backend ricontrolla sulla timeline viva di PN.
  const blockedReason = latestAttempt.sendStatus === 'CANCELLED'
    ? null
    : sendCancelBlockReason((latestAttempt.sendTimeline ?? []).map((e) => e.category), latestAttempt.sendStatus);
  return { allowed: owner && latestAttempt.sendStatus !== 'CANCELLED' && !blockedReason, requestedAt, blockedReason };
}

/**
 * Testo di ricerca a forma di numero di protocollo: `12345` (qualunque anno) o
 * `12345/2026`. Match esatto, mai parziale: "12" non deve trovare ogni
 * protocollo che contiene 12. Numeri oltre 9 cifre esclusi (colonna int).
 */
export function parseProtocolQuery(text: string): { number: number; year: number | null } | null {
  const m = /^(\d{1,9})(?:\s*\/\s*(\d{4}))?$/.exec(text.trim());
  if (!m) return null;
  return { number: Number(m[1]), year: m[2] ? Number(m[2]) : null };
}

export type PosteVerificationFilter = 'delivered' | 'returned' | 'pending' | 'gave_up' | 'any';
export const POSTE_VERIFICATION_FILTERS: readonly PosteVerificationFilter[] = ['delivered', 'returned', 'pending', 'gave_up', 'any'];

export interface SearchFilters {
  codiceFiscale?: string;
  query?: string;
  campaignId?: string;
  channelType?: string;
  /** Tassonomia SEND già validata (6 cifre + P/N): solo campagne SEND con quel codice. */
  taxonomyCode?: string;
  createdBy?: string;
  status?: string;
  /** Stato SEND (notificationStatus PN dell'ultimo tentativo): solo campagne SEND. */
  sendStatus?: string;
  dateFrom?: string;
  dateTo?: string;
  posteVerification?: PosteVerificationFilter;
  page: number;
  pageSize: number;
}

export interface SearchRowDto {
  recipientId: string;
  campaignId: string;
  campaignName: string;
  codiceFiscale: string;
  fullName: string | null;
  channelType: string;
  status: string;
  createdAt: string;
  /** Verifica consegna su tracking Poste dell'ultimo attempt; delivered solo se GlobalCom è ancora NonConsegnato. */
  posteVerificationStatus: string | null;
  /** Solo SEND: stato della notifica su SEND (ultimo tentativo). */
  sendStatus: string | null;
}

@Injectable()
export class NotificationsSearchService {
  constructor(
    @InjectRepository(Recipient)
    private readonly recipientRepo: Repository<Recipient>,
    @InjectRepository(NotificationAttempt)
    private readonly attemptRepo: Repository<NotificationAttempt>,
    @InjectRepository(DownloadEvent)
    private readonly downloadEventRepo: Repository<DownloadEvent>,
    private readonly campaignsService: CampaignsService,
    private readonly sendLegalFacts: SendLegalFactsService,
    private readonly attachmentService: AttachmentService,
    // @Optional: spec esistenti senza questo repo → nessuna info verifica Poste.
    @Optional() @InjectRepository(PostalPosteTracking)
    private readonly posteTrackingRepo?: Repository<PostalPosteTracking>,
    // @Optional: spec esistenti senza audit → diniego senza traccia, mai bloccante.
    @Optional() private readonly auditLogs?: AuditLogsService,
  ) {}

  /**
   * Query dei destinatari con tutti i filtri della ricerca. `omit` esclude un
   * filtro: i conteggi di ogni tendina (filterOptions) si calcolano con gli
   * altri filtri attivi ma non col proprio, così la tendina mostra solo i
   * valori presenti e resta possibile cambiare scelta.
   */
  private buildSearchQuery(filters: Omit<SearchFilters, 'page' | 'pageSize'>, requester: CampaignRequester, omit?: SearchFacet) {
    // Conteggi (omit valorizzato): join senza select, la select la imposta filterOptions.
    const base = this.recipientRepo.createQueryBuilder('recipient');
    const qb = omit ? base.leftJoin('recipient.campaign', 'campaign') : base.leftJoinAndSelect('recipient.campaign', 'campaign');

    // Destinatari di bozze altrui esclusi (stessa regola di CampaignsService.findAll).
    const visible = visibleCampaignSql('campaign', requester);
    if (visible) qb.andWhere(visible.sql, visible.params);

    const searchText = filters.query || filters.codiceFiscale;
    if (searchText) {
      const q = containsPattern(searchText);
      // Numero di protocollo (assegnato a ogni tentativo protocollato).
      const protocol = parseProtocolQuery(searchText);
      const protocolSql = protocol
        ? ` OR EXISTS (SELECT 1 FROM notification_attempts p WHERE p.recipient_id = recipient.id AND p.protocol_number = :protocolNumber${protocol.year !== null ? ' AND p.protocol_year = :protocolYear' : ''})`
        : '';
      qb.andWhere(
        `(LOWER(recipient.codiceFiscale) LIKE LOWER(:q) OR ${foldedLikeSql('recipient.fullName', 'q')} OR LOWER(recipient.email) LIKE LOWER(:q) OR LOWER(recipient.pec) LIKE LOWER(:q) OR EXISTS (SELECT 1 FROM notification_attempts a WHERE a.recipient_id = recipient.id AND LOWER(a.iun) LIKE LOWER(:q)) OR ${identifierSearchSql('recipient', externalIdColumnOfCampaignSql('campaign'), 'q')}${protocolSql})`,
        {
          q,
          ...(protocol ? { protocolNumber: protocol.number } : {}),
          ...(protocol && protocol.year !== null ? { protocolYear: protocol.year } : {}),
        },
      );
    }
    // Campo "Campagna" libero: id (anche parziale) o nome. CAST a text perché
    // un confronto diretto su colonna uuid con un valore non-UUID fa fallire Postgres.
    const campaignText = filters.campaignId?.trim();
    if (campaignText) {
      qb.andWhere(
        `(CAST(campaign.id AS text) ILIKE :campaignQ OR ${foldedLikeSql('campaign.name', 'campaignQ')})`,
        { campaignQ: containsPattern(campaignText) },
      );
    }
    const createdByText = filters.createdBy?.trim();
    if (createdByText) {
      qb.andWhere('campaign.createdBy = :createdBy', { createdBy: createdByText });
    }
    // "Inviato" = inviato e, se canale digitale, non ancora letto; per SEND
    // gli stati derivati (DISPLAY_STATUS_SQL).
    if (filters.status && omit !== 'status') {
      qb.andWhere(`${DISPLAY_STATUS_SQL} = :status`, { status: filters.status });
    }
    if (filters.channelType && omit !== 'channelType') {
      qb.andWhere('campaign.channelType = :channelType', { channelType: filters.channelType });
    }
    if (filters.taxonomyCode && omit !== 'taxonomyCode') {
      qb.andWhere(
        `campaign.channelType = 'SEND' AND ${SEND_TAXONOMY_SQL} = :taxonomyCode`,
        { taxonomyCode: filters.taxonomyCode },
      );
    }
    if (filters.sendStatus && omit !== 'sendStatus') {
      qb.andWhere(`campaign.channelType = 'SEND' AND ${LATEST_SEND_STATUS_SQL} = :sendStatus`, { sendStatus: filters.sendStatus });
    }
    if (filters.dateFrom) {
      qb.andWhere('recipient.createdAt >= :dateFrom', { dateFrom: filters.dateFrom });
    }
    if (filters.dateTo) {
      qb.andWhere('recipient.createdAt < (:dateTo::date + interval \'1 day\')', { dateTo: filters.dateTo });
    }
    if (filters.posteVerification) {
      const latestAttempt = 'na.attempt_number = (SELECT MAX(na2.attempt_number) FROM notification_attempts na2 WHERE na2.recipient_id = recipient.id)';
      if (filters.posteVerification === 'delivered') {
        // Discrepanza: stesso predicato del bucket ConsegnatoVerificaPoste.
        qb.andWhere(`EXISTS (SELECT 1 FROM notification_attempts na WHERE na.recipient_id = recipient.id AND ${latestAttempt} AND ${posteDeliveredSql('na')})`);
      } else {
        qb.andWhere(
          `EXISTS (SELECT 1 FROM notification_attempts na JOIN postal_poste_tracking ppt2 ON ppt2.attempt_id = na.id WHERE na.recipient_id = recipient.id AND na.channel_type = 'POSTAL' AND ${latestAttempt}${filters.posteVerification === 'any' ? '' : ' AND ppt2.status = :pv'})`,
          { pv: filters.posteVerification },
        );
      }
    }

    return qb;
  }

  /**
   * Valori presenti per Canale, Stato, Stato SEND e Tassonomia SEND, con i
   * conteggi, sugli altri filtri attivi (vedi buildSearchQuery). Es. filtro
   * "oggi" con solo invii SEND → Canale offre solo SEND.
   */
  async filterOptions(filters: Omit<SearchFilters, 'page' | 'pageSize'>, requester: CampaignRequester): Promise<SearchFilterOptionsDto> {
    const facet = async (omit: SearchFacet, expr: string, sendOnly = false): Promise<Array<{ value: string; count: number }>> => {
      const qb = this.buildSearchQuery(filters, requester, omit)
        .select(expr, 'value')
        .addSelect('COUNT(recipient.id)', 'count');
      if (sendOnly) qb.andWhere("campaign.channelType = 'SEND'");
      // Niente `expr IS NOT NULL` in WHERE: ricalcolerebbe le subquery dello
      // stato su ogni riga (≈2x il tempo su 80k destinatari); il gruppo NULL si scarta qui.
      const rows = (await this.withoutJit((runner) => {
        if (runner) qb.setQueryRunner(runner);
        return qb.groupBy(expr).getRawMany<{ value: string | null; count: string }>();
      })) ?? [];
      return rows
        .filter((r): r is { value: string; count: string } => r.value !== null && r.value !== '')
        .map((r) => ({ value: r.value, count: Number(r.count) }))
        .sort((a, b) => b.count - a.count);
    };
    const [channels, statuses, sendStatuses, taxonomies] = await Promise.all([
      facet('channelType', 'campaign.channelType'),
      facet('status', DISPLAY_STATUS_SQL),
      facet('sendStatus', LATEST_SEND_STATUS_SQL, true),
      facet('taxonomyCode', SEND_TAXONOMY_SQL, true),
    ]);
    return { channels, statuses, sendStatuses, taxonomies };
  }

  /**
   * Conteggi senza JIT di Postgres (attivo di default in postgres:18): su
   * 80k destinatari la compilazione costava ~300 ms a query contro ~100 ms
   * di esecuzione (benchmark della v1.32.2). SET LOCAL vale solo nella
   * transazione della query; dentro una transazione già aperta (test di
   * integrazione) si usa quella. Senza connessione (mock) esegue e basta.
   */
  private async withoutJit<T>(run: (runner?: QueryRunner) => Promise<T>): Promise<T> {
    const manager = this.recipientRepo.manager as EntityManager | undefined;
    if (!manager?.connection) return run();
    const existing = manager.queryRunner;
    if (existing?.isTransactionActive) {
      await existing.query('SET LOCAL jit = off');
      return run(existing);
    }
    const runner = manager.connection.createQueryRunner();
    try {
      await runner.startTransaction();
      await runner.query('SET LOCAL jit = off');
      const result = await run(runner);
      await runner.commitTransaction();
      return result;
    } catch (err) {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      throw err;
    } finally {
      await runner.release();
    }
  }

  async search(filters: SearchFilters, requester: CampaignRequester): Promise<{ rows: SearchRowDto[]; total: number }> {
    const qb = this.buildSearchQuery(filters, requester)
      .orderBy('recipient.createdAt', 'DESC')
      .skip((filters.page - 1) * filters.pageSize)
      .take(filters.pageSize);

    const [rows, total] = await this.withoutJit((runner) => {
      if (runner) qb.setQueryRunner(runner);
      return qb.getManyAndCount();
    });
    const sendInfo = await this.loadSendRowInfo(rows.filter((r) => r.campaign.channelType === 'SEND').map((r) => r.id));
    const posteByRecipient = await this.loadLatestPosteStatus(rows.map((r) => r.id));
    const digitalSentIds = rows.filter((r) => r.status === 'sent' && READ_STATUS_CHANNELS.includes(r.campaign.channelType)).map((r) => r.id);
    const withDownloadEvent = new Set(
      digitalSentIds.length > 0
        ? ((await this.downloadEventRepo.find({ where: { recipientId: In(digitalSentIds) }, select: { recipientId: true } })) ?? []).map((d) => d.recipientId)
        : [],
    );
    const effectiveStatus = (r: Recipient): string => {
      if (r.campaign.channelType === 'SEND') {
        const info = sendInfo.get(r.id);
        if (r.status === 'sent') return info?.iun ? 'send_deposited' : 'send_requested';
        if (r.status === 'queued' && info?.protocolled) return 'send_protocolled';
        return r.status;
      }
      return r.status === 'sent' && READ_STATUS_CHANNELS.includes(r.campaign.channelType) && ((r.downloadCount ?? 0) > 0 || withDownloadEvent.has(r.id))
        ? 'read'
        : r.status;
    };

    return {
      rows: rows.map((r) => ({
        recipientId: r.id,
        campaignId: r.campaignId,
        campaignName: r.campaign.name,
        codiceFiscale: r.codiceFiscale,
        fullName: r.fullName,
        channelType: r.campaign.channelType,
        status: effectiveStatus(r),
        createdAt: r.createdAt.toISOString(),
        posteVerificationStatus: posteByRecipient.get(r.id) ?? null,
        sendStatus: sendInfo.get(r.id)?.sendStatus ?? null,
      })),
      total,
    };
  }

  /** SEND: IUN e stato dell'ultimo tentativo, protocollo su qualunque tentativo (come DISPLAY_STATUS_SQL). */
  private async loadSendRowInfo(recipientIds: string[]): Promise<Map<string, { iun: string | null; sendStatus: string | null; protocolled: boolean }>> {
    if (recipientIds.length === 0) return new Map();
    const rows: Array<{ recipientId: string; iun: string | null; sendStatus: string | null; protocolled: boolean }> = (await this.attemptRepo.query(
      `SELECT DISTINCT ON (na.recipient_id) na.recipient_id AS "recipientId", na.iun AS "iun", na.send_status AS "sendStatus",
         EXISTS (SELECT 1 FROM notification_attempts p WHERE p.recipient_id = na.recipient_id AND p.protocol_number IS NOT NULL) AS "protocolled"
       FROM notification_attempts na
       WHERE na.recipient_id = ANY($1::uuid[])
       ORDER BY na.recipient_id, na.attempt_number DESC`,
      [recipientIds],
    )) ?? [];
    return new Map(rows.map((r) => [r.recipientId, { iun: r.iun, sendStatus: r.sendStatus, protocolled: !!r.protocolled }]));
  }

  /** Stato verifica Poste dell'ultimo attempt per destinatario; delivered conta solo se GlobalCom è ancora NonConsegnato. */
  private async loadLatestPosteStatus(recipientIds: string[]): Promise<Map<string, string>> {
    if (!this.posteTrackingRepo || recipientIds.length === 0) return new Map();
    const rows: Array<{ recipientId: string; status: string | null; postalStatus: string | null }> = (await this.posteTrackingRepo.query(
      `SELECT DISTINCT ON (na.recipient_id) na.recipient_id AS "recipientId", ppt.status AS "status", na.postal_status AS "postalStatus"
       FROM notification_attempts na
       LEFT JOIN postal_poste_tracking ppt ON ppt.attempt_id = na.id AND na.channel_type = 'POSTAL'
       WHERE na.recipient_id = ANY($1::uuid[])
       ORDER BY na.recipient_id, na.attempt_number DESC`,
      [recipientIds],
    )) ?? [];
    const map = new Map<string, string>();
    for (const r of rows) {
      if (!r.status) continue;
      if (r.status === 'delivered' && r.postalStatus === 'Consegnato') continue;
      map.set(r.recipientId, r.status);
    }
    return map;
  }

  async getDetail(recipientId: string, requester: CampaignRequester): Promise<NotificationDetailDto> {
    const recipient = await this.recipientRepo.findOne({
      where: { id: recipientId },
      relations: { campaign: true },
    });
    // Bozza altrui: stesso 404 del CampaignAccessInterceptor, l'esistenza non trapela.
    if (!recipient || !canViewCampaign(recipient.campaign, requester)) throw new NotFoundException(`Recipient ${recipientId} not found`);
    const canReadAttachments = canReadCampaignAttachments(recipient.campaign, requester);

    const attempts = await this.attemptRepo.find({
      where: { recipientId },
      order: { attemptNumber: 'ASC' },
    });

    // Anche SEND: le raccomandate del recapitista Poste hanno i movimenti nel percorso.
    const postalAttemptIds = attempts.filter((a) => a.channelType === 'POSTAL' || a.channelType === 'SEND').map((a) => a.id);
    const posteRows = this.posteTrackingRepo && postalAttemptIds.length > 0
      ? ((await this.posteTrackingRepo.find({ where: { attemptId: In(postalAttemptIds) }, order: { createdAt: 'ASC' } })) ?? [])
      : [];
    // Più righe per attempt SEND (una per raccomandata): in mappa resta la più recente.
    const posteByAttempt = new Map(posteRows.map((p) => [p.attemptId, p]));
    const latestAttempt = attempts.reduce<NotificationAttempt | null>((acc, a) => (!acc || a.attemptNumber > acc.attemptNumber ? a : acc), null);
    const latestPoste = latestAttempt ? posteByAttempt.get(latestAttempt.id) : undefined;
    const legal = recipient.campaign.channelType === 'POSTAL'
      ? postalLegalOutcome({
        diverted: !!recipient.inadCheck?.diverted,
        arTracking: hasPostalArTracking(recipient.campaign),
        attempt: latestAttempt,
        poste: latestPoste ? { status: latestPoste.status, outcomeAt: latestPoste.outcomeAt ?? null } : null,
      })
      : null;

    const downloads = await this.downloadEventRepo.find({
      where: { recipientId },
      order: { downloadedAt: 'ASC' },
    });

    // Chi non può leggere gli allegati vede il messaggio con i link oscurati:
    // i link firmati dell'anteprima scaricano davvero il PDF.
    const preview = await this.campaignsService.renderMessageForRecipient(recipientId, undefined, true, !canReadAttachments);
    const appIoDelivered = attempts.some((a) => (a.responsePayload?.['appIo'] as { success?: boolean } | undefined)?.success);
    const appIoPreview = appIoDelivered ? await this.campaignsService.renderAppIoCoDeliveryPreview(recipientId, !canReadAttachments) : null;

    // Stessa logica di CitizenService.toCitizenDto: elenco allegati configurati
    // per il canale, con fallback legacy (campagne senza channelConfig.attachments
    // esplicito, primo file .pdf in extraData) — serve per esporre un bottone di
    // download lato admin anche per POSTAL, che non ha mai un link nel body
    // (a differenza di EMAIL/PEC/APP_IO, dove il link è già nel preview.bodyHtml).
    let attachments = resolveAttachmentsConfig(recipient.campaign.channelConfig).map((a, index) => ({ index, label: resolveAttachmentLabel(a, recipient) }));
    if (attachments.length === 0) {
      const legacyFile = resolveCustomAttachmentFilename(recipient, 0);
      if (legacyFile) {
        attachments = [{ index: 0, label: 'Documento principale.pdf' }];
      }
    }

    const isBillableChannel = recipient.campaign.channelType === 'SEND' || recipient.campaign.channelType === 'POSTAL';
    const calculatedAttempts = attempts.filter((a) => a.costCents !== null);
    const totalCostCents = isBillableChannel
      ? calculatedAttempts.length > 0
        ? calculatedAttempts.reduce((sum, a) => sum + (a.costCents ?? 0), 0)
        : null
      : 0;

    // Prepopola il form "Correggi indirizzo" col dato già presente (mai
    // mostrato prima: il form partiva sempre vuoto anche quando l'indirizzo
    // fisico era già risolvibile da extraData) — stessa risoluzione colonne
    // usata realmente all'invio da PostalStrategy/SendDispatchService.
    const physicalAddressConfig = recipient.campaign.channelConfig?.['physicalAddressConfig'] as Record<string, unknown> | undefined;
    const resolvedAddress = resolvePhysicalAddress(recipient, physicalAddressConfig, {
      forSend: recipient.campaign.channelType === 'SEND',
    });

    const paymentConfig = recipient.campaign.channelConfig?.['paymentConfig'] as Record<string, unknown> | undefined;
    const payment = resolvePaymentData(recipient, paymentConfig);

    return {
      legalOutcome: legal ? { outcome: legal.outcome, reason: legal.reason, at: legal.at ? legal.at.toISOString() : null } : null,
      recipient: {
        id: recipient.id,
        codiceFiscale: recipient.codiceFiscale,
        fullName: recipient.fullName,
        email: recipient.email,
        pec: recipient.pec,
        status: recipient.status,
        physicalAddress: resolvedAddress,
        externalId: resolveExternalId(recipient.campaign, recipient),
      },
      campaign: {
        id: recipient.campaign.id,
        name: recipient.campaign.name,
        channelType: recipient.campaign.channelType,
        postalServiceType: (recipient.campaign.channelConfig?.['postalServiceType'] as string) || null,
        postalReturnReceipt: !!recipient.campaign.channelConfig?.['postalReturnReceipt'],
      },
      attempts: (() => {
        const fallbackProto = attempts.find((a) => a.protocolNumber !== null && a.protocolNumber !== undefined);
        return attempts.map((a) => {
          const appIoPayload = a.responsePayload?.['appIo'] as { success?: boolean; error?: string; messageId?: string; id?: string } | undefined;
          // Bug reale: `responsePayload.messageId`/`.id` sono chiavi generiche
          // riusate da altri canali per il proprio tracking (es.
          // pec.strategy.ts salva il Message-ID SMTP della PEC stessa in
          // `messageId`) — leggerle senza scoparle a channelType==='APP_IO'
          // mostrava il Message-ID SMTP della PEC come se fosse l'ID
          // messaggio App IO nella colonna "Protocollo" dello storico
          // tentativi. Il sotto-oggetto `appIo` (co-consegna) resta invece
          // sempre legittimo qualunque sia il canale primario.
          const directMessageId = a.channelType === 'APP_IO'
            ? (a.responsePayload?.['messageId'] as string)
              || (a.responsePayload?.['id'] as string)
              || (a.responsePayload?.['appIoMessageId'] as string)
              || undefined
            : undefined;
          const appIoMsgId = appIoPayload?.messageId
            || appIoPayload?.id
            || directMessageId
            || null;
          const protoNum = a.protocolNumber ?? fallbackProto?.protocolNumber ?? null;
          const protoYr = a.protocolYear ?? fallbackProto?.protocolYear ?? null;
          const protoAt = a.protocolledAt ?? fallbackProto?.protocolledAt ?? null;
          const resolvedAppIoMessageId = appIoPayload?.messageId || appIoPayload?.id || directMessageId || null;
          return {
            attemptNumber: a.attemptNumber,
            status: a.status,
            channelType: a.channelType,
            errorMessage: a.errorMessage,
            sentAt: a.sentAt ? a.sentAt.toISOString() : null,
            // created_at è timestamp without time zone (UTC letto come ora locale).
            createdAt: fromUtcWallClock(a.createdAt).toISOString(),
            appIo: appIoPayload
              ? { attempted: true as const, success: !!appIoPayload.success, error: appIoPayload.error ?? null, messageId: resolvedAppIoMessageId }
              : (a.channelType === 'APP_IO' && resolvedAppIoMessageId
                  ? { attempted: true as const, success: a.status === 'success', error: a.errorMessage, messageId: resolvedAppIoMessageId }
                  : { attempted: false as const }),
            appIoMessageId: appIoMsgId,
            iun: a.iun,
            sendStatus: a.sendStatus,
            sendStatusUpdatedAt: a.sendStatusUpdatedAt ? a.sendStatusUpdatedAt.toISOString() : null,
            sendStatusSince: sendStatusSince(a.sendStatus, a.sendStatusHistory, a.sendStatusUpdatedAt),
            sendLastCheckedAt: a.sendLastCheckedAt ? a.sendLastCheckedAt.toISOString() : null,
            sendStatusHistory: a.sendStatusHistory ?? null,
            sendTimeline: a.sendTimeline ?? null,
            // Solo tentativi diventati notifica PN (IUN assegnato, non falliti);
            // REFUSED/CANCELLED li esclude buildSendPerfection.
            sendPerfection: a.channelType === 'SEND' && !!a.iun && a.status !== 'failed'
              ? buildSendPerfection(a.sendStatus, a.sendStatusHistory, a.sendTimeline, new Date())
              : null,
            protocolNumber: protoNum,
            protocolYear: protoYr,
            protocolledAt: protoAt ? protoAt.toISOString() : null,
            postalTrackingId: a.postalTrackingId,
            postalStatus: a.postalStatus,
            postalStatusUpdatedAt: a.postalStatusUpdatedAt ? a.postalStatusUpdatedAt.toISOString() : null,
            postalDeliveryStatus: a.postalDeliveryStatus ?? null,
            postalDeliveryCode: a.postalDeliveryCode ?? null,
            postalDeliveryDate: a.postalDeliveryDate ? a.postalDeliveryDate.toISOString() : null,
            postalAcceptanceId: a.postalAcceptanceId ?? null,
            postalStatusHistory: a.postalStatusHistory ?? null,
            ...(a.channelType === 'POSTAL' || a.channelType === 'SEND'
              ? {
                posteVerification: posteByAttempt.has(a.id) ? toPosteVerificationDto(posteByAttempt.get(a.id)!) : null,
                posteVerifications: posteRows.filter((p) => p.attemptId === a.id).map(toPosteVerificationDto),
              }
              : {}),
            costCents: a.costCents ?? null,
            costCalculatedAt: a.costCalculatedAt ? a.costCalculatedAt.toISOString() : null,
            costBreakdown: a.costBreakdown ?? null,
          };
        });
      })(),
      downloads: downloads.map((d) => ({
        channel: d.channel,
        attachmentIndex: d.attachmentIndex,
        downloadedAt: d.downloadedAt.toISOString(),
      })),
      preview,
      appIoPreview,
      totalCostCents,
      attachments,
      payment,
      canReadAttachments,
      sendCancel: sendCancelState(recipient.campaign, latestAttempt, requester) ?? undefined,
    };
  }

  /**
   * Annulla su SEND la notifica del destinatario (ultimo attempt con IUN).
   * Solo admin o creatore della campagna, come le altre azioni che cambiano
   * una campagna. La richiesta si registra sull'attempt (responsePayload,
   * merge jsonb) e in audit; lo stato CANCELLED arriva dalla sincronizzazione.
   */
  async cancelSendNotification(recipientId: string, requester: CampaignRequester): Promise<{ iun: string; requestedAt: string; status: string }> {
    const recipient = await this.recipientRepo.findOne({ where: { id: recipientId }, relations: { campaign: true } });
    if (!recipient || !canViewCampaign(recipient.campaign, requester)) throw new NotFoundException(`Recipient ${recipientId} not found`);
    if (requester.role !== 'admin' && recipient.campaign.createdBy !== requester.username) {
      throw new ForbiddenException('Solo un amministratore o chi ha creato la campagna può annullare la notifica');
    }
    const attempt = await this.attemptRepo.findOne({
      where: { recipientId, channelType: 'SEND' },
      order: { attemptNumber: 'DESC' },
    });
    if (!attempt?.iun) throw new BadRequestException('Nessuna notifica SEND con IUN da annullare per questo destinatario');
    if (attempt.sendStatus === 'CANCELLED') throw new BadRequestException('La notifica risulta già annullata su SEND');

    const result = await this.sendLegalFacts.cancelNotification(attempt.iun);
    const requestedAt = new Date().toISOString();
    await this.attemptRepo.query(
      `UPDATE notification_attempts
          SET response_payload = coalesce(response_payload, '{}'::jsonb) || jsonb_build_object('cancellationRequestedAt', $2::text, 'cancellationRequestedBy', $3::text)
        WHERE id = $1`,
      [attempt.id, requestedAt, requester.username],
    );
    await this.auditLogs?.log({
      campaignId: recipient.campaign.id,
      campaignName: recipient.campaign.name,
      operator: requester.username,
      action: 'SEND_NOTIFICATION_CANCEL',
      details: { recipientId, attemptId: attempt.id, iun: attempt.iun, pnStatus: result.status, pnDetails: result.details },
    });
    return { iun: attempt.iun, requestedAt, status: result.status };
  }

  /**
   * Download admin dell'allegato di un destinatario — endpoint autenticato
   * operatore (JwtAuthGuard di default sul controller), a differenza del link
   * pubblico firmato usato nei body EMAIL/PEC/APP_IO
   * (PublicDownloadController, verifica HMAC+scadenza, nessun login). Nessun
   * incremento downloadCount/DownloadEvent: è una consultazione da backoffice,
   * non un download del cittadino.
   */
  async downloadAttachment(recipientId: string, index: number, requester: CampaignRequester): Promise<{ buffer: Buffer; filename: string }> {
    const recipient = await this.recipientRepo.findOne({ where: { id: recipientId }, relations: { campaign: true } });
    if (!recipient || !canViewCampaign(recipient.campaign, requester)) throw new NotFoundException(`Recipient ${recipientId} not found`);
    if (!canReadCampaignAttachments(recipient.campaign, requester)) {
      await this.auditLogs?.log({
        action: 'ATTACHMENT_ACCESS_DENIED',
        operator: requester.username,
        campaignId: recipient.campaign.id,
        campaignName: recipient.campaign.name,
        details: { endpoint: 'notifications-search/attachment', recipientId, attachmentIndex: index },
      });
      throw new ForbiddenException(ATTACHMENT_DENIED_MESSAGE);
    }

    const buffer = await this.attachmentService.generatePdfBuffer(recipient, index);
    const filename = resolveCustomAttachmentFilename(recipient, index) || `avviso_${recipientId.slice(0, 8)}_${index + 1}.pdf`;
    return { buffer, filename };
  }

  /**
   * Destinatario di una bozza / invio di prova non visibile → 404 come
   * getDetail. Gli atti opponibili delle campagne lanciate restano aperti a
   * ogni operatore (non sono allegati riservati).
   */
  private async assertRecipientVisible(recipientId: string, requester: CampaignRequester): Promise<void> {
    const recipient = await this.recipientRepo.findOne({ where: { id: recipientId }, relations: { campaign: true } });
    if (!recipient || !canViewCampaign(recipient.campaign, requester)) throw new NotFoundException(`Recipient ${recipientId} not found`);
  }

  async getSendLegalFacts(recipientId: string, requester: CampaignRequester): Promise<{ items: SendDocumentItem[] }> {
    await this.assertRecipientVisible(recipientId, requester);
    const attempt = await this.attemptRepo.findOne({
      where: { recipientId, channelType: 'SEND' },
      order: { createdAt: 'DESC' },
    });
    if (!attempt?.iun) return { items: [] };
    const items = await this.sendLegalFacts.listDocuments(attempt.iun);
    return { items };
  }

  async downloadSendLegalFact(recipientId: string, legalFactId: string, requester: CampaignRequester): Promise<SendLegalFactDownloadResult> {
    await this.assertRecipientVisible(recipientId, requester);
    const attempt = await this.attemptRepo.findOne({
      where: { recipientId, channelType: 'SEND' },
      order: { createdAt: 'DESC' },
    });
    if (!attempt?.iun) return { ready: false, error: 'Nessun IUN disponibile per questo destinatario' };
    return this.sendLegalFacts.downloadLegalFact(attempt.iun, legalFactId);
  }
}
