import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateResendScan1791700000000 implements MigrationInterface {
    name = 'CreateResendScan1791700000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "resend_scan_jobs" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "source_campaign_id" uuid NOT NULL,
                "created_by" character varying(255) NOT NULL,
                "status" character varying(20) NOT NULL DEFAULT 'processing',
                "filters" jsonb NOT NULL DEFAULT '{}',
                "total" integer NOT NULL DEFAULT 0,
                "done" integer NOT NULL DEFAULT 0,
                "new_campaign_name" character varying(255) NOT NULL,
                "conversion_status" character varying(20) NOT NULL DEFAULT 'idle',
                "conversion_message" text,
                "conversion_started_at" TIMESTAMP WITH TIME ZONE,
                "created_campaign_ids" jsonb NOT NULL DEFAULT '[]',
                "error_message" text,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_fe36b9c86a0e4b3eba581c68082" PRIMARY KEY ("id"),
                CONSTRAINT "FK_97fbfb2b69bc35ae1dc093a25e2" FOREIGN KEY ("source_campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE
            )
        `);
        await queryRunner.query(`CREATE INDEX "idx_resend_scan_jobs_source" ON "resend_scan_jobs" ("source_campaign_id")`);
        await queryRunner.query(`
            CREATE TABLE "resend_scan_items" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "job_id" uuid NOT NULL,
                "recipient_id" uuid NOT NULL,
                "subject_kind" character varying(2) NOT NULL,
                "old_address" jsonb,
                "new_address" jsonb,
                "new_pec" character varying(255),
                "outcome" character varying(20),
                "outcome_detail" text,
                "decision" character varying(10),
                "checked_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_ff8e3763b911c8b2c6ce20c60dc" PRIMARY KEY ("id"),
                CONSTRAINT "FK_c42106621741fc20ed78dadbd3f" FOREIGN KEY ("job_id") REFERENCES "resend_scan_jobs"("id") ON DELETE CASCADE
            )
        `);
        await queryRunner.query(`CREATE INDEX "idx_resend_scan_items_job_outcome" ON "resend_scan_items" ("job_id", "outcome")`);
        await queryRunner.query(`CREATE UNIQUE INDEX "uq_resend_scan_items_job_recipient" ON "resend_scan_items" ("job_id", "recipient_id")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "resend_scan_items"`);
        await queryRunner.query(`DROP TABLE "resend_scan_jobs"`);
    }
}
