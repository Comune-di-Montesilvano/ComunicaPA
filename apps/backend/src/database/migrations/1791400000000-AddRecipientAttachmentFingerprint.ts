import { MigrationInterface, QueryRunner } from "typeorm";

export class AddRecipientAttachmentFingerprint1791400000000 implements MigrationInterface {
    name = 'AddRecipientAttachmentFingerprint1791400000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "recipients" ADD "attachment_fingerprint" character varying(64)`);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_recipients_codice_fiscale" ON "recipients" ("codice_fiscale")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX IF EXISTS "public"."idx_recipients_codice_fiscale"`);
        await queryRunner.query(`ALTER TABLE "recipients" DROP COLUMN "attachment_fingerprint"`);
    }
}
