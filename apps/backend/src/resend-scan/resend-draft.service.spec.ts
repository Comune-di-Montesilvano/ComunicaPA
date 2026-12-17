import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { BadRequestException, ConflictException } from '@nestjs/common';

const uploadsRoot = fs.mkdtempSync(join(tmpdir(), 'resend-draft-'));
vi.mock('../attachments/attachment-paths.js', () => ({ getUploadsDir: (id: string) => join(uploadsRoot, id) }));

import { ResendDraftService } from './resend-draft.service.js';
import { RESEND_DRAFT_JOB } from './resend-scan-job.types.js';
import { parseEnrichedCsv } from '../enrichment/enriched-csv.util.js';

const SRC = 'src-1';
const source = {
  id: SRC, name: 'TARI', status: 'completed', isTest: false, createdBy: 'rossi', signerUsername: null, channelType: 'POSTAL',
  channelConfig: {
    attachments: [{ key: 'allegato', label: 'Avviso' }, { key: 'allegato2', label: 'Bollettino' }],
    physicalAddressConfig: { enabled: true, addressColumn: 'via', municipalityColumn: 'comune' },
    postalServiceType: 'AR',
  },
};

function file(campaignId: string, name: string) {
  fs.mkdirSync(join(uploadsRoot, campaignId), { recursive: true });
  fs.writeFileSync(join(uploadsRoot, campaignId, name), `pdf-${name}`);
}

