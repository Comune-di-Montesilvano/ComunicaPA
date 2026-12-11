import { describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { sendStatusSince, sendStatusSinceSql } from './send-status-history.util.js';

/**
 * Parità sendStatusSince (TS, data mostrata in "Stato SEND dal") /
 * sendStatusSinceSql (ordinamento della colonna) su Postgres vero.
 * Fixture dentro BEGIN … ROLLBACK. In CI: job integration-tests.
 */
const UPDATED = '2031-05-02T08:00:00.000Z';
const CASES: Array<{ key: string; status: string | null; history: unknown }> = [
  { key: 'storico-con-stato', status: 'VIEWED', history: [
    { status: 'ACCEPTED', activeFrom: '2031-05-01T10:00:00Z' },
    { status: 'VIEWED', activeFrom: '2031-05-01T23:32:10.123Z' },
  ] },
  { key: 'ultima-voce-vince', status: 'DELIVERING', history: [
    { status: 'DELIVERING', activeFrom: '2031-04-01T10:00:00Z' },
    { status: 'ACCEPTED', activeFrom: '2031-04-02T10:00:00Z' },
    { status: 'DELIVERING', activeFrom: '2031-04-03T10:00:00+02:00' },
  ] },
  { key: 'stato-assente-da-storico', status: 'DELIVERED', history: [{ status: 'ACCEPTED', activeFrom: '2031-05-01T10:00:00Z' }] },
  { key: 'activeFrom-non-valido', status: 'ACCEPTED', history: [{ status: 'ACCEPTED', activeFrom: 'boh' }] },
  { key: 'storico-null', status: 'ACCEPTED', history: null },
  { key: 'storico-non-array', status: 'ACCEPTED', history: { status: 'ACCEPTED' } },
];

describe.skipIf(!process.env.DATABASE_URL)('sendStatusSince — parità TS/SQL su Postgres', () => {
  it('sendStatusSinceSql restituisce la stessa data di sendStatusSince', async () => {
    const ds = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL }).initialize();
    const qr = ds.createQueryRunner();
    try {
      await qr.startTransaction();
      await qr.query(`CREATE TEMP TABLE since_fx (key text, send_status text, send_status_history jsonb, send_status_updated_at timestamptz) ON COMMIT DROP`);
      for (const c of CASES) {
        await qr.query(`INSERT INTO since_fx VALUES ($1, $2, $3, $4)`, [c.key, c.status, c.history === null ? null : JSON.stringify(c.history), UPDATED]);
      }
      const rows: Array<{ key: string; since: Date | null }> = await qr.query(`SELECT key, ${sendStatusSinceSql('na')} AS since FROM since_fx na`);
      for (const c of CASES) {
        const sql = rows.find((r) => r.key === c.key)!.since;
        const ts = sendStatusSince(c.status, c.history as Array<{ status: string; activeFrom: string }> | null, new Date(UPDATED));
        expect(sql ? new Date(sql).toISOString() : null, c.key).toBe(ts);
      }
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
      await ds.destroy();
    }
  }, 60000);
});
