import { describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../database/schema.list.js';
import { Campaign } from '../entities/campaign.entity.js';
import { Recipient } from '../entities/recipient.entity.js';
import { NotificationAttempt } from '../entities/notification-attempt.entity.js';
import { DownloadEvent } from '../entities/download-event.entity.js';
import { CampaignsService } from './campaigns.service.js';
import { percentile } from './cost-estimate.util.js';

/**
 * Stima costo pre-lancio (getCostEstimate) su Postgres vero: esclusi campagne
 * di prova, campagne più vecchie di 180 giorni e costi 0/null; visibilità del
 * richiedente. Fixture fittizie in BEGIN … ROLLBACK, niente resta nel DB.
 * In dev: vitest run cost-estimate.integration.
 */
describe.skipIf(!process.env.DATABASE_URL)('stima costo pre-lancio su Postgres', () => {
  it('fascia solo dalle righe valide, pochi campioni altrove, visibilità rispettata', async () => {
    const ds = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, entities: ENTITIES }).initialize();
    const runner = ds.createQueryRunner();
    try {
      await runner.startTransaction();
      const m = runner.manager;
      // Il DB dev può già avere attempt costati: dentro la transazione diventano
      // "di prova" e la stima vede solo le fixture (ROLLBACK a fine test).
      await m.query('UPDATE campaigns SET is_test = true WHERE is_test = false');

      const campaign = async (opts: {
        channel: string;
        config?: Record<string, unknown>;
        isTest?: boolean;
        ageDays?: number;
        status?: string;
        createdBy?: string;
      }): Promise<string> => {
        const [{ id }] = await m.query(
          `INSERT INTO campaigns (name, status, channel_type, channel_config, created_by, is_test, created_at)
           VALUES ('STIMA-TEST', $1, $2, $3, $4, $5, (now() AT TIME ZONE 'UTC') - make_interval(days => $6::int))
           RETURNING id`,
          [
            opts.status ?? 'completed',
            opts.channel,
            JSON.stringify(opts.config ?? {}),
            opts.createdBy ?? 'stima-altro',
            opts.isTest ?? false,
            opts.ageDays ?? 10,
          ],
        );
        return id;
      };
      const attempts = async (
        campaignId: string,
        channel: string,
        costs: Array<number | null>,
        breakdown: (cost: number | null) => Record<string, unknown> | null = () => null,
      ): Promise<void> => {
        for (const cost of costs) {
          const [{ id: recipientId }] = await m.query(
            `INSERT INTO recipients (campaign_id, codice_fiscale, full_name, status)
             VALUES ($1, 'RSSMRA80A01H501U', 'ROSSI MARIO', 'sent') RETURNING id`,
            [campaignId],
          );
          await m.query(
            `INSERT INTO notification_attempts (recipient_id, channel_type, cost_cents, cost_breakdown) VALUES ($1, $2, $3, $4)`,
            [recipientId, channel, cost, breakdown(cost) === null ? null : JSON.stringify(breakdown(cost))],
          );
        }
      };

      // Valide: 20 Raccomandata (prodotto di default, channel_config vuoto), 500…595.
      // Bozza di stima-owner: la vedono solo lui e gli admin.
      const valid = await campaign({ channel: 'POSTAL', status: 'draft', createdBy: 'stima-owner' });
      await attempts(valid, 'POSTAL', Array.from({ length: 20 }, (_, i) => 500 + i * 5));
      // Non ancora costati: 0 (placeholder GlobalCom) e null.
      await attempts(valid, 'POSTAL', [0, 0, null, null]);
      // Escluse: campagna di prova e campagna di oltre 180 giorni, costi fuori fascia.
      const test = await campaign({ channel: 'POSTAL', isTest: true, config: { postalServiceType: 'Raccomandata' } });
      await attempts(test, 'POSTAL', Array.from({ length: 20 }, () => 99_999));
      const old = await campaign({ channel: 'POSTAL', ageDays: 200 });
      await attempts(old, 'POSTAL', Array.from({ length: 20 }, () => 1));
      // Stessa Raccomandata con ricevuta di ritorno: gruppo a sé, pochi invii.
      const withAr = await campaign({ channel: 'POSTAL', config: { postalServiceType: 'Raccomandata', postalReturnReceipt: true } });
      await attempts(withAr, 'POSTAL', [2000, 2000, 2000, 2000, 2000]);
      // Altro prodotto: pochi campioni.
      const posta1 = await campaign({ channel: 'POSTAL', config: { postalServiceType: 'Posta1' } });
      await attempts(posta1, 'POSTAL', [120, 130, 140]);

      const none = {} as never;
      const svc = new CampaignsService(
        m.getRepository(Campaign), m.getRepository(Recipient), m.getRepository(NotificationAttempt), m.getRepository(DownloadEvent),
        none, none, none, none, none, none, none, none, none, none,
      );
      const admin = { username: 'stima-admin', role: 'admin' as const };
      const raccomandata = { channel: 'POSTAL' as const, product: 'Raccomandata', domestic: 10, foreign: 0 };

      // P10 = 509.5, P90 = 585.5 su 500…595 → × 10 destinatari.
      const expected = { estimate: { minCents: 5095, maxCents: 5855, samples: 20 } };
      expect(await svc.getCostEstimate(admin, raccomandata)).toEqual(expected);
      expect(await svc.getCostEstimate({ username: 'stima-owner', role: 'user' }, raccomandata)).toEqual(expected);
      // La bozza di un altro operatore non entra nella sua stima.
      expect(await svc.getCostEstimate({ username: 'stima-terzo', role: 'user' }, raccomandata))
        .toEqual({ estimate: null, reason: 'few-samples' });

      expect(await svc.getCostEstimate(admin, { ...raccomandata, product: 'Posta1' }))
        .toEqual({ estimate: null, reason: 'few-samples' });
      // Destinatari esteri senza storico estero: niente fascia parziale.
      expect(await svc.getCostEstimate(admin, { ...raccomandata, foreign: 2 }))
        .toEqual({ estimate: null, reason: 'few-samples' });
      // SEND senza storico SEND: le righe POSTAL non contano.
      const send = { channel: 'SEND' as const, product: 'AR_REGISTERED_LETTER', domestic: 5, foreign: 0 };
      expect(await svc.getCostEstimate(admin, send)).toEqual({ estimate: null, reason: 'few-samples' });

      // Opzioni con pochi invii (AR: 5; colori: 0) → tutto il prodotto, detto con basis.
      const productWide = [...Array.from({ length: 20 }, (_, i) => 500 + i * 5), 2000, 2000, 2000, 2000, 2000].sort((x, y) => x - y);
      const fallback = {
        estimate: {
          minCents: Math.round(10 * percentile(productWide, 0.1)),
          maxCents: Math.round(10 * percentile(productWide, 0.9)),
          samples: 25,
          basis: 'product',
        },
      };
      const opts = { returnReceipt: false, color: false, duplex: true };
      expect(await svc.getCostEstimate(admin, { ...raccomandata, postal: opts })).toEqual(expected);
      expect(await svc.getCostEstimate(admin, { ...raccomandata, postal: { ...opts, returnReceipt: true } })).toEqual(fallback);
      expect(await svc.getCostEstimate(admin, { ...raccomandata, postal: { ...opts, color: true } })).toEqual(fallback);

      // SEND con storico solo digitale (20 quote PA, 3 cartacei): solo il minimo.
      const sendCampaign = await campaign({ channel: 'SEND' });
      await attempts(sendCampaign, 'SEND', Array.from({ length: 20 }, (_, i) => 100 + i), (cost) => ({ baseFeeCents: cost, analogEvents: [] }));
      // Senza baseFeeCents: quota PA = costo meno la parte cartacea (900 - 800 = 100).
      await attempts(sendCampaign, 'SEND', [900, 900, 900], () => ({ analogEvents: [{ analogCostCents: 800 }] }));
      const fees = [...Array.from({ length: 20 }, (_, i) => 100 + i), 100, 100, 100].sort((x, y) => x - y);
      expect(await svc.getCostEstimate(admin, send))
        .toEqual({ estimate: { minCents: Math.round(5 * percentile(fees, 0.5)), maxCents: null, samples: 23 } });
      // Cartacei di un altro prodotto: non contano per il massimo, la quota PA sì.
      expect(await svc.getCostEstimate(admin, { ...send, product: 'REGISTERED_LETTER_890' }))
        .toEqual({ estimate: { minCents: Math.round(5 * percentile(fees, 0.5)), maxCents: null, samples: 23 } });
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
      await ds.destroy();
    }
  });

  it('percentile_cont di Postgres = interpolazione lineare JS (percentile)', async () => {
    const ds = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL }).initialize();
    try {
      // Generatore deterministico: insiemi di misure diverse, con duplicati e non ordinati.
      let seed = 42;
      const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648);
      for (const n of [1, 2, 3, 7, 20, 21, 37, 100]) {
        const xs = Array.from({ length: n }, () => next() % 5000);
        const [{ p }]: Array<{ p: number[] }> = await ds.query(
          'SELECT percentile_cont(ARRAY[0.1, 0.5, 0.9]) WITHIN GROUP (ORDER BY x) AS p FROM unnest($1::int[]) AS x',
          [xs],
        );
        const sorted = [...xs].sort((a, b) => a - b);
        [0.1, 0.5, 0.9].forEach((q, i) => expect(p[i]).toBeCloseTo(percentile(sorted, q), 9));
      }
    } finally {
      await ds.destroy();
    }
  });
});
