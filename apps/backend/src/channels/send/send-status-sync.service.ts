import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { AttemptStatus, NotificationAttempt } from '../../entities/notification-attempt.entity.js';
import { Campaign } from '../../entities/campaign.entity.js';
import { Recipient, RecipientStatus } from '../../entities/recipient.entity.js';
import { CampaignCompletionService } from '../../campaigns/campaign-completion.service.js';
import { AppSettingsService } from '../../settings/app-settings.service.js';
import type { SettingKey } from '../../settings/settings.registry.js';
import { PdndAuthService } from '../../pdnd/pdnd-auth.service.js';
import { extractSendStatusHistory, extractSendDigitalDomicile, extractSendAnalogCost, extractSendTimeline, extractSendPaymentNotice } from './send-status-history.util.js';
import { SendBaseFeeService } from './send-base-fee.service.js';
import { captureException } from '../../common/sentry.util.js';
import { errorMessage } from '../../common/error-message.js';

const BATCH_SIZE = 200;
// Backfill una tantum (spec Step 0): i terminali non vengono piu' ripollati, quindi
// la loro timeline salvata non ha `details`. Questo predicato li ripesca finche'
// il primo evento non ha `details` (extractSendTimeline lo mette sempre, anche `{}`);
// dopo il salvataggio si chiude da solo. Timeline vuota/NULL = non legacy: niente loop.
// Seconda parte: timeline gia' ripollata con `details` ma senza indirizzi (tenuti solo dal
// task 9): un evento analogico con details e senza physicalAddress va ripollato una volta.
export const LEGACY_TIMELINE_SQL =
  "((jsonb_array_length(COALESCE(attempt.send_timeline, '[]'::jsonb)) > 0 AND NOT (attempt.send_timeline -> 0 ? 'details')) OR EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(attempt.send_timeline, '[]'::jsonb)) e WHERE e->>'category' = 'SEND_ANALOG_DOMICILE' AND e->'details' IS NOT NULL AND NOT (e->'details' ? 'physicalAddress')))";
// Round-robin: ultimo controllo, non created_at fisso (vedi markChecked).
const ROUND_ROBIN_ORDER = 'COALESCE(attempt.send_last_checked_at, attempt.created_at)';
const TERMINAL_STATUSES = ['VIEWED', 'EFFECTIVE_DATE', 'UNREACHABLE', 'CANCELLED', 'RETURNED_TO_SENDER', 'REFUSED'];

/**
 * Errori di validazione PN (`ProblemError`: code, detail, element) in un
 * messaggio leggibile dall'operatore, salvato su attempt.errorMessage.
 */
export function formatPnRefusalErrors(errors: unknown): string {
  const list = Array.isArray(errors) ? errors : [];
  const parts = list.map((e) => {
    if (!e || typeof e !== 'object') return String(e);
    const { code, detail, element } = e as Record<string, unknown>;
    const text = [code, detail].filter((v) => typeof v === 'string' && v).join(': ');
    const where = typeof element === 'string' && element ? ` (${element})` : '';
    return (text || JSON.stringify(e)) + where;
  });
  const message = parts.length > 0 ? parts.join('; ') : 'motivo non indicato da PN';
  return `Rifiutata da SEND: ${message}`.slice(0, 2000);
}