let newIdSeq = 0;
function setup(opts: { items?: any[]; recipients?: any[]; job?: Record<string, unknown>; includedCount?: number; createFails?: boolean; existing?: { id: string }; tracked?: string[] } = {}) {
  const job = { id: 'job-1', sourceCampaignId: SRC, status: 'done', conversionStatus: 'idle', newCampaignName: 'TARI (Reinvio)', createdCampaignIds: [] as string[], ...opts.job };
  const items = opts.items ?? [
    { id: 'i1', recipientId: 'r1', decision: 'new', newAddress: { address: 'VIA FIRENZE 2', zip: '', municipality: 'PESCARA', province: 'PE', country: '' }, newPec: null },
    { id: 'i2', recipientId: 'r2', decision: 'old', newAddress: null, newPec: null },
  ];
  const recipients = opts.recipients ?? [
    { id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', fullName: 'ROSSI MARIO', email: null, pec: null, extraData: { via: 'VIA ROMA 1', comune: 'MONTESILVANO', allegato: 'a1.pdf', allegato2: 'b1.pdf' } },
    { id: 'r2', codiceFiscale: 'BNCLGU80A01H501X', fullName: 'BIANCHI LUIGI', email: null, pec: null, extraData: { via: 'VIA PO 3', comune: 'PESCARA', allegato: 'a2.pdf', allegato2: 'b2.pdf' } },
  ];
  const jobRepo = { findOneBy: vi.fn(async () => job), update: vi.fn(async (_where: unknown, _patch: any) => ({ affected: 1 })) };
  const trackedQb: any = {};
  ['select', 'where', 'andWhere'].forEach((m) => { trackedQb[m] = vi.fn(() => trackedQb); });
  trackedQb.getRawMany = vi.fn(async () => (opts.tracked ?? []).map((rid) => ({ rid })));
  const itemRepo = {
    find: vi.fn(async () => items),
    count: vi.fn(async () => opts.includedCount ?? items.length),
    createQueryBuilder: vi.fn(() => trackedQb),
    update: vi.fn(async (_where: unknown, _patch: unknown) => ({ affected: 1 })),
  };
  const recipientRepo = { find: vi.fn(async () => recipients) };
  const campaignRepo = { findOneBy: vi.fn(async () => source), findOne: vi.fn(async () => opts.existing ?? null) };
  const campaigns = {
    create: vi.fn(async (dto: any, _createdBy?: string) => { if (opts.createFails) throw new Error('DB giù'); return { id: `new-${++newIdSeq}`, ...dto }; }),
  };
  const queue = { add: vi.fn() };
  const audit = { log: vi.fn() };
  const scan = { loadAuthorizedJob: vi.fn(async () => ({ job, source })) };
  const svc = new ResendDraftService(jobRepo as never, itemRepo as never, recipientRepo as never, campaignRepo as never, campaigns as never, queue as never, audit as never, scan as never);
  return { svc, jobRepo, campaigns, queue, audit, job, campaignRepo, itemRepo };
}

/** processDraft lavora solo su un job già messo in creazione da requestDraft. */
const setupProc = (opts: Parameters<typeof setup>[0] = {}) => setup({ ...opts, job: { conversionStatus: 'processing', ...opts.job } });

const admin = { username: 'boss', role: 'admin' as const };

describe('ResendDraftService.requestDraft', () => {
  it('nessun incluso → 400', async () => {
    const { svc } = setup({ includedCount: 0 });
    await expect(svc.requestDraft('job-1', admin)).rejects.toThrow('Nessun destinatario incluso.');
  });

  it('inclusi tutti già in un altro reinvio → 400, nessuna coda', async () => {
    const { svc, queue } = setup({ tracked: ['r1', 'r2'] });
    await expect(svc.requestDraft('job-1', admin)).rejects.toThrow('già tutti in un\'altra campagna di reinvio');
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('conversione già in corso → 409', async () => {
    const { svc } = setup({ job: { conversionStatus: 'processing' } });
    await expect(svc.requestDraft('job-1', admin)).rejects.toBeInstanceOf(ConflictException);
  });

  it('verifica non conclusa → 400', async () => {
    const { svc } = setup({ job: { status: 'processing' } });
    await expect(svc.requestDraft('job-1', admin)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accoda la conversione', async () => {
    const { svc, queue, jobRepo } = setup();
    await expect(svc.requestDraft('job-1', admin)).resolves.toEqual({ conversionStatus: 'processing' });
    expect(jobRepo.update.mock.calls[0][1]).toMatchObject({ conversionStatus: 'processing', conversionMessage: null });
    expect(queue.add).toHaveBeenCalledWith(RESEND_DRAFT_JOB, { scanJobId: 'job-1', requestedBy: 'boss' }, expect.objectContaining({ jobId: 'job-1__draft__1', lifo: true }));
  });
});

describe('ResendDraftService.processDraft', () => {
  beforeEach(() => {
    for (const f of ['a1.pdf', 'b1.pdf', 'a2.pdf', 'b2.pdf']) file(SRC, f);
  });

  it('crea la bozza SEND con CSV e tutti gli allegati copiati', async () => {
    const { svc, campaigns, jobRepo, audit } = setupProc();
    await svc.processDraft({ scanJobId: 'job-1', requestedBy: 'boss' });
    const dto = campaigns.create.mock.calls[0][0];
    expect(dto).toMatchObject({ name: 'TARI (Reinvio)', channelType: 'SEND' });
    expect(dto.channelConfig).toMatchObject({ resendOfCampaignId: SRC, wizStep: 1 });
    expect(dto.channelConfig.postalServiceType).toBeUndefined();
    expect(campaigns.create.mock.calls[0][1]).toBe('boss');
    const newId = (await campaigns.create.mock.results[0]!.value).id as string;
    for (const f of ['a1.pdf', 'b1.pdf', 'a2.pdf', 'b2.pdf']) expect(fs.existsSync(join(uploadsRoot, newId, f)), f).toBe(true);
    const rows = parseEnrichedCsv(fs.readFileSync(join(uploadsRoot, newId, 'draft_recipients.csv'), 'utf8')).rows;
    expect(rows.map((r) => r['via'])).toEqual(['VIA FIRENZE 2', 'VIA PO 3']);
    expect(rows.map((r) => r['rif_reinvio'])).toEqual(['r1', 'r2']);
    const last = jobRepo.update.mock.calls.at(-1)!;
    expect(last[1]).toMatchObject({ conversionStatus: 'done', createdCampaignIds: [newId], conversionMessage: null });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'RESEND_DRAFT_CREATE', details: { jobId: 'job-1', newCampaignId: newId, count: 2 } }));
  });

  it('allegato sparito o nome con path → riga esclusa e segnalata', async () => {
    fs.rmSync(join(uploadsRoot, SRC, 'b2.pdf'));
    const { svc, jobRepo, campaigns } = setupProc();
    await svc.processDraft({ scanJobId: 'job-1', requestedBy: 'boss' });
    const newId = (await campaigns.create.mock.results[0]!.value).id as string;
    const rows = parseEnrichedCsv(fs.readFileSync(join(uploadsRoot, newId, 'draft_recipients.csv'), 'utf8')).rows;
    expect(rows).toHaveLength(1);
    expect(jobRepo.update.mock.calls.at(-1)![1]).toMatchObject({ conversionStatus: 'done', conversionMessage: '1 righe escluse: documento non più disponibile.' });

    const t2 = setupProc({ recipients: [{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', fullName: null, email: null, pec: null, extraData: { allegato: '../a1.pdf', allegato2: 'b1.pdf' } }], items: [{ id: 'i1', recipientId: 'r1', decision: 'old', newAddress: null, newPec: null }] });
    await t2.svc.processDraft({ scanJobId: 'job-1', requestedBy: 'boss' });
    expect(t2.campaigns.create).not.toHaveBeenCalled();
    expect(t2.jobRepo.update.mock.calls.at(-1)![1]).toMatchObject({ conversionStatus: 'failed' });
  });

  it('righe già in un altro reinvio → fuori dalla bozza e segnalate; le incluse prendono draft_campaign_id', async () => {
    const { svc, jobRepo, campaigns, itemRepo } = setupProc({ tracked: ['r1'] });
    await svc.processDraft({ scanJobId: 'job-1', requestedBy: 'boss' });
    const newId = (await campaigns.create.mock.results[0]!.value).id as string;
    const rows = parseEnrichedCsv(fs.readFileSync(join(uploadsRoot, newId, 'draft_recipients.csv'), 'utf8')).rows;
    expect(rows.map((r) => r['rif_reinvio'])).toEqual(['r2']);
    expect(jobRepo.update.mock.calls.at(-1)![1]).toMatchObject({ conversionStatus: 'done', conversionMessage: '1 righe escluse: già in un\'altra campagna di reinvio.' });
    expect(itemRepo.update).toHaveBeenCalledTimes(1);
    const [where, patch] = itemRepo.update.mock.calls[0]! as [any, any];
    expect(where.jobId).toBe('job-1');
    expect(where.recipientId.value).toEqual(['r2']);
    expect(patch).toEqual({ draftCampaignId: newId });
  });

  it('tutte le righe già in un altro reinvio → failed, nessuna bozza', async () => {
    const { svc, jobRepo, campaigns } = setupProc({ tracked: ['r1', 'r2'] });
    await svc.processDraft({ scanJobId: 'job-1', requestedBy: 'boss' });
    expect(campaigns.create).not.toHaveBeenCalled();
    expect(jobRepo.update.mock.calls.at(-1)![1]).toMatchObject({ conversionStatus: 'failed', conversionMessage: expect.stringContaining('già tutti in un\'altra campagna di reinvio') });
  });

  it('errore a metà → failed con messaggio, mai processing', async () => {
    const { svc, jobRepo } = setupProc({ createFails: true });
    await svc.processDraft({ scanJobId: 'job-1', requestedBy: 'boss' });
    expect(jobRepo.update.mock.calls.at(-1)![1]).toMatchObject({ conversionStatus: 'failed', conversionMessage: expect.stringContaining('DB giù') });
  });

  it('seconda bozza dallo stesso job → si aggiunge alla lista', async () => {
    const { svc, jobRepo } = setupProc({ job: { createdCampaignIds: ['old-1'] } });
    await svc.processDraft({ scanJobId: 'job-1', requestedBy: 'boss' });
    expect(jobRepo.update.mock.calls.at(-1)![1].createdCampaignIds).toHaveLength(2);
  });

  it('job non più in creazione (replay dopo la fine) → nessuna nuova bozza', async () => {
    const { svc, campaigns, jobRepo } = setup({ job: { conversionStatus: 'done', createdCampaignIds: ['new-x'] } });
    await svc.processDraft({ scanJobId: 'job-1', requestedBy: 'boss' });
    expect(campaigns.create).not.toHaveBeenCalled();
    expect(jobRepo.update).not.toHaveBeenCalled();
  });

  it('replay dopo crash con bozza già creata → riusata, non duplicata', async () => {
    const { svc, campaigns, jobRepo } = setupProc({ existing: { id: 'existing-1' } });
    await svc.processDraft({ scanJobId: 'job-1', requestedBy: 'boss' });
    expect(campaigns.create).not.toHaveBeenCalled();
    expect(fs.existsSync(join(uploadsRoot, 'existing-1', 'draft_recipients.csv'))).toBe(true);
    expect(jobRepo.update.mock.calls.at(-1)![1]).toMatchObject({ conversionStatus: 'done', createdCampaignIds: ['existing-1'] });
  });

  it('bozza nuova marcata con la chiave della richiesta', async () => {
    const { svc, campaigns } = setupProc();
    await svc.processDraft({ scanJobId: 'job-1', requestedBy: 'boss' });
    expect(campaigns.create.mock.calls[0][0].channelConfig.resendDraftKey).toBe('job-1__draft__1');
  });
});
