import { DomicileVerificationSyncService } from './domicile-verification-sync.service.js';
import { DomicileVerificationJobStatus } from '../../entities/domicile-verification-job.entity.js';
import { InadQuotaExceededError } from '../inad/inad.service.js';
import { ShutdownService } from '../../shutdown/shutdown.service.js';

const mockJobRepo = { find: jest.fn(), update: jest.fn(), findOneBy: jest.fn() };
const mockInad = { getBulkState: jest.fn(), getBulkResult: jest.fn() };
const mockDomicileEvents = { onJobProgress: jest.fn(), notifyJobProgress: jest.fn() };
const mockAnprMassivo = { download: jest.fn() };

const newShutdown = () => new ShutdownService({ getProviders: () => [] } as any, { getCronJobs: () => new Map() } as any);

describe('DomicileVerificationSyncService.handleCron', () => {
  let service: DomicileVerificationSyncService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DomicileVerificationSyncService(mockJobRepo as any, mockInad as any, mockDomicileEvents as any, mockAnprMassivo as any, newShutdown());
  });

  it('stop durante il giro: finisce il job in corso, non passa al successivo', async () => {
    const shutdown = newShutdown();
    service = new DomicileVerificationSyncService(mockJobRepo as any, mockInad as any, mockDomicileEvents as any, mockAnprMassivo as any, shutdown);
    const job = (id: string) => ({
      id, status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(),
      inadBatches: [{ id: `batch-${id}`, size: 1, done: false }], inadFetched: false, inadFoundMap: {},
      cfFisicoTotal: 1, pivaTotal: 0, appIoDone: true,
      registroImpreseTotal: 1, registroImpreseDone: 1,
      sourceCsv: 'cf\nRRANGL74M28R701D\n', hasHeaders: true, cfColumn: 'cf',
    });
    mockJobRepo.find.mockResolvedValue([job('job-1'), job('job-2')]);
    let drain: Promise<unknown> | undefined;
    mockInad.getBulkState.mockImplementation(async () => {
      drain = shutdown.drain(5000);
      return 'IN_ELABORAZIONE';
    });

    await service.handleCron();

    expect(await drain).toEqual({ forced: [] });
    expect(mockInad.getBulkState).toHaveBeenCalledTimes(1);
    expect(mockJobRepo.update).toHaveBeenCalledWith('job-1', expect.anything());
    expect(mockJobRepo.update).not.toHaveBeenCalledWith('job-2', expect.anything());
  });

  it('non finalizza se i batch INAD non sono ancora tutti pronti', async () => {
    mockJobRepo.find.mockResolvedValue([{
      id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(),
      inadBatches: [{ id: 'batch-1', size: 1, done: false }], inadFetched: false, inadFoundMap: {},
      cfFisicoTotal: 1, pivaTotal: 0, appIoDone: true,
      registroImpreseTotal: 1, registroImpreseDone: 1,
      sourceCsv: 'cf\nRRANGL74M28R701D\n', hasHeaders: true, cfColumn: 'cf',
    }]);
    mockInad.getBulkState.mockResolvedValue('IN_ELABORAZIONE');

    await service.handleCron();

    expect(mockJobRepo.update).toHaveBeenCalledWith('job-1', expect.objectContaining({
      inadBatches: [{ id: 'batch-1', size: 1, done: false }],
    }));
    expect(mockJobRepo.update).not.toHaveBeenCalledWith('job-1', expect.objectContaining({ status: DomicileVerificationJobStatus.DONE }));
  });

  it('quando INAD diventa pronto, fetcha una volta sola (mai riaccodare Registro Imprese: già in coda per intero dalla creazione)', async () => {
    mockJobRepo.find.mockResolvedValue([{
      id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(),
      inadBatches: [{ id: 'batch-1', size: 2, done: false }], inadFetched: false, inadFoundMap: {},
      cfFisicoTotal: 2, pivaTotal: 0, appIoDone: true,
      registroImpreseTotal: 2, registroImpreseDone: 0,
      sourceCsv: 'cf\nRRANGL74M28R701D\nVRDLGI80A01H501E\n', hasHeaders: true, cfColumn: 'cf',
    }]);
    mockInad.getBulkState.mockResolvedValue('DISPONIBILE');
    mockInad.getBulkResult.mockResolvedValue([
      { codiceFiscale: 'RRANGL74M28R701D', since: '2020', digitalAddress: [{ digitalAddress: 'trovato@pec.it', usageInfo: { motivation: 'x', dateEndValidity: '' } }] },
    ]);

    await service.handleCron();

    expect(mockInad.getBulkResult).toHaveBeenCalledTimes(1);
    const call = mockJobRepo.update.mock.calls.find(([, patch]: any) => patch.inadFetched === true);
    expect(call).toBeDefined();
    expect(call![1].inadFoundMap).toEqual({ RRANGL74M28R701D: 'trovato@pec.it' });
    // Registro Imprese ancora 0/2: il job resta PROCESSING, non completa in questo tick
    expect(mockJobRepo.update).not.toHaveBeenCalledWith('job-1', expect.objectContaining({ status: DomicileVerificationJobStatus.DONE }));
  });

  it('non ri-fetcha INAD se già fatto (inadFetched già true)', async () => {
    mockJobRepo.find.mockResolvedValue([{
      id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(),
      inadBatches: [{ id: 'batch-1', size: 1, done: true }], inadFetched: true, inadFoundMap: { RRANGL74M28R701D: 'x@pec.it' },
      cfFisicoTotal: 1, pivaTotal: 0, appIoDone: true,
      registroImpreseTotal: 0, registroImpreseDone: 0,
      appIoResults: {}, registroImpreseResults: {},
      sourceCsv: 'cf\nRRANGL74M28R701D\n', hasHeaders: true, cfColumn: 'cf',
    }]);

    await service.handleCron();

    expect(mockInad.getBulkResult).not.toHaveBeenCalled();
    // tutte le fonti già pronte: il job completa comunque in questo stesso tick, solo senza rifare il fetch
    const call = mockJobRepo.update.mock.calls.find(([, patch]: any) => patch.status === DomicileVerificationJobStatus.DONE);
    expect(call).toBeDefined();
  });

  it('non finalizza se App IO non ha ancora finito (cfFisicoTotal > 0, appIoDone false)', async () => {
    mockJobRepo.find.mockResolvedValue([{
      id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(),
      inadBatches: [], inadFetched: true, inadFoundMap: {},
      cfFisicoTotal: 1, pivaTotal: 0, appIoDone: false,
      registroImpreseTotal: 0, registroImpreseDone: 0,
      sourceCsv: 'cf\nRRANGL74M28R701D\n', hasHeaders: true, cfColumn: 'cf',
    }]);

    await service.handleCron();

    expect(mockJobRepo.update).not.toHaveBeenCalledWith('job-1', expect.objectContaining({ status: DomicileVerificationJobStatus.DONE }));
    expect(mockJobRepo.update).not.toHaveBeenCalledWith('job-1', expect.objectContaining({ status: DomicileVerificationJobStatus.FAILED }));
  });

  it('non finalizza se Registro Imprese non ha ancora finito (registroImpreseDone < registroImpreseTotal)', async () => {
    mockJobRepo.find.mockResolvedValue([{
      id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(),
      inadBatches: [], inadFetched: true, inadFoundMap: {},
      cfFisicoTotal: 0, pivaTotal: 1, appIoDone: true,
      registroImpreseTotal: 1, registroImpreseDone: 0,
      sourceCsv: 'cf\n12345678903\n', hasHeaders: true, cfColumn: 'cf',
    }]);

    await service.handleCron();

    expect(mockJobRepo.update).not.toHaveBeenCalledWith('job-1', expect.objectContaining({ status: DomicileVerificationJobStatus.DONE }));
  });

  it('finalizza (DONE) quando INAD+App IO+Registro Imprese sono tutti completi, costruendo i 5 CSV', async () => {
    mockJobRepo.find.mockResolvedValue([{
      id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(),
      inadBatches: [], inadFetched: true, inadFoundMap: { RRANGL74M28R701D: 'inad@pec.it' },
      cfFisicoTotal: 1, pivaTotal: 1, appIoDone: true,
      registroImpreseTotal: 2, registroImpreseDone: 2,
      registroImpreseResults: { '12345678903': 'registro@pec.it', RRANGL74M28R701D: null },
      appIoResults: {},
      sourceCsv: 'cf\nRRANGL74M28R701D\n12345678903\n', hasHeaders: true, cfColumn: 'cf',
    }]);

    await service.handleCron();

    const call = mockJobRepo.update.mock.calls.find(([, patch]: any) => patch.status === DomicileVerificationJobStatus.DONE);
    expect(call).toBeDefined();
    const patch = call![1];
    expect(patch.resultAggregatoCsv).toContain('inad@pec.it');
    expect(patch.resultAggregatoCsv).toContain('registro@pec.it');
    expect(patch.resultInadCsv).toContain('inad@pec.it');
    expect(patch.resultRegistroImpreseCsv).toContain('registro@pec.it');
    expect(patch.completedAt).toBeInstanceOf(Date);
  });

  it('non marca FAILED un job bloccato da 30h (sotto la soglia estesa a 48h)', async () => {
    mockJobRepo.find.mockResolvedValue([{
      id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(Date.now() - 30 * 3600 * 1000),
      inadBatches: [{ id: 'batch-1', size: 1, done: false }], inadFetched: false, inadFoundMap: {},
      cfFisicoTotal: 1, pivaTotal: 0, appIoDone: false,
      registroImpreseTotal: 1, registroImpreseDone: 0,
      sourceCsv: 'cf\nRRANGL74M28R701D\n', hasHeaders: true, cfColumn: 'cf',
    }]);
    mockInad.getBulkState.mockResolvedValue('IN_ELABORAZIONE');

    await service.handleCron();

    expect(mockJobRepo.update).not.toHaveBeenCalledWith('job-1', expect.objectContaining({ status: DomicileVerificationJobStatus.FAILED }));
  });

  it('marca FAILED un job bloccato in PROCESSING da più di 48h', async () => {
    mockJobRepo.find.mockResolvedValue([{
      id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(Date.now() - 49 * 3600 * 1000),
      inadBatches: [{ id: 'batch-1', size: 1, done: false }], inadFetched: false, inadFoundMap: {},
      cfFisicoTotal: 1, pivaTotal: 0, appIoDone: false,
      registroImpreseTotal: 1, registroImpreseDone: 0,
      sourceCsv: 'cf\nRRANGL74M28R701D\n', hasHeaders: true, cfColumn: 'cf',
    }]);
    mockInad.getBulkState.mockResolvedValue('IN_ELABORAZIONE');

    await service.handleCron();

    const call = mockJobRepo.update.mock.calls.find(([, patch]: any) => patch.status === DomicileVerificationJobStatus.FAILED);
    expect(call).toBeDefined();
    expect(call![1].errorMessage).toContain('48');
  });

  it('quota INAD esaurita (401) su getBulkState: mai FAILED, anche oltre 48h — resta PROCESSING, ritenta al prossimo tick', async () => {
    mockJobRepo.find.mockResolvedValue([{
      id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(Date.now() - 49 * 3600 * 1000),
      inadBatches: [{ id: 'batch-1', size: 1, done: false }], inadFetched: false, inadFoundMap: {},
      cfFisicoTotal: 1, pivaTotal: 0, appIoDone: true,
      registroImpreseTotal: 0, registroImpreseDone: 0,
      sourceCsv: 'cf\nRRANGL74M28R701D\n', hasHeaders: true, cfColumn: 'cf',
    }]);
    mockInad.getBulkState.mockRejectedValue(new InadQuotaExceededError('quota esaurita'));

    await service.handleCron();

    expect(mockJobRepo.update).not.toHaveBeenCalledWith('job-1', expect.objectContaining({ status: DomicileVerificationJobStatus.FAILED }));
    expect(mockJobRepo.update).not.toHaveBeenCalledWith('job-1', expect.objectContaining({ status: DomicileVerificationJobStatus.DONE }));
  });

  it('quota INAD esaurita (401) su getBulkResult: batch resta non-done, mai FAILED', async () => {
    mockJobRepo.find.mockResolvedValue([{
      id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(),
      inadBatches: [{ id: 'batch-1', size: 1, done: false }], inadFetched: false, inadFoundMap: {},
      cfFisicoTotal: 1, pivaTotal: 0, appIoDone: true,
      registroImpreseTotal: 0, registroImpreseDone: 0,
      sourceCsv: 'cf\nRRANGL74M28R701D\n', hasHeaders: true, cfColumn: 'cf',
    }]);
    mockInad.getBulkState.mockResolvedValue('DISPONIBILE');
    mockInad.getBulkResult.mockRejectedValue(new InadQuotaExceededError('quota esaurita'));

    await service.handleCron();

    expect(mockJobRepo.update).not.toHaveBeenCalledWith('job-1', expect.objectContaining({ status: DomicileVerificationJobStatus.FAILED }));
    expect(mockJobRepo.update).not.toHaveBeenCalledWith('job-1', expect.objectContaining({ status: DomicileVerificationJobStatus.DONE }));
  });

  it('un errore imprevisto durante il sync marca il job FAILED (mai un job bloccato senza spiegazione)', async () => {
    mockJobRepo.find.mockResolvedValue([{
      id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(),
      inadBatches: [{ id: 'batch-1', size: 1, done: false }], inadFetched: false, inadFoundMap: {},
      cfFisicoTotal: 1, pivaTotal: 0, appIoDone: true,
      registroImpreseTotal: 0, registroImpreseDone: 0,
      sourceCsv: 'cf\nRRANGL74M28R701D\n', hasHeaders: true, cfColumn: 'cf',
    }]);
    mockInad.getBulkState.mockRejectedValue(new Error('INAD giù'));

    await service.handleCron();

    const call = mockJobRepo.update.mock.calls.find(([, patch]: any) => patch.status === DomicileVerificationJobStatus.FAILED);
    expect(call).toBeDefined();
    expect(call![1].errorMessage).toContain('INAD giù');
  });
});

