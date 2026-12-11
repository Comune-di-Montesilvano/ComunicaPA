import type { PreviewMessageResult } from '../../campaigns/dto/preview-message.dto.js';
import type { ResolvedPaymentData } from '../../channels/payment-config.util.js';
import type { PostalLegalOutcome } from '../../campaigns/postal-legal-outcome.util.js';
import type { PosteVerificationDto } from '../../channels/postal/poste-tracking/poste-tracking-effective.util.js';
import type { SendPerfection } from '../../campaigns/send-perfection.util.js';

export interface AttemptDetailDto {
  attemptNumber: number;
  status: string;
  channelType: string;
  errorMessage: string | null;
  sentAt: string | null;
  createdAt: string;
  appIo: { attempted: false } | { attempted: true; success: boolean; error: string | null; messageId?: string | null };
  appIoMessageId?: string | null;
  iun: string | null;
  sendStatus: string | null;
  sendStatusUpdatedAt: string | null;
  /** Da quando la notifica è nello stato attuale secondo PN (vedi sendStatusSince). */
  sendStatusSince: string | null;
  /** Ultimo controllo dello stato su PN. */
  sendLastCheckedAt: string | null;
  /** Copia di notificationStatusHistory PN, cronologico. */
  sendStatusHistory: Array<{ status: string; activeFrom: string }> | null;
  /** Timeline PN completa senza chiavi PII. */
  sendTimeline: Array<{ category: string; at: string; code?: string; responseStatus?: string; productType?: string; channel?: string; deliveryFailureCause?: string; attempt?: number; raddType?: string; registeredLetterCode?: string; details?: Record<string, unknown> }> | null;
  /** Tappe fino alla notifica per il destinatario; solo canale SEND. */
  sendPerfection?: SendPerfection | null;
  protocolNumber: number | null;
  protocolYear: number | null;
  protocolledAt: string | null;
  postalTrackingId: string | null;
  postalStatus: string | null;
  postalStatusUpdatedAt: string | null;
  postalDeliveryStatus?: string | null;
  postalDeliveryCode?: number | null;
  postalDeliveryDate?: string | null;
  postalAcceptanceId?: string | null;
  postalStatusHistory: Array<{ stato: string; rilevatoIl: string; codiceErrore?: string; descrizione?: string; statoConsegna?: string; codiceConsegna?: number }> | null;
  /** Attempt POSTAL/SEND: verifica consegna su tracking Poste dell'ultima raccomandata, null se nessuna riga. */
  posteVerification?: PosteVerificationDto | null;
  /** Tutte le raccomandate verificate su Poste dell'attempt (SEND: una per tentativo di recapito), dalla più vecchia. */
  posteVerifications?: PosteVerificationDto[];
  costCents?: number | null;
  costCalculatedAt?: string | null;
  costBreakdown?: Record<string, unknown> | null;
}

export interface NotificationDetailDto {
  recipient: {
    id: string;
    codiceFiscale: string;
    fullName: string | null;
    email: string | null;
    pec: string | null;
    status: string;
    physicalAddress: { address: string; municipality: string; zip?: string; province?: string; foreignState?: string | null } | null;
    /** External ID (es. OCR Maggioli) dalla colonna mappata, null se assente. */
    externalId: string | null;
  };
  campaign: {
    id: string;
    name: string;
    channelType: string;
    postalServiceType: string | null;
    postalReturnReceipt: boolean;
  };
  attempts: AttemptDetailDto[];
  downloads: Array<{ channel: string; attachmentIndex: number; downloadedAt: string }>;
  preview: PreviewMessageResult;
  appIoPreview: PreviewMessageResult | null;
  /** Solo POSTAL: esito legale derivato (spec 2026-09-28-postal-esito-legale). */
  legalOutcome: { outcome: PostalLegalOutcome; reason: string | null; at: string | null } | null;
  totalCostCents?: number | null;
  attachments: Array<{ index: number; label: string }>;
  /** null = campagna senza channelConfig.paymentConfig.enabled, o dato non risolvibile per questo destinatario. */
  payment: ResolvedPaymentData | null;
  /** Regola allegati (creatore, admin, firmatario): false = link oscurati nelle anteprime e download disabilitato. */
  canReadAttachments: boolean;
  /**
   * Solo SEND con IUN: annullamento della notifica su PN. allowed = admin o
   * creatore della campagna e notifica non già annullata; requestedAt =
   * richiesta già inviata a PN (in attesa che lo stato diventi CANCELLED);
   * blockedReason = raccomandata partita o notifica già aperta (non annullabile).
   */
  sendCancel?: { allowed: boolean; requestedAt: string | null; blockedReason: string | null } | null;
}
