import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Stato «Rimandato»: ricerca dei reinvii per id del destinatario originale
 * (extra_data->>'rif_reinvio', vedi campaigns/recipient-resent.util.ts).
 * Parziale: solo le righe nate da un reinvio.
 */
export class AddRecipientResendRefIndex1791800000000 implements MigrationInterface {
    name = 'AddRecipientResendRefIndex1791800000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_recipients_rif_reinvio" ON "recipients" (("extra_data"->>'rif_reinvio')) WHERE "extra_data" ? 'rif_reinvio'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX IF EXISTS "idx_recipients_rif_reinvio"`);
    }
}
