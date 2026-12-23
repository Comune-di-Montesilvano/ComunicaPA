import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Recipient } from './recipient.entity.js';
import type { SendTimelineEvent } from '../channels/send/send-status-history.util.js';

export enum AttemptStatus {
  QUEUED = 'queued',
  PROCESSING = 'processing',
  SUCCESS = 'success',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

@Entity('notification_attempts')
// Indici di AddRecipientAndAttemptIndexes (nome identico alla migration).
@Index('idx_notification_attempts_recipient_id', ['recipientId'])
@Index('idx_notification_attempts_send_status', ['sendStatus'])
@Index('idx_notification_attempts_postal_status', ['postalStatus'])
@Index('idx_notification_attempts_postal_delivery_status', ['postalDeliveryStatus'])
// (recipient_id, attempt_number DESC): @Index non sa dichiarare una colonna
// DESC, in dev lo creerebbe ASC (diverso da prod). synchronize: false =
// dichiarato, mai creato né droppato da synchronize (in dev resta assente).
@Index('idx_notification_attempts_recipient_attempt', { synchronize: false })
export class NotificationAttempt {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'recipient_id' })
  recipientId!: string;

  @Column({ name: 'channel_type', length: 20 })
  channelType!: string;

  @Column({
    type: 'enum',
    enum: AttemptStatus,
    default: AttemptStatus.QUEUED,
  })
  status!: AttemptStatus;

  @Column({ name: 'attempt_number', default: 1 })
  attemptNumber!: number;

  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @Column({ type: 'jsonb', name: 'response_payload', nullable: true })
  responsePayload!: Record<string, unknown> | null;

  @Column({ type: 'varchar', length: 26, nullable: true })
  iun!: string | null;

  @Column({ name: 'send_status', type: 'varchar', length: 30, nullable: true })
  sendStatus!: string | null;

  @Column({ name: 'send_status_updated_at', type: 'timestamptz', nullable: true })
  sendStatusUpdatedAt!: Date | null;

  // Ultimo poll PN (IUN o stato), anche senza cambi e su errore: ordinamento
  // round-robin di SendStatusSyncService (send_status_updated_at avanza solo
  // al cambio stato, stesso bug di postal_last_checked_at).
  @Column({ name: 'send_last_checked_at', type: 'timestamptz', nullable: true })
  sendLastCheckedAt!: Date | null;

  @Column({ type: 'jsonb', name: 'send_status_history', nullable: true })
  sendStatusHistory!: Array<{ status: string; activeFrom: string }> | null;

  /** Fatti della timeline PN per il percorso (vedi extractSendTimeline): nessun indirizzo. */
  @Column({ type: 'jsonb', name: 'send_timeline', nullable: true })
  sendTimeline!: SendTimelineEvent[] | null;

  @Column({ type: 'jsonb', name: 'send_digital_domicile', nullable: true })
  sendDigitalDomicile!: { type: string; address: string | null; source: string } | null;

  @Column({ type: 'int', name: 'protocol_number', nullable: true })
  protocolNumber!: number | null;

  @Column({ type: 'int', name: 'protocol_year', nullable: true })
  protocolYear!: number | null;

  @Column({ name: 'protocolled_at', type: 'timestamptz', nullable: true })
  protocolledAt!: Date | null;

  // Allegati SEND già caricati su PN (key/versionToken/sha256 per docIdx),
  // scritti man mano durante il loop di upload — un retry (nuovo attempt,
  // vedi campaigns.service.ts#retryRecipient) può ereditare questo campo
  // dall'ultimo tentativo dello stesso destinatario ed evitare di ricaricare
  // documenti già presenti su PN.
  @Column({ type: 'jsonb', name: 'uploaded_documents', nullable: true })
  uploadedDocuments!: Array<{ docIdx: number; key: string; versionToken: string; sha256Base64: string }> | null;

  // Tracking consegna GlobalCom (canale POSTAL) — analogo a iun/sendStatus
  // per SEND, ma qui esiste un'operazione di poll dedicata (dettagli_documento)
  // verificata sul manuale tecnico ufficiale, vedi PostalStatusSyncService.
  @Column({ name: 'postal_tracking_id', type: 'varchar', length: 50, nullable: true })
  postalTrackingId!: string | null;

  @Column({ name: 'postal_status', type: 'varchar', length: 30, nullable: true })
  postalStatus!: string | null;

  @Column({ name: 'postal_status_updated_at', type: 'timestamptz', nullable: true })
  postalStatusUpdatedAt!: Date | null;

  @Column({ type: 'jsonb', name: 'postal_status_history', nullable: true })
  postalStatusHistory!: Array<{ stato: string; rilevatoIl: string; codiceErrore?: string; descrizione?: string; statoConsegna?: string; codiceConsegna?: number }> | null;

  @Column({ name: 'postal_delivery_status', type: 'varchar', length: 80, nullable: true })
  postalDeliveryStatus!: string | null;

  @Column({ name: 'postal_delivery_code', type: 'int', nullable: true })
  postalDeliveryCode!: number | null;

  @Column({ name: 'postal_delivery_date', type: 'timestamptz', nullable: true })
  postalDeliveryDate!: Date | null;

  @Column({ name: 'postal_acceptance_id', type: 'varchar', length: 50, nullable: true })
  postalAcceptanceId!: string | null;

  // Ultimo tentativo di poll GlobalCom, indipendente da postalStatusUpdatedAt
  // (che avanza solo se lo stato letto è CAMBIATO) — usato per l'ordinamento
  // round-robin del cron: senza questo campo un record il cui stato non
  // cambia mai monopolizza per sempre la testa della coda (ORDER BY
  // created_at ASC fisso), affamando i record più nuovi una volta superato
  // BATCH_SIZE nel totale dei candidati (bug reale, vedi PostalStatusSyncService).
  @Column({ name: 'postal_last_checked_at', type: 'timestamptz', nullable: true })
  postalLastCheckedAt!: Date | null;

  // Traccia se il controllo riaccodamento (lista_riaccodamenti_documento) è
  // già stato eseguito per questo attempt quando è arrivato a Eliminato —
  // distingue il controllo automatico (una tantum, cron) da quello manuale
  // (sempre, bottone "Ricontrolla stato"). Vedi PostalStatusSyncService e
  // docs/superpowers/specs/2026-07-29-postal-riaccodamento-design.md.
  @Column({ name: 'postal_requeue_checked_at', type: 'timestamptz', nullable: true })
  postalRequeueCheckedAt!: Date | null;

  @Column({ type: 'int', name: 'cost_cents', nullable: true })
  costCents!: number | null;

  @Column({ name: 'cost_calculated_at', type: 'timestamptz', nullable: true })
  costCalculatedAt!: Date | null;

  @Column({ type: 'jsonb', name: 'cost_breakdown', nullable: true })
  costBreakdown!: Record<string, unknown> | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @ManyToOne('Recipient', 'attempts', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'recipient_id', foreignKeyConstraintName: 'FK_recipient_attempt' })
  recipient!: Recipient;
}
