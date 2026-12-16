import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { Campaign } from './campaign.entity.js';
import type { RecipientListFilters } from '../campaigns/campaigns.service.js';

export type ResendScanStatus = 'processing' | 'done' | 'failed' | 'cancelled';
export type ResendConversionStatus = 'idle' | 'processing' | 'done' | 'failed';

/**
 * Verifica reinvio: destinatari filtrati di una campagna, riverificati su
 * ANPR C002 (persone) / Registro Imprese (imprese) prima di creare una bozza
 * di campagna nuova con i dati aggiornati.
 */
@Entity('resend_scan_jobs')
@Index('idx_resend_scan_jobs_source', ['sourceCampaignId'])
export class ResendScanJob {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'source_campaign_id' })
  sourceCampaignId!: string;

  @ManyToOne('Campaign', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'source_campaign_id' })
  sourceCampaign?: Campaign;

  @Column({ type: 'varchar', length: 255, name: 'created_by' })
  createdBy!: string;

  @Column({ type: 'varchar', length: 20, default: 'processing' })
  status!: ResendScanStatus;

  @Column({ type: 'jsonb', default: {} })
  filters!: RecipientListFilters;

  @Column({ type: 'int', default: 0 })
  total!: number;

  @Column({ type: 'int', default: 0 })
  done!: number;

  @Column({ type: 'varchar', length: 255, name: 'new_campaign_name' })
  newCampaignName!: string;

  @Column({ type: 'varchar', length: 20, name: 'conversion_status', default: 'idle' })
  conversionStatus!: ResendConversionStatus;

  @Column({ type: 'text', name: 'conversion_message', nullable: true })
  conversionMessage!: string | null;

  @Column({ type: 'timestamptz', name: 'conversion_started_at', nullable: true })
  conversionStartedAt!: Date | null;

  @Column({ type: 'jsonb', name: 'created_campaign_ids', default: [] })
  createdCampaignIds!: string[];

  @Column({ type: 'text', name: 'error_message', nullable: true })
  errorMessage!: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
