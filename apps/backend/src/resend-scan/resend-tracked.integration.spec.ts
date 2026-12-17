import { describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../database/schema.list.js';
import { RESEND_REF_KEY, resendTrackedSql, resendTrackingCampaignJsonSql } from '../campaigns/recipient-resent.util.js';

/**
 * Verifica reinvio: destinatari originali «già in un reinvio» (esclusi da
 * una nuova bozza). Fixture in BEGIN … ROLLBACK. In dev: vitest run resend-tracked.integration.
 */
describe.skipIf(!process.env.DATABASE_URL)('destinatari già in un reinvio — SQL su Postgres', () => {
  it('bozza (anche senza destinatari), reinvio in coda, partito o fallito occupano; annullato, prova o bozza eliminata no', async () => {
    const ds = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, entities: ENTITIES }).initialize();
    const runner = ds.createQueryRunner();
    try {
      await runner.startTransaction();
      const m = runner.manager;
      const campaign = async (name: string, status: string, isTest = false): Promise<string> => {
        const [{ id }] = await m.query(
          `INSERT INTO campaigns (name, status, channel_type, channel_config, created_by, is_test, created_at)
           VALUES ($1, $2, 'SEND', '{}', 'rossi', $3, now()) RETURNING id`,
          [name, status, isTest],
        );
        return id;
      };
      const recipient = async (campaignId: string, status: string, extra: Record<string, string> = {}): Promise<string> => {
        const [{ id }] = await m.query(
          `INSERT INTO recipients (campaign_id, codice_fiscale, full_name, status, extra_data) VALUES ($1, 'RSSMRA80A01H501U', 'X', $2, $3) RETURNING id`,
          [campaignId, status, JSON.stringify(extra)],
        );
        return id;
      };

      const source = await campaign('origine', 'completed');
      const ids = {
        draftOnly: await recipient(source, 'sent'),
        deletedDraft: await recipient(source, 'sent'),
        sent: await recipient(source, 'sent'),
        queued: await recipient(source, 'sent'),
        failed: await recipient(source, 'sent'),
        cancelledCampaign: await recipient(source, 'sent'),
        test: await recipient(source, 'sent'),
        none: await recipient(source, 'sent'),
      };

      const [{ id: jobId }] = await m.query(
        `INSERT INTO resend_scan_jobs (source_campaign_id, created_by, status, total, new_campaign_name)
         VALUES ($1, 'rossi', 'done', 8, 'origine (Reinvio)') RETURNING id`,
        [source],
      );
      const draft = await campaign('bozza reinvio', 'draft');
      const item = (recipientId: string, draftCampaignId: string | null) => m.query(
        `INSERT INTO resend_scan_items (job_id, recipient_id, subject_kind, decision, draft_campaign_id) VALUES ($1, $2, 'PF', 'old', $3)`,
        [jobId, recipientId, draftCampaignId],
      );
      await item(ids.draftOnly, draft);
      // Bozza eliminata: l'id resta nella riga ma la campagna non c'è più.
      await item(ids.deletedDraft, '00000000-0000-4000-8000-000000000000');

      const running = await campaign('reinvio partito', 'running');
      await recipient(running, 'sent', { [RESEND_REF_KEY]: ids.sent });
      await recipient(running, 'queued', { [RESEND_REF_KEY]: ids.queued });
      await recipient(running, 'failed', { [RESEND_REF_KEY]: ids.failed });
      const cancelled = await campaign('reinvio annullato', 'cancelled');
      await recipient(cancelled, 'pending', { [RESEND_REF_KEY]: ids.cancelledCampaign });
      const test = await campaign('prova', 'completed', true);
      await recipient(test, 'sent', { [RESEND_REF_KEY]: ids.test });

      const rows: Array<{ id: string; tracked: boolean; camp: { id: string; name: string; status: string; sent: boolean; failed: boolean } | null }> = await m.query(
        `SELECT r.id, ${resendTrackedSql('r.id')} AS tracked, ${resendTrackingCampaignJsonSql('r.id')} AS camp
           FROM recipients r WHERE r.campaign_id = $1`,
        [source],
      );
      const by = new Map(rows.map((r) => [r.id, r]));
      const tracked = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, by.get(id)!.tracked]));
      expect(tracked).toEqual({
        draftOnly: true, deletedDraft: false, sent: true, queued: true,
        failed: true, cancelledCampaign: false, test: false, none: false,
      });
      expect(by.get(ids.draftOnly)!.camp).toEqual({ id: draft, name: 'bozza reinvio', status: 'draft', sent: false, failed: false });
      expect(by.get(ids.sent)!.camp).toEqual({ id: running, name: 'reinvio partito', status: 'running', sent: true, failed: false });
      expect(by.get(ids.queued)!.camp).toEqual({ id: running, name: 'reinvio partito', status: 'running', sent: false, failed: false });
      // Reinvio fallito (es. SEND: notifica duplicata): conta come già reinviato.
      expect(by.get(ids.failed)!.camp).toEqual({ id: running, name: 'reinvio partito', status: 'running', sent: false, failed: true });
      expect(by.get(ids.none)!.camp).toBeNull();
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
      await ds.destroy();
    }
  });
});
