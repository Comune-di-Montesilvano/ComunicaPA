import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import { join } from 'path';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { NotFoundException } from '@nestjs/common';

const uploadsRoot = mkdtempSync(join(tmpdir(), 'resend-scan-'));
vi.mock('../attachments/attachment-paths.js', () => ({ getUploadsDir: (id: string) => join(uploadsRoot, id) }));

import { ResendScanService } from './resend-scan.service.js';
import { RESEND_ANPR_NOT_CONFIGURED, RESEND_CHECK_JOB } from './resend-scan-job.types.js';
import { ResendScanJob } from '../entities/resend-scan-job.entity.js';

const SOURCE_ID = '11111111-1111-1111-1111-111111111111';
const admin = { username: 'boss', role: 'admin' as const };

function source(over: Record<string, unknown> = {}) {
  return {
    id: SOURCE_ID, name: 'TARI 2026', status: 'completed', isTest: false, createdBy: 'rossi', signerUsername: null,
    channelType: 'POSTAL',
    channelConfig: { attachments: [{ key: 'allegato', label: 'Avviso' }], physicalAddressConfig: { enabled: true, addressColumn: 'via', municipalityColumn: 'comune' } },
    ...over,
  };
}

function recipient(id: string, cf: string, file: string | null) {
  return { id, campaignId: SOURCE_ID, codiceFiscale: cf, extraData: { via: 'VIA ROMA 1', comune: 'PESCARA', ...(file ? { allegato: file } : {}) } };
}

function setup(opts: { src?: ReturnType<typeof source> | null; recipients?: ReturnType<typeof recipient>[]; c002?: string; max?: number } = {}) {
  const recipients = opts.recipients ?? [recipient('r1', 'RSSMRA80A01H501U', 'a.pdf')];
  const savedItems: any[] = [];
  const events: string[] = [];
  let inTx = false;
  const jobRepo: any = {
    findOneBy: vi.fn(),
    create: vi.fn((x) => x),
    save: vi.fn(async (x) => { events.push(`job-save tx=${inTx}`); return { ...x, id: x.id ?? 'job-1' }; }),
    update: vi.fn(),
  };
  const itemRepo = {
    create: vi.fn((x) => x),
    save: vi.fn(async (xs) => { events.push(`items-save tx=${inTx}`); const arr = Array.isArray(xs) ? xs : [xs]; arr.forEach((x, i) => { x.id ??= `item-${savedItems.length + i}`; }); savedItems.push(...arr); return xs; }),
  };
  const campaignRepo = { findOneBy: vi.fn(async () => (opts.src === undefined ? source() : opts.src)) };
  const recipientRepo = { find: vi.fn(async () => recipients) };
  const campaigns = { findRecipientIdsByFilter: vi.fn(async () => recipients.map((r) => r.id)) };
  const settings = { get: vi.fn(async (k: string) => (k === 'anpr.c002.purposeId' ? (opts.c002 ?? 'purpose') : k === 'resendScan.maxRecipients' ? (opts.max ?? 5000) : undefined)) };
  const tm = { getRepository: (e: unknown) => (e === ResendScanJob ? jobRepo : itemRepo) };
  jobRepo.manager = { transaction: vi.fn(async (fn: (m: typeof tm) => Promise<unknown>) => { inTx = true; try { return await fn(tm); } finally { inTx = false; } }) };
  const queue = { addBulk: vi.fn(async (_jobs: any[]) => { events.push(`queue tx=${inTx}`); }), getJob: vi.fn() };
  const audit = { log: vi.fn() };
  const svc = new ResendScanService(jobRepo as never, itemRepo as never, campaignRepo as never, recipientRepo as never, campaigns as never, settings as never, queue as never, audit as never);
  return { svc, jobRepo, itemRepo, queue, savedItems, campaigns, events };
}

function writeFile(name: string) {
  fs.mkdirSync(join(uploadsRoot, SOURCE_ID), { recursive: true });
  fs.writeFileSync(join(uploadsRoot, SOURCE_ID, name), 'x');
}

