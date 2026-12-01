import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Doppio invio SEND: confronto per singolo allegato invece che sull'impronta
 * dell'insieme (attachment_fingerprint). Gli hash si ricalcolano al volo dai
 * file al primo controllo che li cerca: nessun dato da migrare.
 */
export class RecipientAttachmentHashes1791500000000 implements MigrationInterface {
    name = 'RecipientAttachmentHashes1791500000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "recipients" DROP COLUMN "attachment_fingerprint"`);
        await queryRunner.query(`ALTER TABLE "recipients" ADD "attachment_hashes" jsonb`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "recipients" DROP COLUMN "attachment_hashes"`);
        await queryRunner.query(`ALTER TABLE "recipients" ADD "attachment_fingerprint" character varying(64)`);
    }
}
