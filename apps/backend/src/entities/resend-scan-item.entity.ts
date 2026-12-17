import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { ResendScanJob } from './resend-scan-job.entity.js';
import type { ResendAddress } from '../resend-scan/resend-address.util.js';
import type { ResendDecision, ResendOutcome } from '../resend-scan/resend-outcome.util.js';

/** Una riga della verifica reinvio: esito della riverifica e scelta dell'operatore. */
@Entity('resend_scan_items')
@Index('idx_resend_scan_items_job_outcome', ['jobId', 'outcome'])
@Index('uq_resend_scan_items_job_recipient', ['jobId', 'recipientId'], { unique: true })
@Index('idx_resend_scan_items_recipient', ['recipientId']) // AddResendScanItemDraftCampaign
export class ResendScanItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'job_id' })
  jobId!: string;

  @ManyToOne('ResendScanJob', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'job_id' })
  job?: ResendScanJob;

  @Column({ type: 'uuid', name: 'recipient_id' })
  recipientId!: string;

  @Column({ type: 'varchar', length: 2, name: 'subject_kind' })
  subjectKind!: 'PF' | 'PG';

  @Column({ type: 'jsonb', name: 'old_address', nullable: true })
  oldAddress!: ResendAddress | null;

  @Column({ type: 'jsonb', name: 'new_address', nullable: true })
  newAddress!: ResendAddress | null;

  @Column({ type: 'varchar', length: 255, name: 'new_pec', nullable: true })
  newPec!: string | null;

  /** null = non ancora verificata. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  outcome!: ResendOutcome | null;

  @Column({ type: 'text', name: 'outcome_detail', nullable: true })
  outcomeDetail!: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  decision!: ResendDecision | null;

  @Column({ type: 'timestamptz', name: 'checked_at', nullable: true })
  checkedAt!: Date | null;

  /**
   * Bozza di reinvio in cui la riga è entrata (processDraft). Serve finché
   * il wizard non ha ancora creato i Recipient della bozza (prima, nessuna
   * riga con rif_reinvio): vedi RESEND_TRACKED_SQL. Nessuna FK: una bozza
   * eliminata libera la riga da sola (la JOIN non trova la campagna).
   */
  @Column({ type: 'uuid', name: 'draft_campaign_id', nullable: true })
  draftCampaignId!: string | null;
}
