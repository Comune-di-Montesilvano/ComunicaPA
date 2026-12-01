import { Test } from '@nestjs/testing';
import { isSendPortalUrl, SendLegalFactsService } from './send-legal-facts.service.js';
import { PdfExtractorClient } from '../../enrichment/pdf-extractor.client.js';
import { AppSettingsService } from '../../settings/app-settings.service.js';
import { PdndAuthService } from '../../pdnd/pdnd-auth.service.js';

const mockFetch = jest.fn();
global.fetch = mockFetch as unknown as typeof fetch;

const settingsValues: Record<string, unknown> = {
  'send.environment': 'collaudo',
  'send.test.baseUrl': 'https://send.test',
  'send.test.apiKey': 'apikey-abc',
  'send.test.purposeId': 'purpose-test',
};
const mockSettings = { get: jest.fn(async (key: string) => settingsValues[key]) };
const mockPdndAuth = { getVoucher: jest.fn(async () => 'voucher-abc') };
const mockPdfExtractor = { qrCodes: jest.fn() };

describe('SendLegalFactsService', () => {
  let service: SendLegalFactsService;

  beforeEach(async () => {
    mockFetch.mockClear();
    mockSettings.get.mockClear();
    mockPdndAuth.getVoucher.mockClear();
    mockPdfExtractor.qrCodes.mockReset();

    const module = await Test.createTestingModule({
      providers: [
        SendLegalFactsService,
        { provide: AppSettingsService, useValue: mockSettings },
        { provide: PdndAuthService, useValue: mockPdndAuth },
        { provide: PdfExtractorClient, useValue: mockPdfExtractor },
      ],
    }).compile();

    service = module.get(SendLegalFactsService);
  });

  const timelineRes = (categories: string[]) => ({
    ok: true,
    status: 200,
    text: () => Promise.resolve(JSON.stringify({ timeline: categories.map((category) => ({ category })) })),
  });

  it('cancelNotification: PUT su delivery-push/v2.0/notifications/cancel/{iun} con x-api-key e voucher', async () => {
    mockFetch.mockResolvedValueOnce(timelineRes(['REQUEST_ACCEPTED', 'SEND_COURTESY_MESSAGE']));
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 202,
      text: () => Promise.resolve(JSON.stringify({ status: 'OK', details: [{ code: 'NOTIFICATION_CANCELLATION_ACCEPTED', level: 'INFO' }] })),
    });
    const result = await service.cancelNotification('ABCD-EFGH-IJKL-202612-A-1');
    expect(mockFetch.mock.calls[0][0]).toBe('https://send.test/delivery/v2.9/notifications/sent/ABCD-EFGH-IJKL-202612-A-1');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://send.test/delivery-push/v2.0/notifications/cancel/ABCD-EFGH-IJKL-202612-A-1',
      { method: 'PUT', headers: { 'x-api-key': 'apikey-abc', Authorization: 'Bearer voucher-abc' } },
    );
    expect(result).toEqual({ status: 'OK', details: [{ code: 'NOTIFICATION_CANCELLATION_ACCEPTED', level: 'INFO' }] });
  });

  it('cancelNotification: notifica già aperta o raccomandata partita → rifiutata, nessuna PUT', async () => {
    mockFetch.mockResolvedValueOnce(timelineRes(['REQUEST_ACCEPTED', 'NOTIFICATION_VIEWED']));
    await expect(service.cancelNotification('ABCD-EFGH-IJKL-202612-A-1')).rejects.toThrow('ha già aperto la notifica');
    mockFetch.mockResolvedValueOnce(timelineRes(['REQUEST_ACCEPTED', 'PREPARE_ANALOG_DOMICILE', 'SEND_ANALOG_DOMICILE']));
    await expect(service.cancelNotification('ABCD-EFGH-IJKL-202612-A-1')).rejects.toThrow('raccomandata è già partita');
    expect(mockFetch.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  });

  it('cancelNotification: timeline non leggibile → rifiutata, mai annullamento alla cieca', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500, text: () => Promise.resolve('boom') });
    await expect(service.cancelNotification('ABCD-EFGH-IJKL-202612-A-1')).rejects.toThrow('non leggibile');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('cancelNotification: errore PN → eccezione col dettaglio del Problem', async () => {
    mockFetch.mockResolvedValueOnce(timelineRes(['REQUEST_ACCEPTED']));
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      text: () => Promise.resolve(JSON.stringify({ status: 404, title: 'Not found', errors: [{ code: 'PN_GENERIC', detail: 'Notifica non trovata' }] })),
    });
    await expect(service.cancelNotification('ABCD-EFGH-IJKL-202612-A-1')).rejects.toThrow('SEND ha rifiutato l\'annullamento (HTTP 404): Not found — Notifica non trovata');
  });

  it('cancelNotification: IUN non valido → rifiutato senza chiamare PN', async () => {
    await expect(service.cancelNotification('../x')).rejects.toThrow('IUN non valido');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('listLegalFacts: mappa la risposta PN in legalFactId/category', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      text: () =>
        Promise.resolve(
          JSON.stringify([
            { iun: 'IUN-1', legalFactsId: { key: 'safestorage://key1', category: 'SENDER_ACK' } },
            { iun: 'IUN-1', legalFactsId: { key: 'safestorage://key2', category: 'DIGITAL_DELIVERY' } },
          ]),
        ),
    });

    const result = await service.listLegalFacts('IUN-1');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://send.test/delivery-push/v2.0/IUN-1/legal-facts',
      expect.objectContaining({ headers: { 'x-api-key': 'apikey-abc', Authorization: 'Bearer voucher-abc' } }),
    );
    expect(result).toEqual([
      { legalFactId: 'safestorage://key1', category: 'SENDER_ACK' },
      { legalFactId: 'safestorage://key2', category: 'DIGITAL_DELIVERY' },
    ]);
  });

  it('listLegalFacts: ritorna lista vuota se PN risponde errore', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 404, text: () => Promise.resolve('not found') });

    const result = await service.listLegalFacts('IUN-2');

    expect(result).toEqual([]);
  });

  it('listLegalFacts: ritorna lista vuota su errore di trasporto', async () => {
    mockFetch.mockRejectedValue(new Error('network down'));

    const result = await service.listLegalFacts('IUN-3');

    expect(result).toEqual([]);
  });

  it('downloadLegalFact: scarica il contenuto quando PN fornisce un url pronto', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(JSON.stringify({ filename: 'attestazione.pdf', contentLength: 4, url: 'https://safestorage/x' })),
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/pdf' },
        arrayBuffer: () => Promise.resolve(new TextEncoder().encode('%PDF').buffer),
      });

    const result = await service.downloadLegalFact('IUN-1', 'key1');

    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      'https://send.test/delivery-push/IUN-1/download/legal-facts/key1',
      expect.objectContaining({ headers: { 'x-api-key': 'apikey-abc', Authorization: 'Bearer voucher-abc' } }),
    );
    expect(mockFetch).toHaveBeenNthCalledWith(2, 'https://safestorage/x');
    expect(result).toEqual({ ready: true, filename: 'attestazione.pdf', contentType: 'application/pdf', buffer: Buffer.from('%PDF') });
  });

  it('downloadLegalFact: IUN con caratteri di path (../) → rifiutato senza chiamare PN', async () => {
    const result = await service.downloadLegalFact('../../delivery/v2.9/notifications', 'key1');

    expect(result.ready).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('downloadLegalFact: legalFactId non stringa (parametro ripetuto) → rifiutato senza chiamare PN', async () => {
    const result = await service.downloadLegalFact('IUN-1', ['a', 'b'] as unknown as string);

    expect(result.ready).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('downloadLegalFact: ritorna ready:false con retryAfterSeconds se il file non è pronto', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ filename: 'attestazione.pdf', contentLength: 0, retryAfter: 30 })),
    });

    const result = await service.downloadLegalFact('IUN-1', 'key1');

    expect(result).toEqual({ ready: false, retryAfterSeconds: 30 });
  });

  describe('listDocuments', () => {
    // Timeline reale ridotta (IUN di prod, nessun dato personale): tre
    // documenti diversi arrivano tutti con categoria ANALOG_DELIVERY, il tipo
    // vero sta solo in details.attachments[].documentType dell'evento.
    const legalFacts = [
      { iun: 'IUN-1', legalFactsId: { key: 'safestorage://PN_LEGAL_FACTS-a.pdf', category: 'SENDER_ACK' } },
      { iun: 'IUN-1', legalFactsId: { key: 'safestorage://PN_EXTERNAL_LEGAL_FACTS-b.zip', category: 'ANALOG_DELIVERY' } },
      { iun: 'IUN-1', legalFactsId: { key: 'safestorage://PN_PRINTED-c.pdf', category: 'ANALOG_DELIVERY' } },
      { iun: 'IUN-1', legalFactsId: { key: 'safestorage://PN_EXTERNAL_LEGAL_FACTS-d.pdf', category: 'ANALOG_DELIVERY' } },
      { iun: 'IUN-1', legalFactsId: { key: 'safestorage://PN_LEGAL_FACTS-e.pdf', category: 'ANALOG_FAILURE_DELIVERY' } },
    ];
    const notification = {
      timeline: [
        { category: 'REQUEST_ACCEPTED', legalFactsIds: [{ key: 'safestorage://PN_LEGAL_FACTS-a.pdf', category: 'SENDER_ACK' }], details: {} },
        { category: 'AAR_GENERATION', legalFactsIds: [], details: { generatedAarUrl: 'safestorage://PN_AAR-x.pdf' } },
        {
          category: 'SEND_ANALOG_PROGRESS',
          legalFactsIds: [{ key: 'safestorage://PN_EXTERNAL_LEGAL_FACTS-b.zip', category: 'ANALOG_DELIVERY' }],
          details: { deliveryDetailCode: 'RECRN001B', attachments: [{ id: '0', documentType: 'AR' }] },
        },
        {
          category: 'SEND_ANALOG_PROGRESS',
          legalFactsIds: [{ key: 'safestorage://PN_PRINTED-c.pdf', category: 'ANALOG_DELIVERY' }],
          details: { deliveryDetailCode: 'CON020', attachments: [{ id: '0', documentType: 'Copia Conforme AAR' }] },
        },
        {
          category: 'SEND_ANALOG_PROGRESS',
          legalFactsIds: [{ key: 'safestorage://PN_EXTERNAL_LEGAL_FACTS-d.pdf', category: 'ANALOG_DELIVERY' }],
          details: { deliveryDetailCode: 'RECRN002E', attachments: [{ id: '0', documentType: 'Plico' }] },
        },
        // Stesso AAR ripetuto da ANALOG_FAILURE_WORKFLOW: va elencato una volta sola
        { category: 'ANALOG_FAILURE_WORKFLOW', legalFactsIds: [], details: { generatedAarUrl: 'safestorage://PN_AAR-x.pdf' } },
        { category: 'COMPLETELY_UNREACHABLE', legalFactsIds: [{ key: 'safestorage://PN_LEGAL_FACTS-e.pdf', category: 'ANALOG_FAILURE_DELIVERY' }], details: {} },
      ],
    };
    const okJson = (body: unknown) => ({ ok: true, text: () => Promise.resolve(JSON.stringify(body)) });

    it('arricchisce i documenti con il documentType della timeline e aggiunge l\'AAR una volta sola dopo la presa in carico', async () => {
      mockFetch.mockImplementation(async (url: string) =>
        url.includes('/legal-facts') ? okJson(legalFacts) : okJson(notification),
      );

      const result = await service.listDocuments('IUN-1');

      expect(mockFetch).toHaveBeenCalledWith(
        'https://send.test/delivery/v2.9/notifications/sent/IUN-1',
        expect.objectContaining({ headers: { 'x-api-key': 'apikey-abc', Authorization: 'Bearer voucher-abc' } }),
      );
      expect(result).toEqual([
        { legalFactId: 'safestorage://PN_LEGAL_FACTS-a.pdf', category: 'SENDER_ACK' },
        { legalFactId: 'safestorage://PN_AAR-x.pdf', category: 'AAR' },
        { legalFactId: 'safestorage://PN_EXTERNAL_LEGAL_FACTS-b.zip', category: 'ANALOG_DELIVERY', documentType: 'AR' },
        { legalFactId: 'safestorage://PN_PRINTED-c.pdf', category: 'ANALOG_DELIVERY', documentType: 'Copia Conforme AAR' },
        { legalFactId: 'safestorage://PN_EXTERNAL_LEGAL_FACTS-d.pdf', category: 'ANALOG_DELIVERY', documentType: 'Plico' },
        { legalFactId: 'safestorage://PN_LEGAL_FACTS-e.pdf', category: 'ANALOG_FAILURE_DELIVERY' },
      ]);
    });

    it('timeline non disponibile: ritorna gli atti PN senza documentType né AAR', async () => {
      mockFetch.mockImplementation(async (url: string) =>
        url.includes('/legal-facts') ? okJson(legalFacts.slice(0, 1)) : { ok: false, status: 500, text: () => Promise.resolve('boom') },
      );

      const result = await service.listDocuments('IUN-1');

      expect(result).toEqual([{ legalFactId: 'safestorage://PN_LEGAL_FACTS-a.pdf', category: 'SENDER_ACK' }]);
    });
  });

  it('downloadLegalFact: AAR scaricato dall\'endpoint documenti, non da legal-facts', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(JSON.stringify({ filename: 'aar.pdf', contentLength: 4, url: 'https://safestorage/aar' })),
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/pdf' },
        arrayBuffer: () => Promise.resolve(new TextEncoder().encode('%PDF').buffer),
      });

    const result = await service.downloadLegalFact('IUN-1', 'safestorage://PN_AAR-x.pdf');

    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      'https://send.test/delivery-push/IUN-1/document/AAR?documentId=safestorage%3A%2F%2FPN_AAR-x.pdf',
      expect.objectContaining({ headers: { 'x-api-key': 'apikey-abc', Authorization: 'Bearer voucher-abc' } }),
    );
    expect(result).toEqual({ ready: true, filename: 'aar.pdf', contentType: 'application/pdf', buffer: Buffer.from('%PDF') });
  });

  it('downloadLegalFact: ritorna ready:false con error se PN risponde errore', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 500, text: () => Promise.resolve('boom') });

    const result = await service.downloadLegalFact('IUN-1', 'key1');

    expect(result).toEqual({ ready: false, error: 'Errore PN: HTTP 500' });
  });

  describe('getQuickAccessUrl', () => {
    const AAR_KEY = 'safestorage://PN_AAR-abc.pdf';
    const timelineRes = (timeline: unknown[]) => ({ ok: true, text: () => Promise.resolve(JSON.stringify({ timeline })) });
    const aarMetaRes = { ok: true, text: () => Promise.resolve(JSON.stringify({ filename: 'aar.pdf', url: 'https://safestorage/aar' })) };
    const aarFileRes = { ok: true, headers: { get: () => 'application/pdf' }, arrayBuffer: () => Promise.resolve(new TextEncoder().encode('%PDF').buffer) };

    it("legge il link dal QR dell'avviso di avvenuta ricezione", async () => {
      mockFetch
        .mockResolvedValueOnce(timelineRes([{ category: 'REQUEST_ACCEPTED' }, { category: 'AAR_GENERATION', details: { generatedAarUrl: AAR_KEY } }]))
        .mockResolvedValueOnce(aarMetaRes)
        .mockResolvedValueOnce(aarFileRes);
      mockPdfExtractor.qrCodes.mockResolvedValue(['https://cittadini.notifichedigitali.it/io/?aar=TOKEN']);

      await expect(service.getQuickAccessUrl('IUN-1')).resolves.toBe('https://cittadini.notifichedigitali.it/io/?aar=TOKEN');
      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        `https://send.test/delivery-push/IUN-1/document/AAR?documentId=${encodeURIComponent(AAR_KEY)}`,
        expect.anything(),
      );
      expect(mockPdfExtractor.qrCodes).toHaveBeenCalledWith(Buffer.from('%PDF'), 'aar.pdf');
    });

    it('QR che non punta a SEND → null', async () => {
      mockFetch
        .mockResolvedValueOnce(timelineRes([{ category: 'AAR_GENERATION', details: { generatedAarUrl: AAR_KEY } }]))
        .mockResolvedValueOnce(aarMetaRes)
        .mockResolvedValueOnce(aarFileRes);
      mockPdfExtractor.qrCodes.mockResolvedValue(['https://phishing.example/notifichedigitali.it']);

      await expect(service.getQuickAccessUrl('IUN-1')).resolves.toBeNull();
    });

    it('AAR non ancora generato → null, nessun download', async () => {
      mockFetch.mockResolvedValueOnce(timelineRes([{ category: 'REQUEST_ACCEPTED' }]));

      await expect(service.getQuickAccessUrl('IUN-1')).resolves.toBeNull();
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockPdfExtractor.qrCodes).not.toHaveBeenCalled();
    });

    it('pdf-extractor non raggiungibile → null', async () => {
      mockFetch
        .mockResolvedValueOnce(timelineRes([{ category: 'AAR_GENERATION', details: { generatedAarUrl: AAR_KEY } }]))
        .mockResolvedValueOnce(aarMetaRes)
        .mockResolvedValueOnce(aarFileRes);
      mockPdfExtractor.qrCodes.mockRejectedValue(new Error('fetch failed'));

      await expect(service.getQuickAccessUrl('IUN-1')).resolves.toBeNull();
    });
  });

  describe('chiave di ricerca (lookupApiKey)', () => {
    beforeEach(() => {
      settingsValues['send.test.lookupApiKey'] = 'apikey-ricerca';
    });
    afterEach(() => {
      delete settingsValues['send.test.lookupApiKey'];
    });

    it('listLegalFacts con lookupApiKey usa la chiave dedicata, non quella di invio', async () => {
      mockFetch.mockResolvedValue({ ok: true, text: () => Promise.resolve('[]') });
      await service.listLegalFacts('IUN-1', 'lookupApiKey');
      expect(mockFetch).toHaveBeenCalledWith(
        'https://send.test/delivery-push/v2.0/IUN-1/legal-facts',
        expect.objectContaining({ headers: { 'x-api-key': 'apikey-ricerca', Authorization: 'Bearer voucher-abc' } }),
      );
    });

    it('listDocuments con timeline già letta: nessuna seconda lettura della notifica', async () => {
      mockFetch.mockResolvedValue({ ok: true, text: () => Promise.resolve('[]') });
      const items = await service.listDocuments('IUN-1', 'lookupApiKey', [
        { category: 'AAR_GENERATION', details: { generatedAarUrl: 'safestorage://PN_AAR-1' } },
      ]);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(items).toEqual([{ legalFactId: 'safestorage://PN_AAR-1', category: 'AAR' }]);
    });

    it('listDocuments: recIndex dall\'evento di timeline (AAR e atti per destinatario), assente per i comuni', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        text: () =>
          Promise.resolve(
            JSON.stringify([
              { legalFactsId: { key: 'safestorage://ACK', category: 'SENDER_ACK' } },
              { legalFactsId: { key: 'safestorage://DD1', category: 'DIGITAL_DELIVERY' } },
            ]),
          ),
      });
      const items = await service.listDocuments('IUN-1', 'lookupApiKey', [
        { category: 'REQUEST_ACCEPTED', legalFactsIds: [{ key: 'safestorage://ACK', category: 'SENDER_ACK' }] },
        { category: 'AAR_GENERATION', details: { recIndex: 0, generatedAarUrl: 'safestorage://PN_AAR-0' } },
        { category: 'AAR_GENERATION', details: { recIndex: 1, generatedAarUrl: 'safestorage://PN_AAR-1' } },
        { category: 'DIGITAL_SUCCESS_WORKFLOW', details: { recIndex: 1 }, legalFactsIds: [{ key: 'safestorage://DD1', category: 'DIGITAL_DELIVERY' }] },
      ]);
      expect(items).toEqual([
        { legalFactId: 'safestorage://ACK', category: 'SENDER_ACK' },
        { legalFactId: 'safestorage://PN_AAR-0', category: 'AAR', recIndex: 0 },
        { legalFactId: 'safestorage://PN_AAR-1', category: 'AAR', recIndex: 1 },
        { legalFactId: 'safestorage://DD1', category: 'DIGITAL_DELIVERY', recIndex: 1 },
      ]);
    });

    it('downloadNotifiedDocument: metadati da /attachments/documents/{docIdx}, poi il file', async () => {
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          text: () => Promise.resolve(JSON.stringify({ filename: 'atto.pdf', url: 'https://s3.example/atto' })),
        })
        .mockResolvedValueOnce({
          ok: true,
          headers: { get: () => 'application/pdf' },
          arrayBuffer: () => Promise.resolve(new TextEncoder().encode('%PDF').buffer),
        });

      const result = await service.downloadNotifiedDocument('IUN-1', 0, 'lookupApiKey');

      expect(mockFetch).toHaveBeenNthCalledWith(
        1,
        'https://send.test/delivery/notifications/sent/IUN-1/attachments/documents/0',
        expect.objectContaining({ headers: { 'x-api-key': 'apikey-ricerca', Authorization: 'Bearer voucher-abc' } }),
      );
      expect(mockFetch).toHaveBeenNthCalledWith(2, 'https://s3.example/atto');
      expect(result).toMatchObject({ ready: true, filename: 'atto.pdf', contentType: 'application/pdf' });
    });

    it('listLegalFacts: IUN non valido → [] senza chiamare PN', async () => {
      await expect(service.listLegalFacts('../../evil?x=', 'lookupApiKey')).resolves.toEqual([]);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('downloadNotifiedDocument: indice non valido → nessuna chiamata', async () => {
      await expect(service.downloadNotifiedDocument('IUN-1', -1)).resolves.toMatchObject({ ready: false });
      await expect(service.downloadNotifiedDocument('../x', 0)).resolves.toMatchObject({ ready: false });
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  it('isSendPortalUrl: solo https verso notifichedigitali.it e sottodomini', () => {
    expect(isSendPortalUrl('https://cittadini.notifichedigitali.it/io/?aar=x')).toBe(true);
    expect(isSendPortalUrl('https://notifichedigitali.it/')).toBe(true);
    expect(isSendPortalUrl('http://cittadini.notifichedigitali.it/')).toBe(false);
    expect(isSendPortalUrl('https://notifichedigitali.it.evil.example/')).toBe(false);
    expect(isSendPortalUrl('https://evilnotifichedigitali.it/')).toBe(false);
    expect(isSendPortalUrl('https://user@cittadini.notifichedigitali.it/')).toBe(false);
    expect(isSendPortalUrl('javascript:alert(1)')).toBe(false);
    expect(isSendPortalUrl('non un url')).toBe(false);
  });
});
