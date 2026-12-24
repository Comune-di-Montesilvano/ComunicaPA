import { describe, it, expect } from 'vitest';
import { DataSource, type QueryRunner } from 'typeorm';
import { sendRemindersSql, type SendReminderRow } from './send-reminders.util.js';
import { PostePostalTrackingService } from '../channels/postal/poste-tracking/poste-postal-tracking.service.js';

/**
 * Solleciti SEND e ingresso delle SEND nella verifica Poste su Postgres vero:
 * fixture dentro BEGIN … ROLLBACK, niente resta nel DB.
 */
const DAY = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString();
const progress = (code: string, d: number, letter: string) => ({ category: 'SEND_ANALOG_PROGRESS', code, at: ago(d), registeredLetterCode: letter });

interface Fixture {
  key: string;
  sendStatus?: string;
  /** Giorni dall'ingresso in DELIVERING; null = storico assente. */
  delivering: number | null;
  /** Giorni dal passaggio allo stato attuale (send_status_updated_at). */
  updated?: number;
  sent?: number;
  timeline?: unknown[] | null;
  poste?: { code: string; status: string; outcome: number | null; checked?: number };
  recipientStatus?: string;
  isTest?: boolean;
  createdBy?: string;
}

async function inTransaction(run: (q: QueryRunner) => Promise<void>): Promise<void> {
  const ds = await new DataSource({ type: 'postgres', url: process.env['DATABASE_URL'] }).initialize();
  const q = ds.createQueryRunner();
  await q.connect();
  try {
    await q.startTransaction();
    await run(q);
  } finally {
    await q.rollbackTransaction();
    await q.release();
    await ds.destroy();
  }
}

async function insert(q: QueryRunner, f: Fixture): Promise<string> {
  const [{ id: campaignId }] = await q.query(
    `INSERT INTO campaigns (id, name, status, channel_type, channel_config, created_by, is_test)
     VALUES (gen_random_uuid(), 'SOLLECITI', 'completed', 'SEND', '{}'::jsonb, $1, $2) RETURNING id`,
    [f.createdBy ?? 'parity-solleciti', f.isTest ?? false],
  );
  const [{ id: recipientId }] = await q.query(
    `INSERT INTO recipients (id, campaign_id, codice_fiscale, full_name, status)
     VALUES (gen_random_uuid(), $1, 'RSSMRA80A01H501U', 'ROSSI MARIO', $2) RETURNING id`,
    [campaignId, f.recipientStatus ?? 'sent'],
  );
  const history = f.delivering === null ? null : JSON.stringify([
    { status: 'ACCEPTED', activeFrom: ago(f.delivering + 7) },
    // Data vuota di PN: mai un errore di conversione.
    { status: 'DELIVERING', activeFrom: '' },
    { status: 'DELIVERING', activeFrom: ago(f.delivering) },
  ]);
  const [{ id }] = await q.query(
    `INSERT INTO notification_attempts (id, recipient_id, channel_type, status, attempt_number, iun, send_status, send_status_history, send_timeline, send_status_updated_at, sent_at)
     VALUES (gen_random_uuid(), $1, 'SEND', 'success', 1, $2, $3, $4::jsonb, $5::jsonb, $6, $7) RETURNING id`,
    [recipientId, `IUN-${f.key}`, f.sendStatus ?? 'DELIVERING', history, f.timeline ? JSON.stringify(f.timeline) : null,
      ago(f.updated ?? f.delivering ?? 0), ago(f.sent ?? (f.delivering ?? 0) + 8)],
  );
  if (f.poste) {
    await q.query(
      `INSERT INTO postal_poste_tracking (attempt_id, tracking_code, status, outcome_at, last_checked_at, next_check_at, tracking_until)
       VALUES ($1, $2, $3, $4, $5, now() - interval '1 hour', now() + interval '60 days')`,
      [id, f.poste.code, f.poste.status, f.poste.outcome === null ? null : ago(f.poste.outcome), f.poste.checked === undefined ? null : ago(f.poste.checked)],
    );
  }
  return id;
}

