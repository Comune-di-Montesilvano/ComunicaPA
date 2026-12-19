import { describe, it, expect } from 'vitest';
import { DataSource } from 'typeorm';
import { containsPattern, foldedLikeSql } from './text-search.js';
import { AuditLog } from '../entities/audit-log.entity.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';

/**
 * Ricerca che ignora accenti e maiuscole (estensione unaccent) su Postgres
 * vero: fixture dentro BEGIN … ROLLBACK, niente resta nel DB. In CI il DB è
 * migrato dal globalSetup (migration EnableUnaccent); nel container dev
 * l'estensione la crea l'avvio del backend (DevDatabaseExtensions).
 */
describe.skipIf(!process.env.DATABASE_URL)('ricerca senza accenti su Postgres', () => {
  it('trova per nome ignorando accenti e maiuscole, con apostrofi e % letterali', async () => {
    const ds = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL }).initialize();
    const client = ds.createQueryRunner();
    await client.connect();
    try {
      await client.startTransaction();
      const [{ id: campaignId }]: Array<{ id: string }> = await client.query(
        `INSERT INTO campaigns (id, name, status, channel_type, channel_config, created_by, is_test)
         VALUES (gen_random_uuid(), 'TEXT-SEARCH Città', 'completed', 'SEND', '{}'::jsonb, 'text-search-test', false) RETURNING id`,
      );
      for (const name of ['NICOLÒ ROSSI', "D'ANGÈLO MARIO", 'SCONTO 100% SRL', 'ACME SRL']) {
        await client.query(
          `INSERT INTO recipients (id, campaign_id, codice_fiscale, full_name, status)
           VALUES (gen_random_uuid(), $1, 'RSSMRA80A01H501U', $2, 'sent')`,
          [campaignId, name],
        );
      }

      const search = async (text: string): Promise<string[]> => {
        const rows = await client.manager
          .createQueryBuilder()
          .select('r.full_name', 'name')
          .from('recipients', 'r')
          .where('r.campaign_id = :campaignId', { campaignId })
          .andWhere(foldedLikeSql('r.full_name', 'q'), { q: containsPattern(text) })
          .orderBy('r.full_name')
          .getRawMany<{ name: string }>();
        return rows.map((r) => r.name);
      };

      expect(await search('nicolo')).toEqual(['NICOLÒ ROSSI']);
      expect(await search('Nicolò')).toEqual(['NICOLÒ ROSSI']);
      expect(await search("d'a")).toEqual(["D'ANGÈLO MARIO"]);
      expect(await search("d'angelo")).toEqual(["D'ANGÈLO MARIO"]);
      // % e _ letterali, non jolly.
      expect(await search('%')).toEqual(['SCONTO 100% SRL']);
      expect(await search('_')).toEqual([]);
      expect(await search('\\')).toEqual([]);

      const campaigns = await client.manager
        .createQueryBuilder()
        .select('c.name', 'name')
        .from('campaigns', 'c')
        .where('c.id = :campaignId', { campaignId })
        .andWhere(foldedLikeSql('c.name', 'q'), { q: containsPattern('CITTA') })
        .getRawMany<{ name: string }>();
      expect(campaigns.map((c) => c.name)).toEqual(['TEXT-SEARCH Città']);
    } finally {
      if (client.isTransactionActive) await client.rollbackTransaction();
      await client.release();
      await ds.destroy();
    }
  });

  it('registro attività: AuditLogsService trova operatore e campagna ignorando accenti', async () => {
    const ds = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, entities: [AuditLog] }).initialize();
    const client = ds.createQueryRunner();
    await client.connect();
    try {
      await client.startTransaction();
      const repo = client.manager.getRepository(AuditLog);
      // Token univoco: il DB può contenere righe reali del registro.
      await repo.save([
        repo.create({ operator: 'txtsrch.nicolò.9f3a', action: 'TEXT_SEARCH_TEST', campaignName: 'TXTSRCH Perché 9f3a' }),
        repo.create({ operator: 'txtsrch.altro.9f3a', action: 'TEXT_SEARCH_TEST', campaignName: 'TXTSRCH Altro 9f3a' }),
      ]);
      const service = new AuditLogsService(repo);

      const byCampaign = await service.findAll({ search: 'txtsrch perche 9F3A' });
      expect(byCampaign.data.map((l) => l.campaignName)).toEqual(['TXTSRCH Perché 9f3a']);

      const byOperator = await service.findAll({ search: 'NICOLO.9f3a' });
      expect(byOperator.data.map((l) => l.operator)).toEqual(['txtsrch.nicolò.9f3a']);

      // Ruolo user: la ricerca filtra solo dentro le righe del proprio operatore.
      const own = await service.findAll({ search: 'perche', operatorFilter: 'txtsrch.altro.9f3a' });
      expect(own.total).toBe(0);
      const ownMatch = await service.findAll({ search: '9F3A', operatorFilter: 'txtsrch.altro.9f3a' });
      expect(ownMatch.data.map((l) => l.campaignName)).toEqual(['TXTSRCH Altro 9f3a']);
    } finally {
      if (client.isTransactionActive) await client.rollbackTransaction();
      await client.release();
      await ds.destroy();
    }
  });
});
