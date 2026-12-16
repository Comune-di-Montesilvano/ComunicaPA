import { describe, expect, it, vi } from 'vitest';
import { ResendScanProcessor } from './resend-scan.processor.js';
import { RESEND_CHECK_JOB } from './resend-scan-job.types.js';

const SOURCE_ID = 'abcdef12-1111-1111-1111-111111111111';
const OLD = { address: 'VIA ROMA 1', zip: '65015', municipality: 'MONTESILVANO', province: 'PE', country: '' };

function setup(opts: { cf?: string; item?: Record<string, unknown>; scanStatus?: string; anpr?: unknown; anprError?: Error; registro?: unknown; registroError?: Error; total?: number; doneAfter?: number } = {}) {
  const item = { id: 'it1', jobId: 'job-1', recipientId: 'r1', subjectKind: 'PF', oldAddress: OLD, checkedAt: null, ...opts.item };
  const updates: any[] = [];
  const itemRepo = {
    findOneBy: vi.fn(async () => item),
    createQueryBuilder: vi.fn(() => {
      const qb: any = { update: () => qb, set: (s: unknown) => { updates.push(s); return qb; }, where: () => qb, andWhere: () => qb, execute: vi.fn(async () => ({ affected: item.checkedAt ? 0 : 1 })) };
      return qb;
    }),
  };
  const jobRepo = {
    findOneBy: vi.fn(async () => ({ id: 'job-1', sourceCampaignId: SOURCE_ID, createdBy: 'rossi', status: opts.scanStatus ?? 'processing', total: opts.total ?? 2 })),
    query: vi.fn(async () => [[{ done: opts.doneAfter ?? 1, total: opts.total ?? 2 }], 1]),
    update: vi.fn(),
  };
  const recipientRepo = { findOne: vi.fn(async () => ({ id: 'r1', codiceFiscale: opts.cf ?? 'RSSMRA80A01H501U' })) };
  const anpr = {
    getResidenza: vi.fn(async () => { if (opts.anprError) throw opts.anprError; return opts.anpr ?? { found: false }; }),
    getEsistenzaInVita: vi.fn(),
  };
  const registro = { dettaglioImpresa: vi.fn(async () => { if (opts.registroError) throw opts.registroError; return opts.registro ?? { found: false, raw: '' }; }) };
  const draft = { processDraft: vi.fn() };
  const proc = new ResendScanProcessor(itemRepo as never, jobRepo as never, recipientRepo as never, anpr as never, registro as never, draft as never);
  const run = (attemptsMade = 0) => proc.process({ name: RESEND_CHECK_JOB, data: { scanJobId: 'job-1', itemId: 'it1' }, attemptsMade, opts: { attempts: 3 } } as never);
  return { run, updates, anpr, registro, jobRepo };
}

const residenza = (via: string) => [{ tipoIndirizzo: '1', indirizzo: { cap: '65015', comune: { nomeComune: 'MONTESILVANO', siglaProvinciaIstat: 'PE' }, toponimo: { specie: 'VIA', denominazioneToponimo: via }, numeroCivico: { numero: '1' } } }];

