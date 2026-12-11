import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../database/schema.list.js';
import { Recipient } from '../entities/recipient.entity.js';
import { NotificationAttempt } from '../entities/notification-attempt.entity.js';
import { DownloadEvent } from '../entities/download-event.entity.js';
import { PostalPosteTracking } from '../entities/postal-poste-tracking.entity.js';
import { NotificationsSearchService } from './notifications-search.service.js';
import type { CampaignsService } from '../campaigns/campaigns.service.js';
import type { SendLegalFactsService } from '../channels/send/send-legal-facts.service.js';
import type { AttachmentService } from '../attachments/attachment.service.js';

/**
 * Filtri e conteggi della Ricerca Notifiche su Postgres vero (le espressioni
 * SQL degli stati derivati passano dal rimpiazzo dei nomi di TypeORM, che i
 * mock non vedono). Fixture dentro BEGIN … ROLLBACK, servizio sui repository
 * della transazione. In CI: job integration-tests.
 */
describe.skipIf(!process.env.DATABASE_URL)('Ricerca Notifiche — filtri e conteggi su Postgres', () => {
  it('stati SEND derivati, Stato SEND, tassonomia e canali si escludono a vicenda', async () => {
    const ds = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, entities: ENTITIES }).initialize();
    const qr = ds.createQueryRunner();
    try {
      await qr.startTransaction();
      const campaign = async (channel: string, config: Record<string, unknown>): Promise<string> =>
        ((await qr.query(
          `INSERT INTO campaigns (name, status, channel_type, channel_config, created_by) VALUES ($1, 'completed', $2, $3, 'it-search') RETURNING id`,
          [`it-search-${channel}`, channel, JSON.stringify(config)],
        )) as Array<{ id: string }>)[0]!.id;
      const recipient = async (campaignId: string, cf: string, status: string, createdAt: string, downloads = 0): Promise<string> =>
        ((await qr.query(
          `INSERT INTO recipients (campaign_id, codice_fiscale, status, download_count, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [campaignId, cf, status, downloads, createdAt],
        )) as Array<{ id: string }>)[0]!.id;
      const attempt = async (recipientId: string, n: number, fields: { iun?: string; sendStatus?: string; protocol?: number }): Promise<void> => {
        await qr.query(
          `INSERT INTO notification_attempts (recipient_id, channel_type, status, attempt_number, iun, send_status, protocol_number, protocol_year)
           VALUES ($1, 'SEND', 'success', $2, $3, $4, $5, $6)`,
          [recipientId, n, fields.iun ?? null, fields.sendStatus ?? null, fields.protocol ?? null, fields.protocol ? 2026 : null],
        );
      };

      const send = await campaign('SEND', { taxonomyCode: '010201P' });
      const pec = await campaign('PEC', {});
      const today = '2031-03-10T10:00:00Z';
      const yesterday = '2031-03-09T10:00:00Z';
      // SEND: depositata (IUN sull'ultimo tentativo), richiesta (senza IUN), protocollata.
      const deposited = await recipient(send, 'ITSRCH00A01H501A', 'sent', today);
      await attempt(deposited, 1, { protocol: 1 });
      await attempt(deposited, 2, { iun: 'IUN-IT-1', sendStatus: 'DELIVERING', protocol: 2 });
      const requested = await recipient(send, 'ITSRCH00A01H501B', 'sent', today);
      await attempt(requested, 1, { protocol: 3 });
      const protocolled = await recipient(send, 'ITSRCH00A01H501C', 'queued', today);
      await attempt(protocolled, 1, { protocol: 4 });
      // PEC di ieri, letta (download).
      await recipient(pec, 'ITSRCH00A01H501D', 'sent', yesterday, 1);

      const svc = new NotificationsSearchService(
        qr.manager.getRepository(Recipient),
        qr.manager.getRepository(NotificationAttempt),
        qr.manager.getRepository(DownloadEvent),
        {} as CampaignsService,
        {} as SendLegalFactsService,
        {} as AttachmentService,
        qr.manager.getRepository(PostalPosteTracking),
      );
      const ADMIN = { username: 'it', role: 'admin' as const };
      const scope = { createdBy: 'it-search' };

      // Senza filtri: due canali; stati derivati; Stato SEND e tassonomia solo da SEND.
      const all = await svc.filterOptions(scope, ADMIN);
      expect(all.channels).toEqual([{ value: 'SEND', count: 3 }, { value: 'PEC', count: 1 }]);
      expect(Object.fromEntries(all.statuses.map((o) => [o.value, o.count]))).toEqual({
        send_deposited: 1, send_requested: 1, send_protocolled: 1, read: 1,
      });
      expect(all.sendStatuses).toEqual([{ value: 'DELIVERING', count: 1 }]);
      expect(all.taxonomies).toEqual([{ value: '010201P', count: 3 }]);

      // Filtro data "oggi": solo SEND tra i canali.
      const todayOnly = await svc.filterOptions({ ...scope, dateFrom: '2031-03-10', dateTo: '2031-03-10' }, ADMIN);
      expect(todayOnly.channels).toEqual([{ value: 'SEND', count: 3 }]);

      // Canale PEC: niente stati SEND, niente tassonomie; la tendina Canale resta completa.
      const pecOnly = await svc.filterOptions({ ...scope, channelType: 'PEC' }, ADMIN);
      expect(pecOnly.statuses).toEqual([{ value: 'read', count: 1 }]);
      expect(pecOnly.sendStatuses).toEqual([]);
      expect(pecOnly.taxonomies).toEqual([]);
      expect(pecOnly.channels).toHaveLength(2);

      // Filtri applicati ai risultati, con stato derivato e Stato SEND nelle righe.
      const byStatus = await svc.search({ ...scope, status: 'send_deposited', page: 1, pageSize: 20 }, ADMIN);
      expect(byStatus.rows.map((r) => [r.codiceFiscale, r.status, r.sendStatus])).toEqual([['ITSRCH00A01H501A', 'send_deposited', 'DELIVERING']]);
      const bySendStatus = await svc.search({ ...scope, sendStatus: 'DELIVERING', page: 1, pageSize: 20 }, ADMIN);
      expect(bySendStatus.total).toBe(1);
      const byRead = await svc.search({ ...scope, status: 'read', page: 1, pageSize: 20 }, ADMIN);
      expect(byRead.rows.map((r) => r.codiceFiscale)).toEqual(['ITSRCH00A01H501D']);
      const rows = (await svc.search({ ...scope, channelType: 'SEND', page: 1, pageSize: 20 }, ADMIN)).rows;
      expect(Object.fromEntries(rows.map((r) => [r.codiceFiscale, r.status]))).toEqual({
        ITSRCH00A01H501A: 'send_deposited', ITSRCH00A01H501B: 'send_requested', ITSRCH00A01H501C: 'send_protocolled',
      });
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
      await ds.destroy();
    }
  }, 60000);
});
