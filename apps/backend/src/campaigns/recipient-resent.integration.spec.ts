import { describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../database/schema.list.js';
import { Campaign } from '../entities/campaign.entity.js';
import { Recipient } from '../entities/recipient.entity.js';
import { NotificationAttempt } from '../entities/notification-attempt.entity.js';
import { DownloadEvent } from '../entities/download-event.entity.js';
import { CampaignsService } from './campaigns.service.js';
import { RESEND_REF_KEY } from './recipient-resent.util.js';

/**
 * Stato «Rimandato» nella campagna originale: solo per i destinatari il cui
 * reinvio (riga con extra_data.rif_reinvio = id originale) è stato davvero
 * inviato (status sent) in una campagna non di prova. Fixture in
 * BEGIN … ROLLBACK. In dev: vitest run recipient-resent.integration.
 */
describe.skipIf(!process.env.DATABASE_URL)('destinatari rimandati — vista e filtro su Postgres', () => {
  it('rimandato se il reinvio è stato inviato, anche fallito; filtro e selezione reinvio coerenti', async () => {
    const ds = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, entities: ENTITIES }).initialize();
    const runner = ds.createQueryRunner();
    try {
      await runner.startTransaction();
      const m = runner.manager;
      const campaign = async (name: string, channel: string, isTest = false): Promise<string> => {
        const [{ id }] = await m.query(
          `INSERT INTO campaigns (name, status, channel_type, channel_config, created_by, is_test)
           VALUES ($1, 'completed', $2, '{}', 'rossi', $3) RETURNING id`,
          [name, channel, isTest],
        );
        return id;
      };
      const recipient = async (campaignId: string, cf: string, status: string, extra: Record<string, string> = {}): Promise<string> => {
        const [{ id }] = await m.query(
          `INSERT INTO recipients (campaign_id, codice_fiscale, full_name, status, extra_data) VALUES ($1, $2, 'X', $3, $4) RETURNING id`,
          [campaignId, cf, status, JSON.stringify(extra)],
        );
        return id;
      };

      const source = await campaign('origine', 'POSTAL');
      const a = await recipient(source, 'RSSMRA80A01H501U', 'sent');
      const b = await recipient(source, 'BNCLGU80A01H501X', 'sent');
      const c = await recipient(source, 'VRDNNA80A41H501Y', 'sent');
      const d = await recipient(source, '01234567890', 'sent');

      const resend = await campaign('origine (Reinvio)', 'SEND');
      await recipient(resend, 'RSSMRA80A01H501U', 'sent', { [RESEND_REF_KEY]: a });
      await recipient(resend, 'BNCLGU80A01H501X', 'failed', { [RESEND_REF_KEY]: b });
      await recipient(resend, 'VRDNNA80A41H501Y', 'queued', { [RESEND_REF_KEY]: c });
      const test = await campaign('prova', 'SEND', true);
      await recipient(test, '01234567890', 'sent', { [RESEND_REF_KEY]: d });

      const none = {} as never;
      const svc = new CampaignsService(
        m.getRepository(Campaign), m.getRepository(Recipient), m.getRepository(NotificationAttempt), m.getRepository(DownloadEvent),
        none, none, none, none, none, none, none, none, none, none,
      );
      const page = (resent?: string) =>
        svc.getRecipientStats(source, 1, 100, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, resent);

      const all = await page();
      const byId = new Map(all.items.map((i) => [i.id, i.resentCampaign ?? null]));
      expect(byId.get(a)).toEqual({ id: resend, name: 'origine (Reinvio)' });
      // Reinvio fallito (es. SEND: notifica duplicata): conta comunque come rimandato.
      expect(byId.get(b)).toEqual({ id: resend, name: 'origine (Reinvio)' });
      expect(byId.get(c)).toBeNull();
      expect(byId.get(d)).toBeNull();

      expect((await page('yes')).items.map((i) => i.id).sort()).toEqual([a, b].sort());
      expect((await page('no')).items.map((i) => i.id).sort()).toEqual([c, d].sort());
      expect((await svc.findRecipientIdsByFilter(source, { resent: 'yes' })).sort()).toEqual([a, b].sort());
      expect((await svc.findRecipientIdsByFilter(source, { resent: 'no' })).sort()).toEqual([c, d].sort());

      const options = await svc.getRecipientFilterOptions(source);
      expect(options.resentCount).toBe(2);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
      await ds.destroy();
    }
  });
});
