import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { createTempDatabase } from '../../vitest.global-setup.js';
import { Template } from '../entities/template.entity.js';
import {
  CONVERTED_COLUMNS,
  ConvertDateColumnsToTimestamptz1792100000000 as Conversion,
} from './migrations/1792100000000-ConvertDateColumnsToTimestamptz.js';
import { ENTITIES, MIGRATIONS } from './schema.list.js';

const BEFORE = MIGRATIONS.slice(0, MIGRATIONS.indexOf(Conversion));
const sorted = (columns: ReadonlyArray<readonly [string, string]>): string[] => columns.map((c) => c.join('.')).sort();

/** Ogni test usa un DB temporaneo proprio: la migration cambia lo schema, non può stare in un rollback. */
describe.skipIf(!process.env.DATABASE_URL)('ConvertDateColumnsToTimestamptz', () => {
  const cleanup: Array<() => Promise<unknown>> = [];

  const connect = async (url: string, migrations: typeof MIGRATIONS): Promise<DataSource> => {
    const ds = await new DataSource({ type: 'postgres', url, entities: ENTITIES, migrations }).initialize();
    cleanup.unshift(() => ds.destroy());
    return ds;
  };

  const databaseBeforeConversion = async (): Promise<{ url: string; ds: DataSource }> => {
    const db = await createTempDatabase(process.env.DATABASE_URL!, 'tstz');
    cleanup.unshift(() => db.drop());
    const ds = await connect(db.url, BEFORE);
    await ds.runMigrations();
    return { url: db.url, ds };
  };

  const columnsWithoutTimeZone = async (ds: DataSource): Promise<string[]> => {
    const rows: Array<{ c: string }> = await ds.query(
      `SELECT table_name || '.' || column_name AS c FROM information_schema.columns
        WHERE table_schema = 'public' AND data_type = 'timestamp without time zone'`,
    );
    return rows.map((r) => r.c).sort();
  };

  const insertTemplates = (ds: DataSource): Promise<unknown> =>
    ds.query(
      `INSERT INTO templates (name, type, created_at, updated_at) VALUES
        ('estate', 'MAIL', '2026-10-10 11:22:07.505', '2026-10-10 11:22:07.505'),
        ('inverno', 'MAIL', '2026-01-15 23:30:00', '2026-01-15 23:30:00')`,
    );

  const readInstants = async (ds: DataSource): Promise<Record<string, string>> => {
    const rows: Array<{ name: string; created_at: Date }> = await ds.query(
      `SELECT name, created_at FROM templates WHERE name IN ('estate', 'inverno')`,
    );
    return Object.fromEntries(rows.map((r) => [r.name, r.created_at.toISOString()]));
  };

  const filenodes = (ds: DataSource): Promise<unknown> =>
    ds.query(`SELECT pg_relation_filenode('recipients') AS r, pg_relation_filenode('notification_attempts') AS a`);

  afterEach(async () => {
    for (const fn of cleanup.splice(0)) await fn();
  }, 60_000);

  it('converte tutte le colonne senza fuso, senza spostare gli istanti né riscrivere le tabelle grandi', async () => {
    const { url, ds: before } = await databaseBeforeConversion();
    expect(await columnsWithoutTimeZone(before)).toEqual(sorted(CONVERTED_COLUMNS));
    await insertTemplates(before);
    const nodes = await filenodes(before);

    const after = await connect(url, MIGRATIONS);
    await after.runMigrations();

    expect(await columnsWithoutTimeZone(after)).toEqual([]);
    expect(await readInstants(after)).toEqual({
      estate: '2026-10-10T11:22:07.505Z',
      inverno: '2026-01-15T23:30:00.000Z',
    });
    expect(await filenodes(after)).toEqual(nodes);
  }, 120_000);

  it('una riga scritta con now() e riletta da TypeORM ha l\'ora giusta', async () => {
    const { url } = await databaseBeforeConversion();
    const after = await connect(url, MIGRATIONS);
    await after.runMigrations();
    await after.query(`INSERT INTO templates (name, type) VALUES ('ora', 'MAIL')`);
    const row = await after.getRepository(Template).findOneByOrFail({ name: 'ora' });
    expect(Math.abs(Date.now() - row.createdAt.getTime())).toBeLessThan(5_000);
  }, 120_000);

  it('fuso del database diverso da UTC: si ferma e non cambia nulla', async () => {
    const { url, ds: before } = await databaseBeforeConversion();
    await before.query(`ALTER DATABASE ${new URL(url).pathname.slice(1)} SET timezone = 'Europe/Rome'`);
    const after = await connect(url, MIGRATIONS);
    await expect(after.runMigrations()).rejects.toThrow('Fuso del database Europe/Rome');
    expect(await columnsWithoutTimeZone(after)).toEqual(sorted(CONVERTED_COLUMNS));
  }, 120_000);

  it('down() riporta tipo e valori', async () => {
    const { url, ds: before } = await databaseBeforeConversion();
    await insertTemplates(before);
    const upTo = await connect(url, MIGRATIONS.slice(0, BEFORE.length + 1));
    await upTo.runMigrations();
    await upTo.undoLastMigration();
    expect(await columnsWithoutTimeZone(upTo)).toEqual(sorted(CONVERTED_COLUMNS));
    expect(await upTo.query(`SELECT created_at::text AS t FROM templates WHERE name = 'estate'`)).toEqual([
      { t: '2026-10-10 11:22:07.505' },
    ]);
  }, 120_000);
});
