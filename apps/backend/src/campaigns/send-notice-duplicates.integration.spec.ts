import { describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../database/schema.list.js';
import { Campaign } from '../entities/campaign.entity.js';
import { Recipient } from '../entities/recipient.entity.js';
import { NotificationAttempt } from '../entities/notification-attempt.entity.js';
import { DownloadEvent } from '../entities/download-event.entity.js';
import { CampaignsService } from './campaigns.service.js';

/**
 * Avviso pagoPA già usato da un'altra campagna SEND (409
 * PN_GENERIC_INVALIDPARAMETER_DUPLICATED evitato prima dell'invio).
 * Fixture in BEGIN … ROLLBACK. In dev: vitest run send-notice-duplicates.integration.
 */
describe.skipIf(!process.env.DATABASE_URL)('codice avviso pagoPA già usato — SQL su Postgres', () => {
  it('blocca solo l\'avviso di una notifica SEND valida, in qualunque campagna non di prova', async () => {
    const ds = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, entities: ENTITIES }).initialize();
    const runner = ds.createQueryRunner();
    try {
      await runner.startTransaction();
      const m = runner.manager;
      const payment = (column: string) => ({
        paymentConfig: { enabled: true, amountColumn: 'importo', amountType: 'euro', noticeNumberColumn: column, payeeFiscalCodeType: 'static', payeeFiscalCodeStatic: '00000000001' },
      });
      const campaign = async (name: string, status: string, cfg: Record<string, unknown>, isTest = false): Promise<string> => {
        const [{ id }] = await m.query(
          `INSERT INTO campaigns (name, status, channel_type, channel_config, created_by, is_test) VALUES ($1, $2, 'SEND', $3, 'rossi', $4) RETURNING id`,
          [name, status, JSON.stringify(cfg), isTest],
        );
        return id;
      };
      const recipient = async (campaignId: string, cf: string, status: string, extra: Record<string, string>): Promise<string> => {
        const [{ id }] = await m.query(
          `INSERT INTO recipients (campaign_id, codice_fiscale, full_name, status, extra_data) VALUES ($1, $2, 'X', $3, $4) RETURNING id`,
          [campaignId, cf, status, JSON.stringify(extra)],
        );
        return id;
      };

      // Precedenti: colonna con nome diverso (Codice_Avviso), valore con spazi.
      const sent = await campaign('TARI 2025', 'completed', payment('Codice_Avviso'));
      await recipient(sent, 'RSSMRA80A01H501U', 'sent', { codice_avviso: '3010 0000 0000 0000 01', importo: '10,00' });
      const failed = await campaign('TARI fallita', 'completed', payment('iuv'));
      await recipient(failed, 'BNCLGU80A01H501X', 'failed', { iuv: '301000000000000002', importo: '10' });
      const test = await campaign('prova', 'completed', payment('iuv'), true);
      await recipient(test, 'VRDNNA80A41H501Y', 'sent', { iuv: '301000000000000003', importo: '10' });
      const cancelled = await campaign('annullata su SEND', 'completed', payment('iuv'));
      const cancelledRec = await recipient(cancelled, '01234567890', 'sent', { iuv: '301000000000000004', importo: '10' });
      await m.query(
        `INSERT INTO notification_attempts (recipient_id, channel_type, attempt_number, status, send_status) VALUES ($1, 'SEND', 1, 'success', 'CANCELLED')`,
        [cancelledRec],
      );

      const current = await campaign('IMU 2026', 'queued', payment('iuv'));
      const rows = [
        { cf: 'AAAAAA80A01H501A', iuv: '301000000000000001' }, // già in TARI 2025
        { cf: 'BBBBBB80A01H501B', iuv: '301000000000000002' }, // precedente fallito → libero
        { cf: 'CCCCCC80A01H501C', iuv: '301000000000000003' }, // precedente di prova → libero
        { cf: 'DDDDDD80A01H501D', iuv: '301000000000000004' }, // precedente annullato → libero
        { cf: 'EEEEEE80A01H501E', iuv: '301000000000000005' },
      ];
      const recs: Recipient[] = [];
      for (const r of rows) {
        const id = await recipient(current, r.cf, 'pending', { iuv: r.iuv, importo: '10' });
        recs.push({ id, codiceFiscale: r.cf, extraData: { iuv: r.iuv, importo: '10' } } as unknown as Recipient);
      }

      const none = {} as never;
      const svc = new CampaignsService(
        m.getRepository(Campaign), m.getRepository(Recipient), m.getRepository(NotificationAttempt), m.getRepository(DownloadEvent),
        none, none, none, none, none, none, none, none, none, none,
      );
      (svc as unknown as { settings: { get: () => Promise<string> } }).settings = { get: async () => '' };
      const camp = (await m.getRepository(Campaign).findOneByOrFail({ id: current }));
      const check = (list: Recipient[]) => (svc as unknown as { findSendNoticeDuplicates: (c: Campaign, r: Recipient[]) => Promise<string | null> }).findSendNoticeDuplicates(camp, list);

      const msg = await check(recs);
      expect(msg).toContain('1 destinatario ha');
      expect(msg).toContain('AAAAAA80A01H501A: codice avviso 301000000000000001 già usato in «TARI 2025»');
      expect(msg).not.toContain('BBBBBB');

      expect(await check(recs.slice(1))).toBeNull();
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
      await ds.destroy();
    }
  });
});
