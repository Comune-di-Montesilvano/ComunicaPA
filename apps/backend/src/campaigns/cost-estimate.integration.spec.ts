import { describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../database/schema.list.js';
import { Campaign } from '../entities/campaign.entity.js';
import { Recipient } from '../entities/recipient.entity.js';
import { NotificationAttempt } from '../entities/notification-attempt.entity.js';
import { DownloadEvent } from '../entities/download-event.entity.js';
import { CampaignsService } from './campaigns.service.js';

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
        config?: Record<string, string>;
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
      const attempts = async (campaignId: string, channel: string, costs: Array<number | null>): Promise<void> => {
        for (const cost of costs) {
          const [{ id: recipientId }] = await m.query(
            `INSERT INTO recipients (campaign_id, codice_fiscale, full_name, status)
             VALUES ($1, 'RSSMRA80A01H501U', 'ROSSI MARIO', 'sent') RETURNING id`,
            [campaignId],
          );
          await m.query(
            `INSERT INTO notification_attempts (recipient_id, channel_type, cost_cents) VALUES ($1, $2, $3)`,
            [recipientId, channel, cost],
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
      expect(await svc.getCostEstimate(admin, { channel: 'SEND', product: 'AR_REGISTERED_LETTER', domestic: 5, foreign: 0 }))
        .toEqual({ estimate: null, reason: 'few-samples' });
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
      await ds.destroy();
    }
  });
});
