import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { NotificationAttempt, AttemptStatus } from '../../entities/notification-attempt.entity.js';
import { Campaign } from '../../entities/campaign.entity.js';
import { Recipient, RecipientStatus } from '../../entities/recipient.entity.js';
import { AppSettingsService } from '../../settings/app-settings.service.js';
import type { SettingKey } from '../../settings/settings.registry.js';
import { PdndAuthService } from '../../pdnd/pdnd-auth.service.js';
import { AttachmentService, resolveAttachmentsConfig } from '../../attachments/attachment.service.js';
import { SendAttachmentUploadService } from './send-attachment-upload.service.js';
import { resolvePaymentData, resolvePhysicalAddress } from '../payment-config.util.js';
import { getEffectiveRetentionDays } from '../../campaigns/retention.util.js';
import { CampaignCompletionService } from '../../campaigns/campaign-completion.service.js';
import { resolveSubjectTemplate } from '../subject-mapping.util.js';
import { sendSubjectTooLong } from './send-limits.js';
import { splitDenominazione, type DenominazioneAbbreviation } from '../postal/denominazione.util.js';
import { captureException } from '../../common/sentry.util.js';
import { isPartitaIva } from '../tax-id.util.js';
import { errorMessage } from '../../common/error-message.js';
import { ShutdownService } from '../../shutdown/shutdown.service.js';

const BATCH_SIZE = 200;

function interpolate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? `{{${key}}}`);
}

/**
 * Demone SEND-specifico: invia a PN gli attempt già protocollati (colonne
 * protocolNumber/protocolYear scritte da ProtocollazioneSyncService) e non
 * ancora inviati. Sostituisce la logica sincrona che era in SendStrategy.send()/
 * job BullMQ — SEND non passa più dalla coda BullMQ (vedi campaigns.service.ts).
 */
@Injectable()
export class SendDispatchService {
  private readonly logger = new Logger(SendDispatchService.name);
  private running = false;

  constructor(
    @InjectRepository(NotificationAttempt)
    private readonly attemptRepo: Repository<NotificationAttempt>,
    @InjectRepository(Recipient)
    private readonly recipientRepo: Repository<Recipient>,
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,
    private readonly settings: AppSettingsService,
    private readonly pdndAuth: PdndAuthService,
    private readonly attachments: AttachmentService,
    private readonly attachmentUpload: SendAttachmentUploadService,
    private readonly campaignCompletion: CampaignCompletionService,
    private readonly shutdown: ShutdownService,
  ) {}

  @Cron('*/2 * * * *')
  async handleCron(): Promise<void> {
    if (this.running) {
      this.logger.warn('Tick precedente di SendDispatchService ancora in corso — salto questo giro per evitare doppio invio.');
      return;
    }
    this.running = true;
    try {
      // Lo stop del backend aspetta il giro: interrotto tra l'accettazione di PN
      // e markSuccess, l'attempt verrebbe rispedito al riavvio.
      await this.shutdown.track('SendDispatchService', () => this.runOnce());
    } finally {
      this.running = false;
    }
  }

  private async runOnce(): Promise<void> {
    // Due query separate invece di un unico leftJoinAndSelect+orderBy+take:
    // TypeORM (0.3.30) lancia "Cannot read properties of undefined (reading
    // 'databaseName')" in createOrderByCombinedWithSelectExpression quando
    // take()+orderBy() sono combinati con leftJoinAndSelect su relazioni
    // dichiarate per stringa (@ManyToOne('Campaign', ...)) come in questo
    // schema — bug interno riproducibile in isolamento, non risolvibile
    // riordinando le chiamate del query builder. La prima query (nessun join)
    // seleziona solo gli id nell'ordine/limite corretti; la seconda carica le
    // relazioni per quegli id, senza orderBy/take.
    const candidateIds = (
      await this.attemptRepo
        .createQueryBuilder('attempt')
        .select('attempt.id', 'id')
        .where('attempt.channel_type = :ch', { ch: 'SEND' })
        .andWhere('attempt.status = :status', { status: AttemptStatus.QUEUED })
        .andWhere('attempt.protocolled_at IS NOT NULL')
        .andWhere("attempt.response_payload ->> 'notificationRequestId' IS NULL")
        .orderBy('attempt.created_at', 'ASC')
        .take(BATCH_SIZE)
        .getRawMany<{ id: string }>()
    ).map((row) => row.id);

    if (candidateIds.length === 0) return;

    const attempts = await this.attemptRepo.find({
      where: { id: In(candidateIds) },
      relations: { recipient: { campaign: true } },
    });

    for (const attempt of attempts) {
      if (this.shutdown.stopping) break;
      try {
        await this.dispatchOne(attempt);
      } catch (err) {
        this.logger.warn(`Invio SEND fallito per attempt ${attempt.id}: ${errorMessage(err)}`);
        captureException(err instanceof Error ? err : new Error(String(err)), {
          attemptId: attempt.id,
          channel: 'SEND',
          recipientId: attempt.recipient.id,
        });
        await this.markFailed(attempt, errorMessage(err));
      }
    }
  }