@Injectable()
export class SendStatusSyncService {
  private readonly logger = new Logger(SendStatusSyncService.name);
  /** Giro del cron in corso (guardia anti-sovrapposizione in handleCron). */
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
    private readonly baseFee: SendBaseFeeService,
    private readonly campaignCompletion: CampaignCompletionService,
  ) {}

  // Ogni 2 minuti, 200 + 200 GET al massimo (~1,7 req/s verso PN): con 10k
  // notifiche aperte ognuna è ricontrollata ogni ~1h40 (prima ~4h, e solo le
  // 200 più vecchie, vedi markChecked).
  @Cron('*/2 * * * *')
  async handleCron(): Promise<void> {
    // Un giro alla volta: 400 GET a PN possono durare più dei 2 minuti del
    // cron, e un giro sovrapposto riprenderebbe gli stessi attempt (il loro
    // send_last_checked_at non è ancora avanzato) — chiamate doppie a PN.
    if (this.running) return;
    this.running = true;
    try {
      await this.resolveMissingIun();
      await this.updateStatuses();
    } finally {
      this.running = false;
    }
  }

  /**
   * Bug reale (10k SEND in 24 h, tutte ferme ad "Accettata" mentre su SEND
   * avanzavano): con ORDER BY created_at fisso e batch da 200, gli attempt
   * più vecchi non terminali (giorni in DELIVERING) tornavano in testa a ogni
   * giro e gli altri non venivano mai controllati. Avanza a OGNI controllo,
   * anche senza cambi e su errore, così il batch ruota su tutti i candidati
   * (stesso schema di postal_last_checked_at).
   */
  private async markChecked(attempt: NotificationAttempt): Promise<void> {
    try {
      await this.attemptRepo.update(attempt.id, { sendLastCheckedAt: new Date() });
    } catch (err) {
      this.logger.warn(`Aggiornamento send_last_checked_at fallito per attempt ${attempt.id}: ${errorMessage(err)}`);
    }
  }

  private async getEnvAndBaseUrl(): Promise<{ envKey: 'test' | 'prod'; baseUrl: string; apiKey: string; purposeId: string }> {
    const env = await this.settings.get<string>('send.environment');
    const envKey = env === 'produzione' ? 'prod' : 'test';
    const baseUrl = await this.settings.get<string>(`send.${envKey}.baseUrl` as SettingKey);
    const apiKey = await this.settings.get<string>(`send.${envKey}.apiKey` as SettingKey);
    const purposeId = await this.settings.get<string>(`send.${envKey}.purposeId` as SettingKey);
    return { envKey, baseUrl, apiKey, purposeId };
  }

  /**
   * Rifiuto PN in validazione: la notifica non esiste (niente IUN), quindi è
   * un invio fallito, non riuscito. Prima restava SUCCESS/SENT con il solo
   * sendStatus REFUSED: campagna "Completata", motivo solo nel log e nessun
   * modo di riprovare (retryRecipient vuole FAILED). Update guardato su
   * SUCCESS come markSuccess/markFailed di SendDispatchService.
   */
  private async markRefused(attempt: NotificationAttempt, reason: string): Promise<void> {
    const now = new Date();
    const result = await this.attemptRepo.update(
      { id: attempt.id, status: AttemptStatus.SUCCESS },
      { status: AttemptStatus.FAILED, errorMessage: reason, sendStatus: 'REFUSED', sendStatusUpdatedAt: now },
    );
    if (!result.affected) {
      // Attempt non più SUCCESS (es. annullato): registra solo lo stato PN.
      attempt.sendStatus = 'REFUSED';
      attempt.sendStatusUpdatedAt = now;
      await this.attemptRepo.save(attempt);
      return;
    }
    const recipient = await this.recipientRepo.findOneBy({ id: attempt.recipientId });
    if (!recipient) return;
    const moved = await this.recipientRepo.update(
      { id: recipient.id, status: RecipientStatus.SENT },
      { status: RecipientStatus.FAILED },
    );
    if (moved.affected) {
      await this.campaignRepo.decrement({ id: recipient.campaignId }, 'sentCount', 1);
      await this.campaignRepo.increment({ id: recipient.campaignId }, 'failedCount', 1);
    }
    await this.campaignCompletion.refreshAfterLateFailure(recipient.campaignId);
  }

  async resolveMissingIun(): Promise<void> {
    const { envKey, baseUrl, apiKey, purposeId } = await this.getEnvAndBaseUrl();
    const attempts = await this.attemptRepo
      .createQueryBuilder('attempt')
      .where('attempt.channel_type = :ch', { ch: 'SEND' })
      .andWhere('attempt.iun IS NULL')
      .andWhere("attempt.response_payload ->> 'notificationRequestId' IS NOT NULL")
      // REFUSED ancora SUCCESS = rifiuto registrato prima che diventasse un
      // fallimento (solo sendStatus, motivo perso): ripollato una volta per
      // rileggere gli errori da PN e applicare markRefused. Dopo resta FAILED
      // e la query non lo ripesca più.
      .andWhere(
        '(attempt.send_status IS NULL OR (attempt.send_status = :refused AND attempt.status = :success))',
        { refused: 'REFUSED', success: AttemptStatus.SUCCESS },
      )
      .orderBy(ROUND_ROBIN_ORDER, 'ASC')
      .take(BATCH_SIZE)
      .getMany();

    if (attempts.length === 0) return;
    const voucher = await this.pdndAuth.getVoucher(envKey, purposeId);

    for (const attempt of attempts) {
      const requestId = (attempt.responsePayload as Record<string, unknown>)['notificationRequestId'] as string;
      try {
        const res = await fetch(`${baseUrl}/delivery/v2.6/requests?notificationRequestId=${encodeURIComponent(requestId)}`, {
          headers: { 'x-api-key': apiKey, Authorization: `Bearer ${voucher}` },
        });
        const text = await res.text();
        if (!res.ok) {
          this.logger.warn(`Verifica richiesta SEND ${requestId} fallita: HTTP ${res.status} — ${text.slice(0, 300)}`);
          continue;
        }
        const data = JSON.parse(text) as { notificationRequestStatus: string; iun?: string; errors?: unknown[] };
        if (data.notificationRequestStatus === 'ACCEPTED' && data.iun) {
          attempt.iun = data.iun;
          attempt.sendStatus = 'ACCEPTED';
          attempt.sendStatusUpdatedAt = new Date();
          await this.attemptRepo.save(attempt);
        } else if (data.notificationRequestStatus === 'REFUSED') {
          this.logger.warn(`Richiesta SEND ${requestId} rifiutata da PN: ${JSON.stringify(data.errors ?? [])}`);
          await this.markRefused(attempt, formatPnRefusalErrors(data.errors));
        }
      } catch (err) {
        this.logger.warn(`Errore risoluzione IUN per richiesta SEND ${requestId}: ${errorMessage(err)}`);
        captureException(err instanceof Error ? err : new Error(String(err)), {
          attemptId: attempt.id,
          channel: 'SEND',
          stage: 'resolveMissingIun',
        });
      } finally {
        await this.markChecked(attempt);
      }
    }
  }

  async updateStatuses(): Promise<void> {
    const { envKey, baseUrl, apiKey, purposeId } = await this.getEnvAndBaseUrl();
    const attempts = await this.attemptRepo
      .createQueryBuilder('attempt')
      .where('attempt.channel_type = :ch', { ch: 'SEND' })
      .andWhere('attempt.iun IS NOT NULL')
      // Terminali ripescati anche se il costo è stato calcolato PRIMA dell'ultimo
      // cambio stato: il costo cartaceo compare in timeline solo dopo (bug reale:
      // tutte le SEND ferme alla sola base fee). Ricalcolate una volta, poi
      // cost_calculated_at >= send_status_updated_at le esclude di nuovo.
      .andWhere(
        '(attempt.send_status IS NULL OR attempt.send_status NOT IN (:...terminal) OR attempt.cost_cents IS NULL'
          + ' OR attempt.cost_calculated_at IS NULL OR attempt.cost_calculated_at < attempt.send_status_updated_at'
          + ` OR ${LEGACY_TIMELINE_SQL})`,
        { terminal: TERMINAL_STATUSES },
      )
      // Prima il sync live, poi il backfill legacy: con tante timeline vecchie il
      // batch non deve riempirsi solo di backfill lasciando ferme le notifiche in corso.
      .orderBy(`CASE WHEN ${LEGACY_TIMELINE_SQL} THEN 1 ELSE 0 END`, 'ASC')
      .addOrderBy(ROUND_ROBIN_ORDER, 'ASC')
      .take(BATCH_SIZE)
      .getMany();

    if (attempts.length === 0) return;
    const voucher = await this.pdndAuth.getVoucher(envKey, purposeId);

    for (const attempt of attempts) {
      try {
        const res = await fetch(`${baseUrl}/delivery/v2.9/notifications/sent/${attempt.iun}`, {
          headers: { 'x-api-key': apiKey, Authorization: `Bearer ${voucher}` },
        });
        const text = await res.text();
        if (!res.ok) {
          this.logger.warn(`Aggiornamento stato SEND IUN ${attempt.iun} fallito: HTTP ${res.status} — ${text.slice(0, 300)}`);
          continue;
        }
        const data = JSON.parse(text) as { notificationStatus: string };

        let changed = false;
        if (data.notificationStatus && data.notificationStatus !== attempt.sendStatus) {
          attempt.sendStatus = data.notificationStatus;
          attempt.sendStatusUpdatedAt = new Date();
          attempt.sendDigitalDomicile = extractSendDigitalDomicile(data);
          changed = true;
        }

        // Storico stati e timeline confrontati a ogni poll, non solo al cambio
        // stato: fatti come il ritiro presso un punto RADD o gli avanzamenti del
        // recapitista arrivano mentre lo stato resta lo stesso (es. DELIVERED).
        const history = extractSendStatusHistory(data);
        if (JSON.stringify(history) !== JSON.stringify(attempt.sendStatusHistory ?? [])) {
          attempt.sendStatusHistory = history;
          changed = true;
        }
        const timeline = extractSendTimeline(data);
        if (JSON.stringify(timeline) !== JSON.stringify(attempt.sendTimeline ?? [])) {
          attempt.sendTimeline = timeline;
          changed = true;
        }

        // Costo ricalcolato ogni volta che la timeline porta un costo cartaceo
        // diverso da quello salvato — non solo alla prima sincronizzazione:
        // l'invio analogico (e il suo analogCost) arriva giorni dopo l'accettazione.
        const analog = extractSendAnalogCost(data);
        const storedBreakdown = attempt.costBreakdown as { baseFeeCents?: number; baseFeeSource?: 'pn' | 'config'; analogEvents?: Array<{ analogCostCents: number }> } | null;
        const storedAnalogCents = (storedBreakdown?.analogEvents ?? []).reduce((sum, e) => sum + (e.analogCostCents ?? 0), 0);
        if (attempt.costCents === null || analog.analogCostCents !== storedAnalogCents) {
          // Costo base reale da PN solo con avviso pagoPA (GET price): già
          // ottenuto da PN → riusato; dal valore configurato → si riprova a
          // ogni ricalcolo finché c'è un avviso, senza avviso resta quello.
          const notice = extractSendPaymentNotice(data);
          const storedBaseFee = typeof storedBreakdown?.baseFeeCents === 'number'
            ? { cents: storedBreakdown.baseFeeCents, source: storedBreakdown.baseFeeSource ?? 'config' as const }
            : null;
          const baseFee = storedBaseFee && (storedBaseFee.source === 'pn' || !notice)
            ? storedBaseFee
            : await this.baseFee.resolve(envKey, baseUrl, apiKey, voucher, notice?.creditorTaxId ?? null, notice?.noticeCode ?? null);
          attempt.costCents = baseFee.cents + analog.analogCostCents;
          attempt.costCalculatedAt = new Date();
          attempt.costBreakdown = { baseFeeCents: baseFee.cents, baseFeeSource: baseFee.source, analogEvents: analog.events };
          changed = true;
        } else if (!attempt.costCalculatedAt || (attempt.sendStatusUpdatedAt && attempt.costCalculatedAt < attempt.sendStatusUpdatedAt)) {
          // Verificato, nessuna variazione: avanza solo il timestamp così
          // l'attempt terminale esce dal batch invece di essere ripescato per sempre.
          attempt.costCalculatedAt = new Date();
          changed = true;
        }

        if (changed) await this.attemptRepo.save(attempt);
      } catch (err) {
        this.logger.warn(`Errore aggiornamento stato SEND IUN ${attempt.iun}: ${errorMessage(err)}`);
        captureException(err instanceof Error ? err : new Error(String(err)), {
          attemptId: attempt.id,
          channel: 'SEND',
          stage: 'updateStatuses',
        });
      } finally {
        await this.markChecked(attempt);
      }
    }
  }
}
