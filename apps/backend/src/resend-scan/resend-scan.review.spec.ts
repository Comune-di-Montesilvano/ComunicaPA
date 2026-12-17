import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ResendScanService } from './resend-scan.service.js';

const SOURCE = { id: 'src', name: 'TARI', status: 'completed', isTest: false, createdBy: 'rossi', signerUsername: null, channelConfig: {} };
const admin = { username: 'boss', role: 'admin' as const };

function setup(opts: { jobStatus?: string; conversionStatus?: string; item?: Record<string, unknown> } = {}) {
  const job = { id: 'job-1', sourceCampaignId: 'src', status: opts.jobStatus ?? 'done', conversionStatus: opts.conversionStatus ?? 'idle', newCampaignName: 'TARI (Reinvio)' };
  const item = { id: 'it1', jobId: 'job-1', outcome: 'changed', decision: 'new', ...opts.item };
  const qb: any = {
    leftJoin: () => qb, groupBy: () => qb, select: () => qb, addSelect: () => qb, where: () => qb, andWhere: vi.fn(() => qb), orderBy: () => qb, addOrderBy: () => qb,
    offset: vi.fn(() => qb), limit: vi.fn(() => qb), getRawMany: vi.fn(async () => []), getRawOne: vi.fn(async () => undefined), getCount: vi.fn(async () => 0),
    update: () => qb, set: () => qb, execute: vi.fn(async () => ({ affected: 3 })),
  };
  const jobRepo = { findOneBy: vi.fn(async () => job), update: vi.fn() };
  const itemRepo = { findOneBy: vi.fn(async () => item), update: vi.fn(), createQueryBuilder: vi.fn(() => qb) };
  const campaignRepo = { findOneBy: vi.fn(async () => SOURCE) };
  const svc = new ResendScanService(jobRepo as never, itemRepo as never, campaignRepo as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  return { svc, jobRepo, itemRepo, qb };
}

describe('ResendScanService — revisione', () => {
  it('job di campagna non leggibile → 404', async () => {
    const { svc } = setup();
    await expect(svc.setDecision('job-1', 'it1', 'old', { username: 'bianchi', role: 'user' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.listItems('job-1', { page: 1, pageSize: 50 }, { username: 'bianchi', role: 'user' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('decisione non ammessa → 400', async () => {
    const { svc } = setup({ item: { outcome: 'missing_document', decision: 'exclude' } });
    await expect(svc.setDecision('job-1', 'it1', 'old', admin)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('decisione ammessa → salvata', async () => {
    const { svc, itemRepo } = setup({ item: { outcome: 'not_found', decision: 'old' } });
    await svc.setDecision('job-1', 'it1', 'exclude', admin);
    expect(itemRepo.update).toHaveBeenCalledWith({ id: 'it1', jobId: 'job-1' }, { decision: 'exclude' });
  });

  it('item di un altro job → 404', async () => {
    const { svc } = setup({ item: { jobId: 'altro' } });
    await expect(svc.setDecision('job-1', 'it1', 'old', admin)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('verifica non conclusa → decisioni rifiutate', async () => {
    const { svc } = setup({ jobStatus: 'processing' });
    await expect(svc.setDecision('job-1', 'it1', 'old', admin)).rejects.toThrow('Verifica non ancora conclusa.');
    await expect(svc.setDecisionForOutcome('job-1', 'not_found', 'exclude', admin)).rejects.toThrow('Verifica non ancora conclusa.');
  });

  it('bozza in creazione → scelte e nome rifiutati (non entrerebbero nella bozza)', async () => {
    const { svc } = setup({ conversionStatus: 'processing' });
    await expect(svc.setDecision('job-1', 'it1', 'old', admin)).rejects.toThrow('Creazione bozza in corso');
    await expect(svc.setDecisionForOutcome('job-1', 'changed', 'old', admin)).rejects.toThrow('Creazione bozza in corso');
    await expect(svc.rename('job-1', 'Altro nome', admin)).rejects.toThrow('Creazione bozza in corso');
  });

  it('decisione massiva per esito → numero aggiornati', async () => {
    const { svc } = setup();
    await expect(svc.setDecisionForOutcome('job-1', 'not_found', 'exclude', admin)).resolves.toEqual({ updated: 3 });
  });

  it('decisione massiva non ammessa per l\'esito → 400', async () => {
    const { svc } = setup();
    await expect(svc.setDecisionForOutcome('job-1', 'missing_document', 'old', admin)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.setDecisionForOutcome('job-1', 'not_found', 'new', admin)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('pageSize oltre 200 → 400; filtro esito applicato', async () => {
    const { svc, qb } = setup();
    await expect(svc.listItems('job-1', { page: 1, pageSize: 500 }, admin)).rejects.toBeInstanceOf(BadRequestException);
    await svc.listItems('job-1', { page: 1, pageSize: 50, outcome: 'same' }, admin);
    expect(qb.andWhere).toHaveBeenCalledWith('i.outcome = :outcome', { outcome: 'same' });
  });

  it('export CSV: tutte le righe del filtro esito, senza paginazione, solo a chi vede la campagna', async () => {
    const { svc, qb } = setup();
    await expect(svc.exportItemsCsv('job-1', {}, { username: 'bianchi', role: 'user' })).rejects.toBeInstanceOf(NotFoundException);
    qb.getRawMany.mockResolvedValueOnce([{
      id: 'it1', recipientId: 'r1', fullName: 'ROSSI MARIO', codiceFiscale: 'RSSMRA80A01H501U', subjectKind: 'PF',
      oldAddress: null, newAddress: null, newPec: null, outcome: 'deceased', outcomeDetail: null, decision: 'exclude',
    }]);
    const csv = await svc.exportItemsCsv('job-1', { outcome: 'deceased' }, admin);
    expect(qb.andWhere).toHaveBeenCalledWith('i.outcome = :outcome', { outcome: 'deceased' });
    expect(qb.offset).not.toHaveBeenCalled();
    expect(qb.limit).not.toHaveBeenCalled();
    expect(csv.split('\n')).toHaveLength(2);
    expect(csv).toContain('"Deceduto"');
    await expect(svc.exportItemsCsv('job-1', { outcome: 'boh' as never }, admin)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('vista job: inclusi (nuovo o vecchio, non già in reinvio) e già in reinvio', async () => {
    const { svc, qb } = setup();
    qb.getRawMany.mockResolvedValueOnce([{ outcome: 'changed', n: '2' }, { outcome: 'not_found', n: '1' }]);
    qb.getRawOne.mockResolvedValueOnce({ included: '3', inResend: '2' });
    const view = await svc.getJob('job-1', admin);
    expect(view.counts.changed).toBe(2);
    expect(view.included).toBe(3);
    expect(view.inResend).toBe(2);
  });

  it('filtro «già in reinvio» → condizione SQL sul destinatario originale', async () => {
    const { svc, qb } = setup();
    await svc.listItems('job-1', { page: 1, pageSize: 50, inResend: true }, admin);
    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('draft_campaign_id'));
  });

  it('rinomina: trim e lunghezza', async () => {
    const { svc, jobRepo } = setup();
    await svc.rename('job-1', '  Nuovo nome  ', admin);
    expect(jobRepo.update).toHaveBeenCalledWith({ id: 'job-1' }, { newCampaignName: 'Nuovo nome' });
    await expect(svc.rename('job-1', '   ', admin)).rejects.toBeInstanceOf(BadRequestException);
  });
});