describe('ResendScanProcessor — verifica riga', () => {
  it('persona con residenza cambiata → changed/new, motivo breve, mai C019', async () => {
    const t = setup({ anpr: { found: true, data: { residenza: residenza('FIRENZE'), infoSoggettoEnte: [{ chiave: 'Verifica esistenza in vita', valore: 'S' }] } } });
    await t.run();
    expect(t.updates[0]).toMatchObject({ outcome: 'changed', decision: 'new', newAddress: { address: 'VIA FIRENZE 1' }, newPec: null });
    expect(t.anpr.getResidenza).toHaveBeenCalledWith('RSSMRA80A01H501U', 'rossi', 'reinvio-abcdef12');
    expect(t.anpr.getEsistenzaInVita).not.toHaveBeenCalled();
  });

  it('persona con domicilio digitale ANPR → newPec', async () => {
    const t = setup({ anpr: { found: true, data: { residenza: residenza('ROMA'), infoSoggettoEnte: [{ chiave: 'Domicilio digitale', valore: 'mario@pec.it' }] } } });
    await t.run();
    expect(t.updates[0]).toMatchObject({ outcome: 'same', newPec: 'mario@pec.it' });
  });

  it('persona deceduta → deceased/exclude', async () => {
    const t = setup({ anpr: { found: true, data: { residenza: residenza('ROMA'), infoSoggettoEnte: [{ chiave: 'Verifica esistenza in vita', valore: 'N' }] } } });
    await t.run();
    expect(t.updates[0]).toMatchObject({ outcome: 'deceased', decision: 'exclude' });
  });

  it('persona non trovata → not_found/old', async () => {
    const t = setup();
    await t.run();
    expect(t.updates[0]).toMatchObject({ outcome: 'not_found', decision: 'old' });
  });

  it('impresa cessata → ceased/exclude; pec dal Registro', async () => {
    const t = setup({ cf: '01234567890', item: { subjectKind: 'PG' }, registro: { found: true, raw: '', pec: 'acme@pec.it', data: { sede: { statoImpresa: 'CESSATA', indirizzo: { toponimo: 'VIA', via: 'ROMA', nCivico: '1', cap: '65015', comune: 'MONTESILVANO' } } } } });
    await t.run();
    expect(t.updates[0]).toMatchObject({ outcome: 'ceased', decision: 'exclude', newPec: 'acme@pec.it' });
  });

  it('Registro non configurato → not_checked senza rilancio', async () => {
    const t = setup({ cf: '01234567890', item: { subjectKind: 'PG' }, registroError: new Error('Configurazione Registro Imprese (prod) incompleta: purposeId non impostato') });
    await t.run();
    expect(t.updates[0]).toMatchObject({ outcome: 'not_checked', decision: 'old' });
  });

  it('errore transitorio: rilancia prima dell\'ultimo tentativo, poi error', async () => {
    const t = setup({ anprError: new Error('HTTP 503') });
    await expect(t.run(0)).rejects.toThrow('HTTP 503');
    expect(t.updates).toHaveLength(0);
    await t.run(2);
    expect(t.updates[0]).toMatchObject({ outcome: 'error', decision: 'old', outcomeDetail: 'HTTP 503' });
  });

  it('riga già verificata (job ripetuto dopo riavvio) → nessuna nuova verifica, avanzamento ricontato dalle righe', async () => {
    // Crash tra l'aggiornamento della riga e quello del contatore: il replay deve chiudere il job.
    const t = setup({ item: { checkedAt: new Date() }, total: 2, doneAfter: 2 });
    await t.run();
    expect(t.anpr.getResidenza).not.toHaveBeenCalled();
    const [sql] = t.jobRepo.query.mock.calls[0] as unknown as [string];
    expect(sql).toMatch(/count\(\*\)/i);
    expect(sql).not.toMatch(/done \+ 1/);
    expect(t.jobRepo.update).toHaveBeenCalledWith({ id: 'job-1', status: 'processing' }, { status: 'done' });
  });

  it('domicilio digitale ANPR che non è un indirizzo email → ignorato', async () => {
    const t = setup({ anpr: { found: true, data: { residenza: residenza('ROMA'), infoSoggettoEnte: [{ chiave: 'Domicilio digitale', valore: 'S' }] } } });
    await t.run();
    expect(t.updates[0]).toMatchObject({ newPec: null });
  });

  it('ultima riga → job done', async () => {
    const t = setup({ total: 2, doneAfter: 2 });
    await t.run();
    expect(t.jobRepo.update).toHaveBeenCalledWith({ id: 'job-1', status: 'processing' }, { status: 'done' });
  });

  it('job annullato → riga non verificata', async () => {
    const t = setup({ scanStatus: 'cancelled' });
    await t.run();
    expect(t.anpr.getResidenza).not.toHaveBeenCalled();
  });
});
