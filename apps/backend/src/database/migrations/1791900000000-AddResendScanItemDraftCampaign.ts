import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Verifica reinvio: le righe già entrate in una bozza di reinvio vanno
 * segnate ed escluse dalle bozze successive (RESEND_TRACKED_SQL).
 * `draft_campaign_id` = bozza creata da processDraft; indice per cercare
 * le righe dello stesso destinatario originale in altre verifiche.
 *
 * Backfill: le bozze già create prendono le righe oggi incluse (nuovo o
 * vecchio indirizzo) del loro job, assegnate all'ultima bozza creata. Se
 * l'operatore aveva cambiato le scelte tra due bozze il dato è approssimato:
 * appena il wizard crea i destinatari della bozza vale rif_reinvio.
 */
export class AddResendScanItemDraftCampaign1791900000000 implements MigrationInterface {
    name = 'AddResendScanItemDraftCampaign1791900000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "resend_scan_items" ADD "draft_campaign_id" uuid`);
        await queryRunner.query(`CREATE INDEX "idx_resend_scan_items_recipient" ON "resend_scan_items" ("recipient_id") `);
        await queryRunner.query(`
            UPDATE "resend_scan_items" i
               SET "draft_campaign_id" = (j."created_campaign_ids"->>(jsonb_array_length(j."created_campaign_ids") - 1))::uuid
              FROM "resend_scan_jobs" j
             WHERE j."id" = i."job_id"
               AND jsonb_array_length(j."created_campaign_ids") > 0
               AND i."decision" IN ('new', 'old')
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."idx_resend_scan_items_recipient"`);
        await queryRunner.query(`ALTER TABLE "resend_scan_items" DROP COLUMN "draft_campaign_id"`);
    }
}
