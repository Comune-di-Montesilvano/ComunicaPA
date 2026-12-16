import { describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../database/schema.list.js';
import { Campaign } from '../entities/campaign.entity.js';
import { Recipient } from '../entities/recipient.entity.js';
import { NotificationAttempt } from '../entities/notification-attempt.entity.js';
import { DownloadEvent } from '../entities/download-event.entity.js';
import { CampaignsService, type RecipientListFilters } from './campaigns.service.js';

/**
 * Parità selezione reinvio / vista destinatari: findRecipientIdsByFilter
 * deve restituire esattamente gli id che getRecipientStats mostra per gli
 * stessi filtri. Fixture dentro BEGIN … ROLLBACK. In dev:
 * vitest run recipient-filter.parity.
 */
const FILTERS: RecipientListFilters[] = [
  {},
  { status: 'failed' },
  { status: 'sent' },
  { postalDeliveryStatus: 'DestinatarioSconosciuto' },
  { search: 'ROSSI' },
  { hasDownload: 'no' },
];

describe.skipIf(!process.env.DATABASE_URL)('recipient filter — parità selezione/vista su Postgres', () => {
  it('findRecipientIdsByFilter seleziona gli stessi destinatari di getRecipientStats', async () => {
    const ds = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, entities: ENTITIES }).initialize();
    const runner = ds.createQueryRunner();
    try {
      await runner.startTransaction();
      const m = runner.manager;
      const [{ id: campaignId }] = await m.query(
        `INSERT INTO campaigns (name, status, channel_type, channel_config, created_by)
         VALUES ('parity-reinvio', 'completed', 'POSTAL', '{}', 'rossi') RETURNING id`,
      );
      const people = [
        { cf: 'RSSMRA80A01H501U', name: 'ROSSI MARIO', status: 'sent', delivery: 'DestinatarioSconosciuto' },
        { cf: 'BNCLGU80A01H501X', name: 'BIANCHI LUIGI', status: 'sent', delivery: 'ConsegnatoDomicilio' },
        { cf: 'VRDNNA80A41H501Y', name: 'VERDI ANNA', status: 'failed', delivery: null },
        { cf: '01234567890', name: 'ACME SRL', status: 'sent', delivery: 'DestinatarioSconosciuto' },
      ];
      for (const p of people) {
        const [{ id }] = await m.query(
          `INSERT INTO recipients (campaign_id, codice_fiscale, full_name, status) VALUES ($1, $2, $3, $4) RETURNING id`,
          [campaignId, p.cf, p.name, p.status],
        );
        await m.query(
          `INSERT INTO notification_attempts (recipient_id, channel_type, status, attempt_number, postal_status, postal_delivery_status)
           VALUES ($1, 'POSTAL', $2, 1, $3, $4)`,
          [id, p.status === 'failed' ? 'failed' : 'success', p.status === 'failed' ? null : 'Accettato', p.delivery],
        );
      }

      const none = {} as never;
      const svc = new CampaignsService(
        m.getRepository(Campaign), m.getRepository(Recipient), m.getRepository(NotificationAttempt), m.getRepository(DownloadEvent),
        none, none, none, none, none, none, none, none, none, none,
      );
      for (const f of FILTERS) {
        const page = await svc.getRecipientStats(
          campaignId, 1, 1000, f.search, f.status, f.deliveryStatus, f.tags, f.hasDownload, f.postalDeliveryStatus, undefined, undefined, f.downloadChannels,
        );
        const fromView = page.items.map((i) => i.id).sort();
        const fromSelection = (await svc.findRecipientIdsByFilter(campaignId, f)).sort();
        expect(fromSelection, JSON.stringify(f)).toEqual(fromView);
      }
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
      await ds.destroy();
    }
  });
});
