import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { ResendScanJob } from './resend-scan-job.entity.js';
import type { ResendAddress } from '../resend-scan/resend-address.util.js';
import type { ResendDecision, ResendOutcome } from '../resend-scan/resend-outcome.util.js';

/** Una riga della verifica reinvio: esito della riverifica e scelta dell'operatore. */
@Entity('resend_scan_items')
@Index('idx_resend_scan_items_job_outcome', ['jobId', 'outcome'])
@Index('uq_resend_scan_items_job_recipient', ['jobId', 'recipientId'], { unique: true })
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
}