  private async dispatchOne(attempt: NotificationAttempt): Promise<void> {
    const recipient = attempt.recipient;
    const campaign = recipient.campaign;
    const cfg = campaign.channelConfig as Record<string, unknown>;

    const env = await this.settings.get<string>('send.environment');
    const envKey = env === 'produzione' ? 'prod' : 'test';
    const prefix = `send.${envKey}`;
    const baseUrl = await this.settings.get<string>(`${prefix}.baseUrl` as SettingKey);
    // PN richiede ENTRAMBI gli header su ogni chiamata: x-api-key (portale
    // self-care PN) e Authorization: Bearer <voucher PDND> — confermato dalla
    // documentazione ufficiale developer.pagopa.it (esempio curl verbatim),
    // non solo dallo spec OpenAPI backend (che documenta solo x-api-key, senza
    // il layer di gateway PDND davanti). Vedi settings.registry.ts.
    const apiKey = await this.settings.get<string>(`${prefix}.apiKey` as SettingKey);
    const purposeId = await this.settings.get<string>(`${prefix}.purposeId` as SettingKey);
    const voucher = await this.pdndAuth.getVoucher(envKey, purposeId);

    const vars: Record<string, string> = { fullName: recipient.fullName ?? '', codiceFiscale: recipient.codiceFiscale };
    const subject = interpolate(resolveSubjectTemplate(campaign, recipient), vars);
    // Controllo prima di caricare gli allegati: PN rifiuterebbe comunque la
    // richiesta, meglio un motivo leggibile e nessun upload sprecato.
    const subjectError = sendSubjectTooLong(subject);
    if (subjectError) throw new Error(subjectError);
    const paProtocolNumber = `${attempt.protocolNumber}/${attempt.protocolYear}`;

    const attachmentsConfig = resolveAttachmentsConfig(campaign.channelConfig);
    const docCount = Math.max(attachmentsConfig.length, 1);
    // Un retry (nuovo attempt, vedi campaigns.service.ts#retryRecipient) può
    // ereditare uploadedDocuments dall'ultimo tentativo dello stesso
    // destinatario: se un documento è già stato caricato su PN in precedenza
    // (es. l'attempt è fallito DOPO l'upload ma PRIMA del POST v2.6/requests),
    // lo riusiamo invece di ricaricarlo — l'oggetto S3 è già lì, gli URL
    // presigned scadono ma key/versionToken restano validi come riferimento.
    const uploadedByIdx = new Map((attempt.uploadedDocuments ?? []).map((d) => [d.docIdx, d]));
    const documents: Array<Record<string, unknown>> = [];
    for (let idx = 0; idx < docCount; idx++) {
      let uploaded = uploadedByIdx.get(idx);
      if (!uploaded) {
        const buffer = await this.attachments.generatePdfBuffer(recipient, idx);
        const result = await this.attachmentUpload.preloadAndUpload(baseUrl, apiKey, voucher, buffer, 'application/pdf', `doc-${idx}`);
        uploaded = { docIdx: idx, key: result.key, versionToken: result.versionToken, sha256Base64: result.sha256Base64 };
        uploadedByIdx.set(idx, uploaded);
        // Scrittura durevole subito dopo ogni upload riuscito: se il demone si
        // ferma a metà di un documento multi-allegato, il prossimo giro (o un
        // retry) non ricarica quelli già presenti su PN.
        attempt.uploadedDocuments = [...uploadedByIdx.values()];
        await this.attemptRepo.update({ id: attempt.id, status: AttemptStatus.QUEUED }, { uploadedDocuments: attempt.uploadedDocuments });
      }
      documents.push({
        ref: { key: uploaded.key, versionToken: uploaded.versionToken },
        title: subject,
        digests: { sha256: uploaded.sha256Base64 },
        contentType: 'application/pdf',
        // docIdx nello schema NotificationDocument di PN è type:string
        // (pattern ^\d+$), non un numero — un numero JSON fa fallire la
        // validazione allOf del documento (errore reale riscontrato:
        // "instance failed to match all required schemas (matched only 1
        // out of 2)", dove i 2 branch sono NotificationAttachment + l'oggetto
        // extra con title/docIdx).
        docIdx: String(idx),
      });
    }

    const senderTaxId = await this.settings.get<string>('send.senderTaxId' as SettingKey);
    const senderDenomination = await this.settings.get<string>('brand.name' as SettingKey);
    const taxonomyCode = cfg['taxonomyCode'] as string;
    const physicalCommunicationType = (cfg['physicalCommunicationType'] as string) || 'AR_REGISTERED_LETTER';
    const group = await this.settings.get<string>(`${prefix}.group` as SettingKey);

    const paymentConfig = cfg['paymentConfig'] as Record<string, unknown> | undefined;
    const resolvedPayment = resolvePaymentData(recipient, paymentConfig);
    const payments =
      resolvedPayment?.noticeCode && resolvedPayment.amountCents != null
        ? [{
            pagoPa: {
              noticeCode: resolvedPayment.noticeCode,
              creditorTaxId: resolvedPayment.creditorTaxId || senderTaxId || '',
              // Con notificationFeePolicy FLAT_RATE (sotto) PN rifiuta applyCost=true:
              // "PagoPA applyCostFlg must not be valorized for any payment".
              // Il costo di notifica si aggiunge all'avviso solo in DELIVERY_MODE.
              applyCost: false
            }
          }]
        : undefined;

    // PN richiede physicalAddress quando non risolve un domicilio digitale
    // legale per il destinatario (es. non trovato su ANPR/INAD) — errore reale
    // riscontrato in produzione: "PhysicalAddress cannot be null". Configurabile
    // per campagna (colonne CSV), analogo a paymentConfig.
    const physicalAddressConfig = cfg['physicalAddressConfig'] as Record<string, unknown> | undefined;
    const physicalAddress = resolvePhysicalAddress(recipient, physicalAddressConfig, { forSend: true });

    const abbreviationsRaw = await this.settings.get<string>('notifiche.denominazioneAbbreviations');
    let abbreviations: DenominazioneAbbreviation[] = [];
    try {
      abbreviations = JSON.parse(abbreviationsRaw || '[]');
    } catch {
      this.logger.warn(`notifiche.denominazioneAbbreviations non è JSON valido, ignorata: ${abbreviationsRaw}`);
    }
    // SEND ha un solo campo denomination (max 88 char, verificato su spec PN
    // raw) — riusa splitDenominazione solo per l'abbreviazione (maxPerLine=88
    // disabilita di fatto lo split multi-riga per nomi fino a 88 char).
    const { denominazione1: denomination, truncated: denominationTruncated } = splitDenominazione(
      recipient.fullName ?? recipient.codiceFiscale,
      abbreviations,
      88,
    );
    if (denominationTruncated) {
      this.logger.warn(
        `Denomination troncata per destinatario ${recipient.codiceFiscale}: nome oltre gli 88 caratteri disponibili`,
      );
    }

    const payload: Record<string, unknown> = {
      // Deterministico sull'attemptId: un retry del demone (crash, errore rete)
      // riusa lo stesso token, PN deduplica invece di creare una seconda
      // notifica legale. La protocollazione è già persistita PRIMA che questo
      // demone giri (vedi ProtocollazioneSyncService) — un retry non rifà mai
      // la protocollazione, chiude il rischio di doppio paProtocolNumber.
      idempotenceToken: attempt.id,
      paProtocolNumber,
      notificationFeePolicy: 'FLAT_RATE',
      physicalCommunicationType,
      senderDenomination,
      senderTaxId,
      taxonomyCode,
      subject,
      ...(group ? { group } : {}),
      recipients: [{
        // P.IVA (11 cifre) = persona giuridica: PN valida recipientType
        // contro il formato del taxId, PF fisso rifiutava le imprese.
        recipientType: isPartitaIva(recipient.codiceFiscale) ? 'PG' : 'PF',
        taxId: recipient.codiceFiscale,
        denomination,
        ...(payments ? { payments } : {}),
        ...(physicalAddress ? { physicalAddress } : {}),
      }],
      documents,
    };

    // Ultimo controllo prima del POST, l'unico passo che notifica davvero:
    // l'attempt può essere stato annullato durante gli upload (cancel() o
    // eliminazione di una campagna in coda, che annulla e poi cancella le
    // righe) — senza questo la notifica partirebbe senza più traccia locale.
    if (!(await this.attemptRepo.exists({ where: { id: attempt.id, status: AttemptStatus.QUEUED } }))) {
      this.logger.warn(`Attempt ${attempt.id} non più QUEUED prima dell'invio a PN (annullato): notifica non inviata.`);
      return;
    }

    const response = await fetch(`${baseUrl}/delivery/v2.6/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, Authorization: `Bearer ${voucher}` },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`SEND API error: HTTP ${response.status}${detail ? ` — ${detail.slice(0, 500)}` : ''}`);
    }

    const data = (await response.json()) as { notificationRequestId: string };
    this.logger.log(`Notifica SEND accettata per attempt ${attempt.id}: notificationRequestId=${data.notificationRequestId}`);
    await this.markSuccess(attempt, campaign, { notificationRequestId: data.notificationRequestId });
  }

  private async markSuccess(attempt: NotificationAttempt, campaign: Campaign, responsePayload: Record<string, unknown>): Promise<void> {
    const retentionMaxDays = await this.settings.get<number>('retention.maxDays');
    const retentionDays = getEffectiveRetentionDays(campaign, retentionMaxDays);
    const attachmentExpiresAt = new Date(Date.now() + retentionDays * 86400 * 1000);

    // Update guardato su status=QUEUED (non blind save): se l'attempt è stato
    // annullato (cancel()) mentre l'invio a PN era in volo, non deve tornare
    // indietro a SUCCESS né gonfiare sentCount per una notifica che l'operatore
    // ha già considerato cancellata.
    const result = await this.attemptRepo.update(
      { id: attempt.id, status: AttemptStatus.QUEUED },
      // responsePayload è una colonna jsonb tipata Record<string, unknown> | null:
      // il tipo _QueryDeepPartialEntity di TypeORM prova a rendere l'oggetto
      // ricorsivamente parziale e non combacia con un Record generico — cast
      // esplicito, stesso pattern necessario per qualunque colonna jsonb "libera".
      { status: AttemptStatus.SUCCESS, sentAt: new Date(), responsePayload } as unknown as Parameters<typeof this.attemptRepo.update>[1],
    );
    if (!result.affected) {
      this.logger.warn(`Attempt ${attempt.id} non più QUEUED (probabile cancel() concorrente) — invio a PN riuscito ma esito SUCCESS non applicato, contatori non toccati.`);
      return;
    }
    await this.recipientRepo.update(attempt.recipient.id, { status: RecipientStatus.SENT, attachmentExpiresAt });
    await this.campaignRepo.increment({ id: campaign.id }, 'sentCount', 1);
    await this.campaignCompletion.checkAndComplete(campaign.id);
  }

  private async markFailed(attempt: NotificationAttempt, message: string): Promise<void> {
    // Stesso guard di markSuccess: non sovrascrivere un attempt non più QUEUED.
    const result = await this.attemptRepo.update(
      { id: attempt.id, status: AttemptStatus.QUEUED },
      { status: AttemptStatus.FAILED, errorMessage: message },
    );
    if (!result.affected) {
      this.logger.warn(`Attempt ${attempt.id} non più QUEUED (probabile cancel() concorrente) — invio a PN fallito ma esito FAILED non applicato, contatori non toccati.`);
      return;
    }
    await this.recipientRepo.update(attempt.recipient.id, { status: RecipientStatus.FAILED });
    await this.campaignRepo.increment({ id: attempt.recipient.campaign.id }, 'failedCount', 1);
    await this.campaignCompletion.checkAndComplete(attempt.recipient.campaign.id);
  }
}