describe('DomicileVerificationSyncService — trigger on-demand (evento App IO/Registro Imprese)', () => {
  it('il costruttore si sottoscrive all\'evento e richiama checkJobById col jobId ricevuto', () => {
    const service = new DomicileVerificationSyncService(mockJobRepo as any, mockInad as any, mockDomicileEvents as any, mockAnprMassivo as any, newShutdown());
    const spy = jest.spyOn(service, 'checkJobById').mockResolvedValue(undefined);

    expect(mockDomicileEvents.onJobProgress).toHaveBeenCalledTimes(1);
    const listener = mockDomicileEvents.onJobProgress.mock.calls[0][0];
    listener('job-1');

    expect(spy).toHaveBeenCalledWith('job-1');
  });

  describe('checkJobById', () => {
    let service: DomicileVerificationSyncService;

    beforeEach(() => {
      jest.clearAllMocks();
      service = new DomicileVerificationSyncService(mockJobRepo as any, mockInad as any, mockDomicileEvents as any, mockAnprMassivo as any, newShutdown());
    });

    it('ignora un job non trovato', async () => {
      mockJobRepo.findOneBy.mockResolvedValue(null);
      await service.checkJobById('job-x');
      expect(mockJobRepo.update).not.toHaveBeenCalled();
    });

    it('ignora un job non più PROCESSING (già DONE/FAILED)', async () => {
      mockJobRepo.findOneBy.mockResolvedValue({ id: 'job-1', status: DomicileVerificationJobStatus.DONE });
      await service.checkJobById('job-1');
      expect(mockJobRepo.update).not.toHaveBeenCalled();
    });

    it('sincronizza un job PROCESSING (stessa logica di handleCron)', async () => {
      mockJobRepo.findOneBy.mockResolvedValue({
        id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(),
        inadBatches: [], inadFetched: true, inadFoundMap: {},
        cfFisicoTotal: 0, pivaTotal: 1, appIoDone: true,
        registroImpreseTotal: 1, registroImpreseDone: 1,
        registroImpreseResults: { '12345678903': 'acme@pec.it' }, appIoResults: {},
        sourceCsv: 'cf\n12345678903\n', hasHeaders: true, cfColumn: 'cf',
      });

      await service.checkJobById('job-1');

      const call = mockJobRepo.update.mock.calls.find(([, patch]: any) => patch.status === DomicileVerificationJobStatus.DONE);
      expect(call).toBeDefined();
    });
  });
});

