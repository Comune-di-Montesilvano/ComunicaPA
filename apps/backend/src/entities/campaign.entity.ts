import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { NotificationChannel } from '@comunicapa/shared-types';
import type { Recipient } from './recipient.entity.js';

export enum CampaignStatus {
  DRAFT = 'draft',
  CHECKING_INAD = 'checking_inad',
  QUEUED = 'queued',
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

@Entity('campaigns')
// Indici creati dalle migration (nome identico): dichiarati qui perché
// synchronize li crei anche in dev e non li consideri estranei.
@Index('IDX_campaigns_group_id', ['groupId']) // AddCampaignGroupId
export class Campaign {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ length: 255 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({
    type: 'enum',
    enum: CampaignStatus,
    default: CampaignStatus.DRAFT,
  })
  status!: CampaignStatus;

  @Column({ type: 'varchar', name: 'channel_type', length: 20 })
  channelType!: NotificationChannel;

  @Column({ type: 'jsonb', name: 'channel_config', default: {} })
  channelConfig!: Record<string, unknown>;

  @Column({ type: 'int', name: 'retention_days', nullable: true })
  retentionDays!: number | null;

  @Column({ name: 'created_by', length: 255 })
  createdBy!: string;

  @Column({ name: 'total_recipients', default: 0 })
  totalRecipients!: number;

  @Column({ name: 'sent_count', default: 0 })
  sentCount!: number;

  @Column({ name: 'failed_count', default: 0 })
  failedCount!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  @Column({ type: 'boolean', name: 'is_test', default: false })
  isTest!: boolean;

  @Column({ type: 'boolean', name: 'is_legal_value', default: false })
  isLegalValue!: boolean;

  @Column({ type: 'uuid', name: 'parent_campaign_id', nullable: true })
  parentCampaignId!: string | null;

  // Solo per dichiarare la FK della migration AddTestCampaignColumns (stesso nome,
  // ON DELETE CASCADE): mai caricata, il codice usa parentCampaignId.
  @ManyToOne(() => Campaign, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'parent_campaign_id', foreignKeyConstraintName: 'FK_campaigns_parent_campaign_id' })
  parentCampaign?: Campaign | null;

  @Column({ type: 'uuid', name: 'external_client_id', nullable: true })
  externalClientId!: string | null;

  @Column({ type: 'uuid', name: 'group_id', nullable: true })
  groupId!: string | null;

  @Column({ name: 'signer_username', type: 'varchar', length: 255, nullable: true })
  signerUsername!: string | null;

  @OneToMany('Recipient', 'campaign')
  recipients!: Recipient[];
}
