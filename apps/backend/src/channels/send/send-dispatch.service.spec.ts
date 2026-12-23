import { vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SendDispatchService } from './send-dispatch.service.js';
import { NotificationAttempt, AttemptStatus } from '../../entities/notification-attempt.entity.js';
import { Campaign } from '../../entities/campaign.entity.js';
import { Recipient, RecipientStatus } from '../../entities/recipient.entity.js';
import { AppSettingsService } from '../../settings/app-settings.service.js';
import { PdndAuthService } from '../../pdnd/pdnd-auth.service.js';
import { AttachmentService } from '../../attachments/attachment.service.js';
import { SendAttachmentUploadService } from './send-attachment-upload.service.js';
import { CampaignCompletionService } from '../../campaigns/campaign-completion.service.js';
import { ShutdownService } from '../../shutdown/shutdown.service.js';

const mockFetch = jest.fn();
global.fetch = mockFetch as unknown as typeof fetch;

const settingsValues: Record<string, unknown> = {
  'send.environment': 'collaudo',
  'send.test.baseUrl': 'https://send.test',
  'send.test.apiKey': 'apikey-abc',
  'send.test.purposeId': 'purpose-test',
  'send.senderTaxId': '01234567890',
  'brand.name': 'Comune di Prova',
};

describe('SendDispatchService', () => {
  let service: SendDispatchService;
  let shutdown: ShutdownService;
  const mockQb = {
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getRawMany: jest.fn(),
  };
  const mockAttemptRepo = {
    createQueryBuilder: jest.fn(() => mockQb),
    find: jest.fn(),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    exists: jest.fn().mockResolvedValue(true),
  };
  const mockRecipientRepo = { update: jest.fn().mockResolvedValue(undefined) };
  const mockCampaignRepo = { increment: jest.fn().mockResolvedValue(undefined) };
  const mockSettings = { get: jest.fn(async (key: string) => settingsValues[key]) };
  const mockPdndAuth = { getVoucher: jest.fn(async () => 'voucher-abc') };
  const mockAttachments = { generatePdfBuffer: jest.fn(async () => Buffer.from('%PDF-1.4 test')) };
  const mockUpload = { preloadAndUpload: jest.fn(async (_b: string, _ak: string, _v: string, _buf: Buffer, _ct: string, idx: string) => ({ key: `key-${idx}`, versionToken: `vt-${idx}`, sha256Base64: 'abc123==' })) };
  const mockCompletion = { checkAndComplete: jest.fn().mockResolvedValue(undefined) };

  function makeAttempt(overrides: Partial<NotificationAttempt> = {}): NotificationAttempt {
    return {
      id: 'att-1',
      protocolNumber: 111,
      protocolYear: 2026,
      recipient: {
        id: 'r1',
        codiceFiscale: 'RSSMRA85M01H501Z',
        fullName: 'Mario Rossi',
        extraData: {},
        campaign: {
          id: 'camp-1',
          name: 'TARI',
          retentionDays: null,
          channelConfig: { subject: 'Avviso TARI 2026', taxonomyCode: '010101P', physicalCommunicationType: 'AR_REGISTERED_LETTER' },
        } as unknown as Campaign,
      } as unknown as Recipient,
      ...overrides,
    } as NotificationAttempt;
  }

  function mockBatch(attempts: NotificationAttempt[]): void {
    mockQb.getRawMany.mockResolvedValueOnce(attempts.map((a) => ({ id: a.id })));
    mockAttemptRepo.find.mockResolvedValueOnce(attempts);
  }

  beforeEach(async () => {
    jest.clearAllMocks();
    mockAttemptRepo.createQueryBuilder.mockReturnValue(mockQb);
    // jest.clearAllMocks() non ripristina le implementazioni (solo call/istanze):
    // un test precedente puo' sovrascrivere update() con mockResolvedValue({ affected: 0 })
    // in modo persistente (non ...Once) — repristinare qui il default affinche' i test
    // successivi non lo ereditino silenziosamente.
    mockAttemptRepo.update.mockResolvedValue({ affected: 1 });
    mockAttemptRepo.exists.mockResolvedValue(true);
    mockFetch.mockResolvedValue({ ok: true, status: 202, json: () => Promise.resolve({ notificationRequestId: 'req-001' }) });
    settingsValues['retention.maxDays'] = 90;
    shutdown = new ShutdownService({ getProviders: () => [] } as any, { getCronJobs: () => new Map() } as any);
    const module = await Test.createTestingModule({
      providers: [
        SendDispatchService,
        { provide: getRepositoryToken(NotificationAttempt), useValue: mockAttemptRepo },
        { provide: getRepositoryToken(Recipient), useValue: mockRecipientRepo },
        { provide: getRepositoryToken(Campaign), useValue: mockCampaignRepo },
        { provide: AppSettingsService, useValue: mockSettings },
        { provide: PdndAuthService, useValue: mockPdndAuth },
        { provide: AttachmentService, useValue: mockAttachments },
        { provide: SendAttachmentUploadService, useValue: mockUpload },
        { provide: CampaignCompletionService, useValue: mockCompletion },
        { provide: ShutdownService, useValue: shutdown },
      ],
    }).compile();
    service = module.get(SendDispatchService);
  });

  it('interroga attempt SEND protocollati non ancora inviati', async () => {
    mockQb.getRawMany.mockResolvedValueOnce([]);
    await service.handleCron();
    expect(mockQb.where).toHaveBeenCalledWith('attempt.channel_type = :ch', { ch: 'SEND' });
    expect(mockQb.andWhere).toHaveBeenCalledWith('attempt.status = :status', { status: AttemptStatus.QUEUED });
    expect(mockQb.andWhere).toHaveBeenCalledWith('attempt.protocolled_at IS NOT NULL');
    expect(mockQb.andWhere).toHaveBeenCalledWith("attempt.response_payload ->> 'notificationRequestId' IS NULL");
    expect(mockAttemptRepo.find).not.toHaveBeenCalled();
  });

  it('invia a PN, marca SUCCESS e incrementa sentCount', async () => {
    mockBatch([makeAttempt()]);

    await service.handleCron();

    expect(mockAttemptRepo.find).toHaveBeenCalledWith(expect.objectContaining({
      relations: { recipient: { campaign: true } },
    }));

    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    expect(sendCall).toBeDefined();
    expect(sendCall![1].headers).toEqual(expect.objectContaining({
      'x-api-key': 'apikey-abc',
      Authorization: 'Bearer voucher-abc',
    }));
    const payload = JSON.parse(sendCall![1].body as string);
    expect(payload.paProtocolNumber).toBe('111/2026');
    expect(payload.idempotenceToken).toBe('att-1');

    expect(mockAttemptRepo.update).toHaveBeenCalledWith(
      { id: 'att-1', status: AttemptStatus.QUEUED },
      expect.objectContaining({
        status: AttemptStatus.SUCCESS,
        responsePayload: expect.objectContaining({ notificationRequestId: 'req-001' }),
      }),
    );
    expect(mockRecipientRepo.update).toHaveBeenCalledWith('r1', expect.objectContaining({ status: RecipientStatus.SENT }));
    expect(mockCampaignRepo.increment).toHaveBeenCalledWith({ id: 'camp-1' }, 'sentCount', 1);
  });

  it('stop durante un invio: l\'esito viene scritto prima che lo stop finisca, gli attempt successivi restano in coda', async () => {
    mockBatch([makeAttempt(), makeAttempt({ id: 'att-2' })]);
    let answer!: (r: unknown) => void;
    mockFetch.mockReturnValue(new Promise((r) => { answer = r; }));
    const events: string[] = [];
    mockAttemptRepo.update.mockImplementation(async (_where: unknown, data: { status?: AttemptStatus }) => {
      if (data.status === AttemptStatus.SUCCESS) events.push('success');
      return { affected: 1 };
    });

    const tick = service.handleCron();
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    const drain = shutdown.drain(5000).then((r) => { events.push('drained'); return r; });
    answer({ ok: true, status: 202, json: () => Promise.resolve({ notificationRequestId: 'req-001' }) });

    expect(await drain).toEqual({ forced: [] });
    await tick;
    expect(events).toEqual(['success', 'drained']);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockAttemptRepo.update).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'att-2' }), expect.anything());
  });

  it('dopo lo stop un giro non legge nemmeno i candidati', async () => {
    await shutdown.drain(1000);
    await service.handleCron();
    expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('marca FAILED e incrementa failedCount se PN risponde errore', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 400, text: () => Promise.resolve('{"errors":["bad"]}') });
    mockBatch([makeAttempt()]);

    await service.handleCron();

    expect(mockAttemptRepo.update).toHaveBeenCalledWith(
      { id: 'att-1', status: AttemptStatus.QUEUED },
      expect.objectContaining({ status: AttemptStatus.FAILED }),
    );
    expect(mockRecipientRepo.update).toHaveBeenCalledWith('r1', expect.objectContaining({ status: RecipientStatus.FAILED }));
    expect(mockCampaignRepo.increment).toHaveBeenCalledWith({ id: 'camp-1' }, 'failedCount', 1);
  });

  it('non aggiorna recipient/campaign se l\'attempt non è più QUEUED (cancellato durante l\'invio)', async () => {
    // Ogni update() guardato su status=QUEUED riporta 0 righe toccate: sia la
    // scrittura durevole intermedia (post-upload) sia quella finale (markSuccess)
    // devono rispettare la cancellazione avvenuta nel frattempo.
    mockAttemptRepo.update.mockResolvedValue({ affected: 0 });
    mockBatch([makeAttempt()]);

    await service.handleCron();

    expect(mockRecipientRepo.update).not.toHaveBeenCalled();
    expect(mockCampaignRepo.increment).not.toHaveBeenCalled();
  });

  it('attempt annullato durante gli upload: nessun POST a PN, nessun esito', async () => {
    mockAttemptRepo.exists.mockResolvedValue(false);
    mockBatch([makeAttempt()]);

    await service.handleCron();

    expect(mockFetch.mock.calls.some(([url]) => String(url).includes('/delivery/v2.6/requests'))).toBe(false);
    expect(mockAttemptRepo.exists).toHaveBeenCalledWith({ where: { id: 'att-1', status: AttemptStatus.QUEUED } });
    expect(mockRecipientRepo.update).not.toHaveBeenCalled();
    expect(mockCampaignRepo.increment).not.toHaveBeenCalled();
  });

  it('scrive uploadedDocuments su DB subito dopo ogni upload riuscito (scrittura durevole)', async () => {
    mockBatch([makeAttempt()]);

    await service.handleCron();

    expect(mockAttemptRepo.update).toHaveBeenCalledWith(
      { id: 'att-1', status: AttemptStatus.QUEUED },
      { uploadedDocuments: [{ docIdx: 0, key: 'key-doc-0', versionToken: 'vt-doc-0', sha256Base64: 'abc123==' }] },
    );
  });

  it('riusa un documento già caricato (uploadedDocuments ereditato da un retry) invece di ricaricarlo', async () => {
    const attempt = makeAttempt({
      uploadedDocuments: [{ docIdx: 0, key: 'key-old', versionToken: 'vt-old', sha256Base64: 'sha-old==' }],
    });
    mockBatch([attempt]);

    await service.handleCron();

    expect(mockUpload.preloadAndUpload).not.toHaveBeenCalled();
    expect(mockAttachments.generatePdfBuffer).not.toHaveBeenCalled();
    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    const payload = JSON.parse(sendCall![1].body as string);
    expect(payload.documents).toEqual([{
      ref: { key: 'key-old', versionToken: 'vt-old' },
      title: 'Avviso TARI 2026',
      digests: { sha256: 'sha-old==' },
      contentType: 'application/pdf',
      docIdx: '0',
    }]);
  });

  it('include payments nel destinatario se paymentConfig risolve dati validi', async () => {
    const attempt = makeAttempt({
      recipient: {
        id: 'r1',
        codiceFiscale: 'RSSMRA85M01H501Z',
        fullName: 'Mario Rossi',
        extraData: { importo: '50', avviso: '999888777', cf_ente: '00223344556' },
        campaign: {
          id: 'camp-1',
          name: 'TARI',
          retentionDays: null,
          channelConfig: {
            subject: 'Avviso',
            taxonomyCode: '010101P',
            paymentConfig: { enabled: true, amountColumn: 'importo', amountType: 'euro', noticeNumberColumn: 'avviso', payeeFiscalCodeType: 'column', payeeFiscalCodeColumn: 'cf_ente' },
          },
        } as unknown as Campaign,
      } as unknown as Recipient,
    });
    mockBatch([attempt]);

    await service.handleCron();

    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    const payload = JSON.parse(sendCall![1].body as string);
    // FLAT_RATE: PN rifiuta applyCost=true ("applyCostFlg must not be valorized for any payment").
    expect(payload.notificationFeePolicy).toBe('FLAT_RATE');
    expect(payload.recipients[0].payments).toEqual([
      { pagoPa: { noticeCode: '999888777', creditorTaxId: '00223344556', applyCost: false } },
    ]);
  });

  it('include physicalAddress nel destinatario se physicalAddressConfig risolve dati validi', async () => {
    const attempt = makeAttempt({
      recipient: {
        id: 'r1',
        codiceFiscale: 'RSSMRA85M01H501Z',
        fullName: 'Mario Rossi',
        extraData: { indirizzo: 'Via Roma 1', comune: 'Comuneesempio', cap: '00000', prov: 'XX' },
        campaign: {
          id: 'camp-1',
          name: 'TARI',
          retentionDays: null,
          channelConfig: {
            subject: 'Avviso',
            taxonomyCode: '010101P',
            physicalAddressConfig: { enabled: true, addressColumn: 'indirizzo', municipalityColumn: 'comune', zipColumn: 'cap', provinceColumn: 'prov' },
          },
        } as unknown as Campaign,
      } as unknown as Recipient,
    });
    mockBatch([attempt]);

    await service.handleCron();

    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    const payload = JSON.parse(sendCall![1].body as string);
    expect(payload.recipients[0].physicalAddress).toEqual({
      address: 'Via Roma 1',
      municipality: 'Comuneesempio',
      zip: '00000',
      province: 'XX',
    });
  });

  it('include group nel payload se configurato per l\'ambiente (account PN multi-gruppo)', async () => {
    settingsValues['send.test.group'] = 'gruppo-tributi';
    mockBatch([makeAttempt()]);

    await service.handleCron();

    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    const payload = JSON.parse(sendCall![1].body as string);
    expect(payload.group).toBe('gruppo-tributi');
  });

  it('omette group dal payload se non configurato', async () => {
    delete settingsValues['send.test.group'];
    mockBatch([makeAttempt()]);

    await service.handleCron();

    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    const payload = JSON.parse(sendCall![1].body as string);
    expect(payload.group).toBeUndefined();
  });

  it('chiama CampaignCompletionService dopo un invio riuscito', async () => {
    mockBatch([makeAttempt()]);

    await service.handleCron();

    expect(mockCompletion.checkAndComplete).toHaveBeenCalledWith('camp-1');
  });

  it('chiama CampaignCompletionService anche quando l\'invio a PN fallisce', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500, text: async () => 'errore' });
    mockBatch([makeAttempt()]);

    await service.handleCron();

    expect(mockCompletion.checkAndComplete).toHaveBeenCalledWith('camp-1');
  });

  it('oggetto oltre 134 caratteri: FAILED con motivo leggibile, nessun upload né chiamata a PN', async () => {
    const attempt = makeAttempt();
    (attempt.recipient as any).campaign.channelConfig.subject = 'x'.repeat(135);
    mockBatch([attempt]);

    await service.handleCron();

    expect(mockUpload.preloadAndUpload).not.toHaveBeenCalled();
    expect(mockFetch.mock.calls.some(([url]) => url === 'https://send.test/delivery/v2.6/requests')).toBe(false);
    expect(mockAttemptRepo.update).toHaveBeenCalledWith(
      { id: 'att-1', status: AttemptStatus.QUEUED },
      expect.objectContaining({ status: AttemptStatus.FAILED, errorMessage: expect.stringContaining('135 caratteri') }),
    );
  });

  it('oggetto di esattamente 134 caratteri: inviato', async () => {
    const attempt = makeAttempt();
    (attempt.recipient as any).campaign.channelConfig.subject = 'x'.repeat(134);
    mockBatch([attempt]);

    await service.handleCron();

    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    expect(JSON.parse(sendCall![1].body).subject).toHaveLength(134);
  });

  it('usa l\'oggetto per-destinatario quando csvMapping.subject è configurato', async () => {
    const attempt = makeAttempt();
    (attempt.recipient as any).campaign.channelConfig.csvMapping = { subject: 'oggetto_custom' };
    (attempt.recipient as any).extraData = { oggetto_custom: 'Oggetto specifico per Mario' };
    mockBatch([attempt]);

    await service.handleCron();

    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    const body = JSON.parse(sendCall![1].body);
    expect(body.subject).toBe('Oggetto specifico per Mario');
    expect(body.documents[0].title).toBe('Oggetto specifico per Mario');
  });

  it('applica abbreviazioni e tronca denomination a 88 char se il nome originale è troppo lungo', async () => {
    settingsValues['notifiche.denominazioneAbbreviations'] = JSON.stringify([
      { pattern: 'IMPERSONALMENTE E COLLETTIVAMENTE AGLI EREDI DI', replacement: 'EREDI DI' },
    ]);
    // Nome costruito apposta per superare 88 char PRIMA dell'abbreviazione (altrimenti
    // splitDenominazione non abbrevia affatto un nome che già rientra nel limite — vedi
    // gotcha "abbrevia solo se il nome eccede il limite" in denominazione.util.ts).
    const nomeLunghissimo =
      'IMPERSONALMENTE E COLLETTIVAMENTE AGLI EREDI DI ERASMO ALESSANDRO BUONGIORNO DELLA TORRE PALLADIO MONTESILVANO PESCARA ABRUZZO';
    const attempt = makeAttempt({
      recipient: {
        id: 'r1',
        codiceFiscale: 'RSSMRA85M01H501Z',
        fullName: nomeLunghissimo,
        extraData: {},
        campaign: {
          id: 'camp-1',
          name: 'TARI',
          retentionDays: null,
          channelConfig: { subject: 'Avviso TARI 2026', taxonomyCode: '010101P', physicalCommunicationType: 'AR_REGISTERED_LETTER' },
        } as unknown as Campaign,
      } as unknown as Recipient,
    });
    mockBatch([attempt]);

    await service.handleCron();

    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    const body = JSON.parse(sendCall![1].body as string);
    expect(body.recipients[0].denomination.startsWith('EREDI DI')).toBe(true);
    expect(body.recipients[0].denomination.length).toBeLessThanOrEqual(88);
  });

  it('non applica abbreviazioni se il nome rientra già nel limite di 88 char', async () => {
    settingsValues['notifiche.denominazioneAbbreviations'] = JSON.stringify([
      { pattern: 'IMPERSONALMENTE E COLLETTIVAMENTE AGLI EREDI DI', replacement: 'EREDI DI' },
    ]);
    const nomeCorto = 'IMPERSONALMENTE E COLLETTIVAMENTE AGLI EREDI DI ERASMO ALESSANDRO';
    const attempt = makeAttempt({
      recipient: {
        id: 'r1',
        codiceFiscale: 'RSSMRA85M01H501Z',
        fullName: nomeCorto,
        extraData: {},
        campaign: {
          id: 'camp-1',
          name: 'TARI',
          retentionDays: null,
          channelConfig: { subject: 'Avviso TARI 2026', taxonomyCode: '010101P', physicalCommunicationType: 'AR_REGISTERED_LETTER' },
        } as unknown as Campaign,
      } as unknown as Recipient,
    });
    mockBatch([attempt]);

    await service.handleCron();

    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    const body = JSON.parse(sendCall![1].body as string);
    expect(body.recipients[0].denomination).toBe(nomeCorto);
  });

  it('usa recipientType PG quando il codice fiscale del destinatario è una Partita IVA', async () => {
    const attempt = makeAttempt({
      recipient: {
        id: 'r1',
        codiceFiscale: '01234567890',
        fullName: 'ACME SRL',
        extraData: {},
        campaign: {
          id: 'camp-1',
          name: 'TARI',
          retentionDays: null,
          channelConfig: { subject: 'Avviso', taxonomyCode: '010101N' },
        } as unknown as Campaign,
      } as unknown as Recipient,
    });
    mockBatch([attempt]);

    await service.handleCron();

    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    const payload = JSON.parse(sendCall![1].body as string);
    expect(payload.recipients[0].recipientType).toBe('PG');
    expect(payload.recipients[0].taxId).toBe('01234567890');
  });

  it('usa recipientType PF per un codice fiscale di persona fisica', async () => {
    mockBatch([makeAttempt()]);
    await service.handleCron();
    const sendCall = mockFetch.mock.calls.find(([url]) => url === 'https://send.test/delivery/v2.6/requests');
    expect(JSON.parse(sendCall![1].body as string).recipients[0].recipientType).toBe('PF');
  });
});