describe('DomicileVerificationSyncService — elaborazioni massive ANPR', () => {
  let service: DomicileVerificationSyncService;
  const readyJob = (over: Record<string, unknown>) => ({
    id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING, createdAt: new Date(), createdBy: 'op',
    inadBatches: [], inadFetched: true, inadFoundMap: {},
    cfFisicoTotal: 2, pivaTotal: 0, appIoDone: true, appIoResults: {},
    registroImpreseTotal: 0, registroImpreseDone: 0, registroImpreseResults: {},
    sourceCsv: 'cf\nRRANGL74M28R701D\nVRDLGI80A01H501E\n', hasHeaders: true, cfColumn: 'cf',
    anprResults: {}, anprVitaResults: {},
    ...over,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DomicileVerificationSyncService(mockJobRepo as any, mockInad as any, mockDomicileEvents as any, mockAnprMassivo as any, newShutdown());
  });

  it('esito non pronto: job resta PROCESSING, ultima risposta salvata per la diagnosi', async () => {
    mockJobRepo.find.mockResolvedValue([readyJob({ anprRequests: [{ kind: 'id', id: '9', cfs: ['RRANGL74M28R701D'], done: false }] })]);
    mockAnprMassivo.download.mockResolvedValue({ ready: false, detail: 'HTTP 404: in lavorazione' });

    await service.handleCron();

    expect(mockAnprMassivo.download).toHaveBeenCalledWith('id', '9', 'op');
    const patch = mockJobRepo.update.mock.calls[0][1];
    expect(patch.status).toBeUndefined();
    expect(patch.anprRequests[0]).toMatchObject({ done: false, lastResponse: 'HTTP 404: in lavorazione' });
  });

  it('download riprovato al massimo ogni 10 minuti', async () => {
    mockJobRepo.find.mockResolvedValue([readyJob({
      anprRequests: [{ kind: 'id', id: '9', cfs: ['RRANGL74M28R701D'], done: false, lastPolledAt: new Date().toISOString() }],
    })]);

    await service.handleCron();

    expect(mockAnprMassivo.download).not.toHaveBeenCalled();
  });

  it('C007 pronto: deceduto e non presente nel report, job DONE', async () => {
    mockJobRepo.find.mockResolvedValue([readyJob({
      anprRequests: [{ kind: 'vita', id: '5', cfs: ['RRANGL74M28R701D', 'VRDLGI80A01H501E'], done: false }],
    })]);
    mockAnprMassivo.download.mockResolvedValue({ ready: true, esiti: new Map([['RRANGL74M28R701D', { esistenzaInVita: 'N' }]]), entries: 1 });

    await service.handleCron();

    const call = mockJobRepo.update.mock.calls.find(([, patch]: any) => patch.status === DomicileVerificationJobStatus.DONE);
    expect(call![1].anprVitaResults).toEqual({ RRANGL74M28R701D: 'N', VRDLGI80A01H501E: null });
    expect(call![1].resultAggregatoCsv).toContain('RRANGL74M28R701D,,,soggetto deceduto (ANPR)');
    expect(call![1].resultAggregatoCsv).toContain('VRDLGI80A01H501E,,,codice fiscale non presente in ANPR');
  });

  it('esito senza alcun CF riconosciuto: "verifica ANPR non riuscita", mai "non presente"', async () => {
    mockJobRepo.find.mockResolvedValue([readyJob({
      anprRequests: [{ kind: 'vita', id: '5', cfs: ['RRANGL74M28R701D', 'VRDLGI80A01H501E'], done: false }],
    })]);
    mockAnprMassivo.download.mockResolvedValue({ ready: true, esiti: new Map(), entries: 0 });

    await service.handleCron();

    const call = mockJobRepo.update.mock.calls.find(([, patch]: any) => patch.status === DomicileVerificationJobStatus.DONE);
    expect(call![1].anprVitaResults).toEqual({});
    expect(call![1].anprRequests[0]).toMatchObject({ done: true, failed: expect.stringContaining('senza alcun CF riconosciuto') });
    expect(call![1].resultAggregatoCsv).toContain('RRANGL74M28R701D,,,verifica ANPR non riuscita');
    expect(call![1].resultAggregatoCsv).not.toContain('non presente in ANPR');
  });

  it('errore ANPR non fa fallire il job', async () => {
    mockJobRepo.find.mockResolvedValue([readyJob({ anprRequests: [{ kind: 'id', id: '9', cfs: ['RRANGL74M28R701D'], done: false }] })]);
    mockAnprMassivo.download.mockRejectedValue(new Error('HTTP 401'));

    await service.handleCron();

    expect(mockJobRepo.update.mock.calls.some(([, patch]: any) => patch.status === DomicileVerificationJobStatus.FAILED)).toBe(false);
  });

  it('con ANPR pendente la soglia di stallo è 96h, non 48h', async () => {
    const old = (h: number) => new Date(Date.now() - h * 3_600_000);
    mockAnprMassivo.download.mockResolvedValue({ ready: false, detail: 'HTTP 404' });
    mockJobRepo.find.mockResolvedValue([readyJob({ createdAt: old(60), anprRequests: [{ kind: 'id', id: '9', cfs: ['RRANGL74M28R701D'], done: false }] })]);
    await service.handleCron();
    const failed = () => mockJobRepo.update.mock.calls.some(([, patch]: any) => patch.status === DomicileVerificationJobStatus.FAILED);
    expect(failed()).toBe(false);

    mockJobRepo.find.mockResolvedValue([readyJob({ createdAt: old(97), anprRequests: [{ kind: 'id', id: '9', cfs: ['RRANGL74M28R701D'], done: false }] })]);
    await service.handleCron();
    expect(failed()).toBe(true);
  });

  it('scritture finali condizionate a PROCESSING: un annullamento concorrente non viene sovrascritto da DONE', async () => {
    mockJobRepo.find.mockResolvedValue([readyJob({ anprRequests: [] })]);

    await service.handleCron();

    const call = mockJobRepo.update.mock.calls.find(([, patch]: any) => patch.status === DomicileVerificationJobStatus.DONE);
    expect(call![0]).toEqual({ id: 'job-1', status: DomicileVerificationJobStatus.PROCESSING });
  });
});
