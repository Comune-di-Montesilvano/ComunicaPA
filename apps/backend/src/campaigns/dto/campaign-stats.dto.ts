import type { PostalLegalOutcome } from '../postal-legal-outcome.util.js';

export interface CampaignStatsDto {
  campaignId: string;
  totalRecipients: number;
  totalSent: number;
  totalDownloaded: number;
  downloadPercentage: number;
  lastDownloadAt: Date | null;
}

export interface RecipientStatDto {
  id: string;
  fullName: string | null;
  codiceFiscale: string;
  email: string | null;
  pec: string | null;
  status: string;
  downloadCount: number;
  firstDownloadedAt: Date | null;
  lastDownloadedAt: Date | null;
  attachmentDeletedAt: Date | null;
  /** Campagna in cui il destinatario è stato rimandato (reinvio partito), se c'è. */
  resentCampaign?: { id: string; name: string } | null;
  /** Presenti solo per campagne SEND o POSTAL (join su ultimo NotificationAttempt). */
  iun?: string | null;
  sendStatus?: string | null;
  sendStatusUpdatedAt?: Date | null;
  /** SEND: da quando la notifica è nello stato attuale secondo PN (vedi sendStatusSince). */
  sendStatusSince?: string | null;
  /** SEND: ultimo controllo dello stato su PN (round-robin del sync). */
  sendLastCheckedAt?: Date | null;
  /** SEND: data con valore legale di avvenuta notifica (perfezionamento, vedi send-legal-date.util.ts). */
  sendLegalAt?: string | null;
  /** SEND: data legale di notifica per l'ente (messa a disposizione, vedi sendEntityLegalDateOf). */
  sendEntityLegalAt?: string | null;
  protocolNumber?: number | null;
  protocolYear?: number | null;
  postalTrackingId?: string | null;
  postalStatus?: string | null;
  postalStatusUpdatedAt?: Date | null;
  postalDeliveryStatus?: string | null;
  postalDeliveryCode?: number | null;
  postalDeliveryDate?: Date | null;
  postalAcceptanceId?: string | null;
  /** Verifica consegna su tracking Poste (ultimo attempt POSTAL), vedi poste-tracking-effective.util.ts. */
  posteVerificationStatus?: string | null;
  posteDeliveredAt?: Date | null;
  /** Solo POSTAL: esito legale derivato (spec 2026-09-28-postal-esito-legale). */
  legalOutcome?: PostalLegalOutcome | null;
  legalOutcomeReason?: string | null;
  legalOutcomeAt?: Date | null;
  /** Invio dell'ultimo tentativo. */
  sentAt?: Date | null;
  /** Numero di tentativi di invio. */
  attemptsCount?: number;
  /** Motivo dell'ultimo tentativo se fallito. */
  lastError?: string | null;
  /** Primo download da qualunque fonte: per i canali digitali è la data di lettura. */
  firstReadAt?: Date | null;
  costCents?: number | null;
  /** Esito ultima verifica INAD — `diverted` guida il filtro client-side del bottone "Rimanda a questi N" (widget multicanale). */
  inadCheck?: { found: boolean; diverted: boolean } | null;
  /** Esito verifica firma digitale allegato (solo campagne SEND). */
  signatureCheck?: { valid: boolean; reason: string | null } | null;
}

export interface RecipientStatsPageDto {
  campaignId: string;
  page: number;
  pageSize: number;
  total: number;
  items: RecipientStatDto[];
}

export interface ChannelBreakdownDto {
  primaryOnly: number;
  both: number;
  appIoOnly: number;
  appIoDespitePrimaryFail: number;
  neither: number;
  /** Destinatari con un dirottamento INAD reale (indirizzo trovato diverso da quello configurato). */
  inadDiverted: number;
  /** Configurazione canale secondario App IO al lancio — mai inferibile dai soli conteggi (tutti zero può significare "non configurato" o "configurato ma nessun esito ancora"). */
  appIoMode: 'none' | 'parallel' | 'exclusive';
  /** true se il check domicilio digitale (INAD/Registro Imprese) è stato eseguito al lancio per almeno un destinatario — setting globale al momento del lancio, non salvato sulla campagna. */
  inadCheckRan: boolean;
}

/** Conteggio destinatari SENT per canale effettivo di consegna (chiavi = NotificationChannel osservati). */
export type EffectiveChannelBreakdownDto = Record<string, number>;

