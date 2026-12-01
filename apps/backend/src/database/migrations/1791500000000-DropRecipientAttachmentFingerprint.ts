import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Doppio invio SEND: hash degli allegati calcolati al momento del controllo,
 * solo per i CF con invii precedenti — l'impronta salvata non serve più.
 */
export class DropRecipientAttachmentFingerprint1791500000000 implements MigrationInterface {
    name = 'DropRecipientAttachmentFingerprint1791500000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "recipients" DROP COLUMN "attachment_fingerprint"`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "recipients" ADD "attachment_fingerprint" character varying(64)`);
    }
}