describe('ResendScanService.startScan', () => {
  beforeEach(() => writeFile('a.pdf'));

  it('chi non legge gli allegati della campagna → 404', async () => {
    const { svc } = setup();
    await expect(svc.startScan(SOURCE_ID, {}, undefined, { username: 'bianchi', role: 'user' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('job e righe salvati in una transazione, accodamento solo dopo il commit', async () => {
    const t = setup();
    await t.svc.startScan(SOURCE_ID, {}, undefined, admin);
    expect(t.events).toEqual(['job-save tx=true', 'items-save tx=true', 'queue tx=false']);
  });

  it('selezione vuota → 400', async () => {
    const { svc } = setup({ recipients: [] });
    await expect(svc.startScan(SOURCE_ID, {}, undefined, admin)).rejects.toThrow('Nessun destinatario corrisponde ai filtri.');
  });

  it('oltre il massimo → 400 con il limite nel messaggio', async () => {
    const { svc } = setup({ max: 1, recipients: [recipient('r1', 'RSSMRA80A01H501U', 'a.pdf'), recipient('r2', 'BNCLGU80A01H501X', 'a.pdf')] });
    await expect(svc.startScan(SOURCE_ID, {}, undefined, admin)).rejects.toThrow(/massimo 1/);
  });

  it('persone in selezione e C002 non configurato → 400', async () => {
    const { svc } = setup({ c002: '' });
    await expect(svc.startScan(SOURCE_ID, {}, undefined, admin)).rejects.toThrow(RESEND_ANPR_NOT_CONFIGURED);
  });

  it('solo imprese → C002 non richiesto', async () => {
    const { svc } = setup({ c002: '', recipients: [recipient('r1', '01234567890', 'a.pdf')] });
    await expect(svc.startScan(SOURCE_ID, {}, undefined, admin)).resolves.toMatchObject({ total: 1 });
  });

  it('allegato mancante su disco → missing_document senza job BullMQ', async () => {
    const { svc, savedItems, queue, jobRepo } = setup({ recipients: [recipient('r1', 'RSSMRA80A01H501U', 'a.pdf'), recipient('r2', 'BNCLGU80A01H501X', 'sparito.pdf')] });
    await svc.startScan(SOURCE_ID, {}, undefined, admin);
    const missing = savedItems.find((i) => i.recipientId === 'r2');
    expect(missing).toMatchObject({ outcome: 'missing_document', decision: 'exclude' });
    expect(missing.checkedAt).toBeInstanceOf(Date);
    const jobs = queue.addBulk.mock.calls[0][0];
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ name: RESEND_CHECK_JOB, opts: { jobId: 'job-1__r1', attempts: 3, backoff: { type: 'exponential', delay: 5000 } } });
    expect(jobRepo.save.mock.calls[0][0]).toMatchObject({ total: 2, done: 1, status: 'processing', newCampaignName: 'TARI 2026 (Reinvio)' });
  });

  it('nome file con path → missing_document', async () => {
    const { svc, savedItems } = setup({ recipients: [recipient('r1', 'RSSMRA80A01H501U', '../a.pdf')] });
    await svc.startScan(SOURCE_ID, {}, undefined, admin);
    expect(savedItems[0].outcome).toBe('missing_document');
  });

  it('salva il vecchio indirizzo dalle colonne mappate', async () => {
    const { svc, savedItems } = setup();
    await svc.startScan(SOURCE_ID, {}, undefined, admin);
    expect(savedItems[0].oldAddress).toMatchObject({ address: 'VIA ROMA 1', municipality: 'PESCARA' });
    expect(savedItems[0].subjectKind).toBe('PF');
  });

  it('tutte missing_document → job già done', async () => {
    const { svc, jobRepo, queue } = setup({ recipients: [recipient('r1', 'RSSMRA80A01H501U', 'no.pdf')] });
    await svc.startScan(SOURCE_ID, {}, undefined, admin);
    expect(jobRepo.save.mock.calls[0][0]).toMatchObject({ status: 'done', done: 1 });
    expect(queue.addBulk).not.toHaveBeenCalled();
  });

  it('expectedTotal diverso → restituito, uguale → null', async () => {
    const a = setup();
    expect((await a.svc.startScan(SOURCE_ID, {}, 5, admin)).expectedTotal).toBe(5);
    const b = setup();
    expect((await b.svc.startScan(SOURCE_ID, {}, 1, admin)).expectedTotal).toBeNull();
  });
});