describe.skipIf(!process.env['DATABASE_URL'])('solleciti SEND su Postgres', () => {
  it('elenca solo le SEND in consegna con esito noto da N giorni e mai chiuso', async () => {
    await inTransaction(async (q) => {
      const L = '698100000001';
      const fixtures: Array<Fixture & { expected: boolean }> = [
        { key: 'pre-esito', delivering: 45, timeline: [progress('RECRN011', 40, L), progress('RECRN005A', 20, L)], expected: true },
        { key: 'pre-esito-irreperibile', delivering: 45, timeline: [progress('RECRN002D', 20, L)], expected: true },
        { key: 'pre-altro-vettore', delivering: 45, timeline: [progress('RECRN001A', 20, 'PSTAQ00000000000001')], expected: true },
        { key: 'scansione-arrivata', delivering: 45, timeline: [progress('RECRN005A', 20, L), progress('RECRN005B', 19, L)], expected: true },
        { key: 'pre-esito-recente', delivering: 45, timeline: [progress('RECRN005A', 5, L)], expected: false },
        { key: 'poste-consegnata', delivering: 60, timeline: [progress('RECRN010', 58, L)], poste: { code: L, status: 'delivered', outcome: 58 }, expected: true },
        { key: 'poste-restituita', delivering: 45, timeline: [progress('RECRN005A', 5, L)], poste: { code: L, status: 'returned', outcome: 30 }, expected: true },
        { key: 'poste-recente', delivering: 45, timeline: [progress('RECRN010', 40, L)], poste: { code: L, status: 'delivered', outcome: 5 }, expected: false },
        { key: 'poste-primo-tentativo', delivering: 45, timeline: [progress('RECRN010', 40, L), progress('CON080', 5, '698100000002')], poste: { code: L, status: 'returned', outcome: 30 }, expected: false },
        { key: 'esito-arrivato', delivering: 45, timeline: [progress('RECRN002D', 30, L), { category: 'SEND_ANALOG_FEEDBACK', code: 'RECRN002F', at: ago(25), registeredLetterCode: L }], expected: false },
        { key: 'giacenza-890', delivering: 45, timeline: [progress('RECAG011A', 30, L)], expected: false },
        { key: 'solo-giacenza', delivering: 45, timeline: [progress('RECRN011', 30, L)], expected: false },
        { key: 'senza-timeline', delivering: 45, timeline: null, expected: false },
        { key: 'perfezionata', sendStatus: 'EFFECTIVE_DATE', delivering: 45, timeline: [progress('RECRN005A', 30, L)], expected: false },
        { key: 'annullata', recipientStatus: 'cancelled', delivering: 45, timeline: [progress('RECRN005A', 30, L)], expected: false },
        { key: 'prova', isTest: true, delivering: 45, timeline: [progress('RECRN005A', 30, L)], expected: false },
        { key: 'altro-operatore', createdBy: 'parity-altro', delivering: 45, timeline: [progress('RECRN005A', 30, L)], expected: false },
      ];
      for (const f of fixtures) await insert(q, f);
      const rows: SendReminderRow[] = await q.query(sendRemindersSql(15, 'c.created_by = $1'), ['parity-solleciti']);
      expect(rows.map((r) => r.iun).sort()).toEqual(fixtures.filter((f) => f.expected).map((f) => `IUN-${f.key}`).sort());

      const pre = rows.find((r) => r.iun === 'IUN-pre-esito')!;
      expect(pre).toMatchObject({ campaign_name: 'SOLLECITI', pre_code: 'RECRN005A', letter_code: L, last_event: 'RECRN005A', poste_status: null });
      expect(Math.round((Date.now() - pre.delivering_since!.getTime()) / DAY)).toBe(45);
      expect(rows.find((r) => r.iun === 'IUN-poste-consegnata')).toMatchObject({ pre_code: null, poste_status: 'delivered' });
    });
  });
});

describe.skipIf(!process.env['DATABASE_URL'])('verifica Poste delle SEND su Postgres: solo quelle in consegna da N giorni', () => {
  it('ingresso, coda del giorno e chiusura', async () => {
    await inTransaction(async (q) => {
      const L = (n: number) => `69820000000${n}`;
      const t = (n: number, d: number) => [progress('CON080', d, L(n))];
      const ids = {
        vecchia: await insert(q, { key: 'q1', delivering: 20, timeline: t(1, 19) }),
        recente: await insert(q, { key: 'q2', delivering: 5, sent: 30, timeline: t(2, 4) }),
        senzaStorico: await insert(q, { key: 'q3', delivering: null, sent: 20, timeline: t(3, 19) }),
        inCodaRecente: await insert(q, { key: 'q4', delivering: 5, timeline: t(4, 4), poste: { code: L(4), status: 'pending', outcome: null } }),
        inCodaVecchia: await insert(q, { key: 'q5', delivering: 20, timeline: t(5, 19), poste: { code: L(5), status: 'pending', outcome: null } }),
        chiusaPresto: await insert(q, { key: 'q6', sendStatus: 'EFFECTIVE_DATE', delivering: 40, updated: 32, timeline: t(6, 39), poste: { code: L(6), status: 'pending', outcome: null } }),
        chiusaTardi: await insert(q, { key: 'q7', sendStatus: 'EFFECTIVE_DATE', delivering: 40, updated: 1, timeline: t(7, 39), poste: { code: L(7), status: 'pending', outcome: null, checked: 3 } }),
      };
      const settings = { get: async (k: string) => (k === 'postalPosteTracking.sendStaleDays' ? 15 : undefined) };
      const svc = new PostePostalTrackingService({ query: (sql: string, p?: unknown[]) => q.query(sql, p) } as any, {} as any, {} as any, {} as any, settings as any, {} as any);
      await svc.backfillSend();
      const rows: Array<{ attempt_id: string; status: string }> = await q.query('SELECT attempt_id, status FROM postal_poste_tracking WHERE attempt_id = ANY($1::uuid[])', [Object.values(ids)]);
      const status = (id: string) => rows.find((r) => r.attempt_id === id)?.status ?? null;
      expect(status(ids.vecchia)).toBe('pending');
      expect(status(ids.recente)).toBeNull();
      expect(status(ids.senzaStorico)).toBe('pending');
      expect(status(ids.inCodaRecente)).toBe('pending');
      expect(status(ids.chiusaPresto)).toBe('gave_up');
      expect(status(ids.chiusaTardi)).toBe('pending');

      const due: Array<{ attempt_id: string }> = await q.query(
        `SELECT t.attempt_id FROM postal_poste_tracking t
           JOIN notification_attempts a ON a.id = t.attempt_id
           JOIN recipients r ON r.id = a.recipient_id
           JOIN campaigns c ON c.id = r.campaign_id
          WHERE ${await (svc as any).cronDueSql()} AND t.attempt_id = ANY($1::uuid[])`,
        [Object.values(ids)],
      );
      expect(due.map((r) => r.attempt_id).sort()).toEqual([ids.vecchia, ids.senzaStorico, ids.inCodaVecchia, ids.chiusaTardi].sort());
    });
  });
});
