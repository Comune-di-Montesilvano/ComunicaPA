import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Estensione `unaccent` per la ricerca che ignora gli accenti
 * (common/text-search.ts). Se l'estensione c'era già (creata a mano da un
 * DBA) l'up non la tocca; quando la crea la marca con un commento, e il
 * down la toglie solo in quel caso.
 */
export class EnableUnaccent1792000000000 implements MigrationInterface {
    name = 'EnableUnaccent1792000000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        const existing: unknown[] = await queryRunner.query(`SELECT 1 FROM pg_extension WHERE extname = 'unaccent'`);
        if (existing.length > 0) return;
        await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS unaccent`);
        await queryRunner.query(`COMMENT ON EXTENSION unaccent IS 'comunicapa:created'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        const created: unknown[] = await queryRunner.query(
            `SELECT 1 FROM pg_extension e WHERE e.extname = 'unaccent' AND obj_description(e.oid, 'pg_extension') = 'comunicapa:created'`,
        );
        if (created.length > 0) await queryRunner.query(`DROP EXTENSION unaccent`);
    }
}
