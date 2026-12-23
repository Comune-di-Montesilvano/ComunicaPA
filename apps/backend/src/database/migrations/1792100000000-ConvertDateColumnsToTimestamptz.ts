import { MigrationInterface, QueryRunner } from "typeorm";

export const CONVERTED_COLUMNS: ReadonlyArray<readonly [table: string, column: string]> = [
    ['agid_trust_list_cache', 'fetched_at'],
    ['app_settings', 'updated_at'],
    ['audit_logs', 'created_at'],
    ['campaign_bulk_retry_jobs', 'created_at'],
    ['campaigns', 'created_at'],
    ['campaigns', 'updated_at'],
    ['domicile_verification_jobs', 'created_at'],
    ['download_events', 'downloaded_at'],
    ['enrichment_address_overrides', 'corrected_at'],
    ['enrichment_jobs', 'created_at'],
    ['external_api_clients', 'created_at'],
    ['io_service_configs', 'created_at'],
    ['io_service_configs', 'updated_at'],
    ['mail_server_configs', 'created_at'],
    ['mail_server_configs', 'updated_at'],
    ['notification_attempts', 'created_at'],
    ['operator_directory', 'updated_at'],
    ['postal_authorized_users', 'created_at'],
    ['postal_provider_configs', 'created_at'],
    ['postal_provider_configs', 'updated_at'],
    ['recipients', 'created_at'],
    ['signature_verification_jobs', 'created_at'],
    ['templates', 'created_at'],
    ['templates', 'updated_at'],
];

const UTC_NAMES = ['UTC', 'ETC/UTC', 'GMT', 'ETC/GMT', 'UCT', 'ZULU'];

/**
 * Le date scritte dal DB con now() erano senza fuso: node-postgres le leggeva
 * come ora del container (Europe/Rome), 1-2 h nel passato.
 *
 * I valori esistenti sono UTC solo se lo è il fuso del database: altrimenti ci
 * si ferma. Con la sessione in UTC e senza USING Postgres (>= 12) cambia solo
 * il tipo, senza riscrivere le tabelle.
 */
export class ConvertDateColumnsToTimestamptz1792100000000 implements MigrationInterface {
    name = 'ConvertDateColumnsToTimestamptz1792100000000'

    public up(queryRunner: QueryRunner): Promise<void> {
        return this.convert(queryRunner, 'TIMESTAMP WITH TIME ZONE');
    }

    public down(queryRunner: QueryRunner): Promise<void> {
        return this.convert(queryRunner, 'TIMESTAMP WITHOUT TIME ZONE');
    }

    private async convert(queryRunner: QueryRunner, type: string): Promise<void> {
        const [{ tz }] = (await queryRunner.query(`SELECT current_setting('TimeZone') AS tz`)) as [{ tz: string }];
        if (!UTC_NAMES.includes(tz.toUpperCase())) {
            throw new Error(`Fuso del database ${tz}: le date esistenti non sono UTC, conversione annullata`);
        }
        await queryRunner.query(`SET LOCAL TimeZone = 'UTC'`);
        for (const table of new Set(CONVERTED_COLUMNS.map(([t]) => t))) {
            const changes = CONVERTED_COLUMNS.filter(([t]) => t === table).map(([, c]) => `ALTER COLUMN "${c}" TYPE ${type}`);
            await queryRunner.query(`ALTER TABLE "${table}" ${changes.join(', ')}`);
        }
    }
}