export interface DownloadCombinationDto {
  /** Canali da cui il destinatario ha scaricato (ordinati); [] = nessun download. */
  channels: string[];
  count: number;
  /**
   * true = destinatario notificato con successo (primario o App IO
   * co-consegna); false = ha scaricato pur non risultando notificato con
   * successo (es. portale con link ancora valido nonostante l'invio
   * fallito). Il denominatore delle percentuali lato UI è `sentCount`, non
   * il totale destinatari: mescolare i falliti (che non hanno mai avuto un
   * link da scaricare) nella stessa percentuale dei "non scaricato" era
   * fuorviante.
   */
  sentSuccessfully: boolean;
}

export interface DownloadCombinationStatsDto {
  /** Destinatari notificati con successo — denominatore delle percentuali di download. */
  sentCount: number;
  combinations: DownloadCombinationDto[];
  /**
   * Solo campagne POSTAL: destinatari con SOLO la lettera cartacea (nessuna
   * co-consegna App IO riuscita, non dirottati INAD su PEC — quindi nessuna
   * notifica digitale, nessun link da scaricare per definizione) che
   * risultano comunque avere un DownloadEvent (es. portale cittadino
   * raggiunto comunque, magari con CF). Esclusi da sentCount/combinations
   * (non sono destinatari "digitali"), riportati qui solo come anomalia da
   * segnalare.
   */
  postalNoDigitalDownloaded: number;
}

export interface FailureRowDto {
  recipientId: string;
  codiceFiscale: string;
  fullName: string | null;
  errorMessage: string | null;
  attemptNumber: number;
  lastAttemptAt: string;
}

export interface FailureGroupDto {
  errorMessage: string;
  count: number;
  recipientIds: string[];
}

export interface DownloadReportRowDto {
  codiceFiscale: string;
  fullName: string | null;
  email: string | null;
  pec: string | null;
  status: string;
  downloadCount: number;
  lastDownloadedAt: string | null;
  externalId: string | null;
}

export interface DownloadReportDto {
  /** Determina se i CSV builder devono includere la colonna "External ID". */
  hasExternalId: boolean;
  rows: DownloadReportRowDto[];
}

export interface SendStatusBreakdownDto {
  /** null = attempt non ancora sincronizzato/IUN non risolto ("In attesa"). */
  status: string | null;
  count: number;
}

export interface SendReportRowDto {
  codiceFiscale: string;
  fullName: string | null;
  iun: string | null;
  digitalDomicileType: string | null;
  digitalDomicileAddress: string | null;
  sendStatus: string | null;
  sendStatusHistory: Array<{ status: string; activeFrom: string }>;
  /** Colonne indirizzo mappate in physicalAddressConfig (stringa vuota se non mappate). */
  address: string;
  municipality: string;
  /** Vuoto per l'Italia. */
  foreignState: string;
  /** null se la campagna non ha co-consegna App IO configurata. */
  appIoOutcome: { success: boolean; error: string | null } | null;
  externalId: string | null;
  /** Canale con cui SEND ha perfezionato o tentato la consegna (sendDeliveryKind). */
  sendDeliveryKind: SendDeliveryKind | null;
  /** Ultima raccomandata del recapitista SEND (timeline), null se nessuna. */
  sendRegisteredLetterCode: string | null;
  /** Protocollo "numero/anno" dell'ultimo tentativo protocollato, null se nessuno. */
  protocol: string | null;
}

export type SendDeliveryKind = 'PEC' | 'RACC' | 'IO' | 'WEB' | 'RADD';

export interface SendReportDto {
  /** Determina se i CSV builder devono includere la colonna "Esito App IO". */
  hasAppIoCoDelivery: boolean;
  /** Determina se i CSV builder devono includere la colonna "External ID". */
  hasExternalId: boolean;
  rows: SendReportRowDto[];
}

export interface PostalStatusBreakdownDto {
  /** null = attempt non ancora sincronizzato ("In corso"). */
  status: string | null;
  count: number;
}

export interface PostalReportRowDto {
  codiceFiscale: string;
  fullName: string | null;
  postalTrackingId: string | null;
  postalStatus: string | null;
  postalDeliveryStatus?: string | null;
  postalDeliveryCode?: number | null;
  postalDeliveryDate?: string | null;
  postalAcceptanceId?: string | null;
  /** Invio dell'ultimo tentativo (ISO): data emissione atto nell'export Maggioli. */
  sentAt?: string | null;
  /** Protocollo "numero/anno" dell'ultimo tentativo protocollato (PEC per i dirottati), null se nessuno. */
  protocol: string | null;
  postalStatusHistory: Array<{ stato: string; rilevatoIl: string; codiceErrore?: string; descrizione?: string; statoConsegna?: string; codiceConsegna?: number }>;
  /** Colonne indirizzo mappate in physicalAddressConfig (stringa vuota se non mappate). */
  address: string;
  municipality: string;
  /** Vuoto per l'Italia. */
  foreignState: string;
  codiceErrore: string | null;
  descrizioneErrore: string | null;
  /** null se la campagna non ha co-consegna App IO configurata. */
  appIoOutcome: { success: boolean; error: string | null } | null;
  externalId: string | null;
  /** Verifica consegna su tracking Poste dell'ultimo attempt, null se nessuna riga. */
  posteVerification: { status: string; checkCount: number; trackingUntil: string | null; deliveredAt: string | null; outcomeAt: string | null; lastMovement: string; summary: string | null } | null;
  /** GlobalCom NonConsegnato ma Poste consegnato (stesso criterio del bucket ConsegnatoVerificaPoste). */
  posteDiscrepancy: boolean;
  /** Esito legale (spec 2026-09-28-postal-esito-legale). */
  legalOutcome: PostalLegalOutcome;
  legalOutcomeReason: string | null;
  legalOutcomeAt: string | null;
}

export interface PostalReportDto {
  /** Determina se i CSV builder devono includere la colonna "Esito App IO". */
  hasAppIoCoDelivery: boolean;
  /** Determina se i CSV builder devono includere la colonna "External ID". */
  hasExternalId: boolean;
  rows: PostalReportRowDto[];
}

export interface CampaignCostChannelDto {
  channel: 'SEND' | 'POSTAL';
  totalCostCents: number;
  /** Numero di attempt di questo canale con costo ancora non calcolato — esclusi da totalCostCents. */
  uncalculatedCount: number;
}

export interface CampaignCostDto {
  campaignId: string;
  totalCostCents: number;
  byChannel: CampaignCostChannelDto[];
}

export interface CampaignCostSavingsDto {
  campaignId: string;
  /**
   * Semantica diversa per canale (getCampaignCostSavings, campaigns.service.ts) —
   * NON è sempre un risparmio "da dirottamento", la UI deve etichettarlo di
   * conseguenza (bug reale corretto: label unica "da dirottamento" mostrata
   * anche per SEND):
   * - SEND: notifiche recapitate in digitale × spedizione cartacea evitata
   *   (media dei cartacei della campagna, oppure degli ultimi 100 invii
   *   cartacei SEND se la campagna non ne ha — vedi `sendEstimatedCount`).
   *   Non ha nulla a che fare con INAD/dirottamento (SEND risolve il
   *   domicilio da sé). Falliti/non calcolati non contano.
   * - POSTAL: costo medio delle spedizioni POSTAL realmente inviate in
   *   questa campagna, moltiplicato per il numero di destinatari dirottati
   *   (INAD su PEC, o App IO esclusiva riuscita) — questo sì è un risparmio
   *   da dirottamento vero e proprio.
   */
  totalSavingCents: number;
  /** Numero di destinatari POSTAL dirottati per cui il risparmio non è stimabile (mostrato N/D in UI). */
  postalNotEstimableCount: number;
  /** Solo SEND: digitali valorizzati con la media degli ultimi invii cartacei (campagna senza cartaceo proprio) — la UI lo segnala come stima. */
  sendEstimatedCount?: number;
}

export interface CampaignPaymentTotalDto {
  campaignId: string;
  /** false = campagna senza channelConfig.paymentConfig.enabled — nessuna sezione da mostrare in UI. */
  enabled: boolean;
  /** Somma di resolvePaymentData(recipient, paymentConfig).amountCents su tutti i destinatari con un importo risolto. */
  totalAmountCents: number;
  /** Destinatari con un importo PagoPA risolto — denominatore per un'eventuale media, e per capire quanti mancano. */
  recipientsWithPaymentCount: number;
}

