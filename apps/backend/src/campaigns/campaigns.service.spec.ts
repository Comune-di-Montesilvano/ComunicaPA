import { vi } from 'vitest';
import { identifierSearchSql } from './recipient-identifier-search.util.js';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { In } from 'typeorm';
import { visibleCampaignSql } from './campaign-access.util.js';
import { CampaignsService, isSingleRecipientFlow } from './campaigns.service.js';
import { Campaign, CampaignStatus } from '../entities/campaign.entity.js';
import { RemoteSignJob } from '../entities/remote-sign-job.entity.js';
import { Recipient, RecipientStatus } from '../entities/recipient.entity.js';
import { NotificationAttempt, AttemptStatus } from '../entities/notification-attempt.entity.js';
import { DownloadEvent } from '../entities/download-event.entity.js';
import { NotificationQueuesService } from '../queue/notification-queues.service.js';
import { AppSettingsService } from '../settings/app-settings.service.js';
import { InadService, InadQuotaExceededError } from '../channels/inad/inad.service.js';
import { RegistroImpreseService } from '../channels/registro-imprese/registro-imprese.service.js';
import { RegistroImpreseVerifyQueueService } from '../channels/registro-imprese/registro-imprese-verify-queue.service.js';
import { OperatorDirectoryService } from '../operator-directory/operator-directory.service.js';
import { PostalAuthorizedUsersService } from '../postal-authorized-users/postal-authorized-users.service.js';
import { PostalStatusSyncService } from '../channels/postal/postal-status-sync.service.js';
import { SignatureVerificationBulkService } from '../signature-verification/signature-verification-bulk.service.js';
import { SignatureVerificationService } from '../signature-verification/signature-verification.service.js';
import * as fs from 'fs';
import { join } from 'path';
import * as os from 'os';
import AdmZip from 'adm-zip';
import { getUploadsDir } from '../attachments/attachment-paths.js';

const tmpDirRef = { dir: '' };
vi.mock('../attachments/attachment-paths', () => ({
  getUploadsDir: jest.fn(() => tmpDirRef.dir),
  getUnsignedBackupDir: jest.fn((id: string) => `/tmp/comunicapa-nonexistent-unsigned-backup/${id}`),
}));


const mockCampaign: Partial<Campaign> = {
  id: 'uuid-1',
  name: 'Test',
  description: null,
  channelType: 'EMAIL',
  channelConfig: {},
  status: CampaignStatus.DRAFT,
  createdBy: 'op1',
  totalRecipients: 0,
  sentCount: 0,
  failedCount: 0,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
  completedAt: null,
  recipients: [],
};

const ADMIN_REQUESTER = { username: 'admin', role: 'admin' as const };
// SEND richiede l'indirizzo fisico di ogni destinatario al lancio.
const SEND_ADDRESS_CFG = { enabled: true, addressColumn: 'indirizzo', municipalityColumn: 'comune', zipColumn: 'cap', provinceColumn: 'provincia' };
const SEND_ADDRESS_EXTRA = { indirizzo: 'VIA ROMA 1', comune: 'MONTESILVANO', cap: '65015', provincia: 'PE' };
// Top-level (non dentro describe('CampaignsService')): gli altri 11 describe
// in questo file sono blocchi SIBLING separati, ognuno col proprio
// Test.createTestingModule — serve visibile ovunque, non solo nel primo.
const mockPostalAuthorizedUsersService = { isAuthorized: vi.fn().mockResolvedValue(true) };
const mockSignatureVerificationBulkService = { getLatestStatus: vi.fn().mockResolvedValue({ status: 'done', totalRows: 0, validCount: 0, invalidCount: 0, errorMessage: null }) };
const mockRemoteSignJobRepo = { exists: vi.fn().mockResolvedValue(false) };
const mockOperatorDirectory = { exists: vi.fn().mockResolvedValue(true) };
const mockSignatureVerificationService = { verify: vi.fn().mockResolvedValue({ valid: true, reason: null }) };

describe('CampaignsService', () => {
  let service: CampaignsService;

  const mockCampaignQb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
  };

  const mockCampaignRepo = {
    find: jest.fn().mockResolvedValue([mockCampaign]),
    findOne: jest.fn().mockResolvedValue(mockCampaign),
    findOneBy: jest.fn().mockResolvedValue(mockCampaign),
    existsBy: jest.fn().mockResolvedValue(false),
    create: jest.fn().mockReturnValue(mockCampaign),
    save: jest.fn().mockResolvedValue(mockCampaign),
    update: jest.fn().mockResolvedValue(undefined),
    increment: jest.fn().mockResolvedValue(undefined),
    createQueryBuilder: jest.fn().mockReturnValue(mockCampaignQb),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  const mockRecipientRepo = {
    find: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
    save: jest.fn().mockResolvedValue(undefined),
    update: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
    findAndCount: jest.fn().mockResolvedValue([[], 0]),
    createQueryBuilder: jest.fn(),
    query: jest.fn().mockResolvedValue([]),
  };
  const mockAttemptRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
    createQueryBuilder: jest.fn().mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      returning: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ raw: [] }),
    }),
  };
  const mockDownloadEventRepo = { createQueryBuilder: jest.fn(), find: jest.fn().mockResolvedValue([]) };
  const mockQueue = { addBulk: jest.fn().mockResolvedValue(undefined), getJob: jest.fn() };
  const mockSettings = {
    get: jest.fn(async (_key?: string): Promise<any> => null),
  };
  const mockConfig = {
    get: jest.fn(() => 'test-secret'),
  };
  const mockInadService = {
    extractDigitalAddress: jest.fn(),
    startBulkExtraction: jest.fn(),
    getBulkState: jest.fn(),
    getBulkResult: jest.fn(),
  };
  const mockPostalStatusSync = { refreshOne: jest.fn() };
  const mockRegistroImpreseService = { dettaglioImpresa: jest.fn() };
  const mockRegistroImpreseVerifyQueue = { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: getRepositoryToken(RemoteSignJob), useValue: mockRemoteSignJobRepo },
        { provide: OperatorDirectoryService, useValue: mockOperatorDirectory },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: mockCampaignRepo },
        { provide: getRepositoryToken(Recipient), useValue: mockRecipientRepo },
        { provide: getRepositoryToken(NotificationAttempt), useValue: mockAttemptRepo },
        { provide: getRepositoryToken(DownloadEvent), useValue: mockDownloadEventRepo },
        { provide: NotificationQueuesService, useValue: mockQueue },
        { provide: AppSettingsService, useValue: mockSettings },
        { provide: ConfigService, useValue: mockConfig },
        { provide: InadService, useValue: mockInadService },
        { provide: PostalStatusSyncService, useValue: mockPostalStatusSync },
        { provide: RegistroImpreseService, useValue: mockRegistroImpreseService },
        { provide: RegistroImpreseVerifyQueueService, useValue: mockRegistroImpreseVerifyQueue },
      ],
    }).compile();
    service = module.get<CampaignsService>(CampaignsService);
    jest.clearAllMocks();
    mockPostalAuthorizedUsersService.isAuthorized.mockReset();
    mockPostalAuthorizedUsersService.isAuthorized.mockResolvedValue(true);
    mockCampaignRepo.find.mockResolvedValue([mockCampaign]);
    mockCampaignRepo.findOne.mockResolvedValue(mockCampaign);
    mockCampaignRepo.findOneBy.mockResolvedValue(mockCampaign);
    mockCampaignRepo.existsBy.mockResolvedValue(false);
    mockCampaignRepo.create.mockReturnValue(mockCampaign);
    mockCampaignRepo.save.mockResolvedValue(mockCampaign);
    mockCampaignRepo.update.mockResolvedValue(undefined);
    mockCampaignRepo.increment.mockResolvedValue(undefined);
    mockCampaignRepo.delete.mockResolvedValue(undefined);
    mockCampaignQb.execute.mockResolvedValue({ affected: 1 });
    mockCampaignRepo.createQueryBuilder.mockReturnValue(mockCampaignQb);
    mockRecipientRepo.find.mockResolvedValue([]);
    mockAttemptRepo.find.mockReset();
    mockInadService.getBulkState.mockReset();
    mockInadService.getBulkState.mockResolvedValue('DISPONIBILE');
  });

  function mockFindAllQb() {
    const qb: any = {};
    ['orderBy', 'andWhere'].forEach((m) => { qb[m] = jest.fn().mockReturnValue(qb); });
    qb.getMany = jest.fn().mockResolvedValue([mockCampaign]);
    mockCampaignRepo.createQueryBuilder.mockReturnValueOnce(qb);
    return qb;
  }

  it('findAll (admin) restituisce tutte le campagne, nessun filtro bozze', async () => {
    const qb = mockFindAllQb();
    const result = await service.findAll(ADMIN_REQUESTER);
    expect(result).toEqual([mockCampaign]);
    expect(mockCampaignRepo.createQueryBuilder).toHaveBeenCalledWith('c');
    expect(qb.orderBy).toHaveBeenCalledWith('c.createdAt', 'DESC');
    expect(qb.andWhere).not.toHaveBeenCalled();
  });

  it('findAll (user) filtra in SQL le bozze altrui: non bozza, creatore o firmatario', async () => {
    const qb = mockFindAllQb();
    await service.findAll({ username: 'bianchi', role: 'user' });
    expect(qb.andWhere).toHaveBeenCalledWith(
      "((c.status <> 'draft' AND c.is_test = false) OR c.created_by = :visibleCampaignUser OR c.signer_username = :visibleCampaignUser)",
      { visibleCampaignUser: 'bianchi' },
    );
  });

  it('findAll aggiunge signatureState alle sole bozze SEND, dall\'ultima verifica firme', async () => {
    const qb: any = {};
    ['orderBy', 'andWhere'].forEach((m) => { qb[m] = jest.fn().mockReturnValue(qb); });
    qb.getMany = jest.fn().mockResolvedValue([
      { ...mockCampaign, id: 'send-awaiting', channelType: 'SEND' },
      { ...mockCampaign, id: 'send-signed', channelType: 'SEND' },
      { ...mockCampaign, id: 'send-unverified', channelType: 'SEND' },
      { ...mockCampaign, id: 'send-running', channelType: 'SEND', status: CampaignStatus.RUNNING },
      { ...mockCampaign, id: 'email-draft' },
    ]);
    mockCampaignRepo.createQueryBuilder.mockReturnValueOnce(qb);
    const query = jest.fn().mockImplementation(async (sql: string, params: unknown[]) => {
      expect(params).toEqual([['send-awaiting', 'send-signed', 'send-unverified']]);
      if (sql.includes('signature_verification_jobs')) {
        return [
          { campaignId: 'send-awaiting', status: 'done', totalRows: 4, invalidCount: 2, unchecked: false },
          { campaignId: 'send-signed', status: 'done', totalRows: 4, invalidCount: 0, unchecked: false },
        ];
      }
      return [];
    });
    (mockCampaignRepo as any).query = query;
    try {
      const result = await service.findAll(ADMIN_REQUESTER);
      const byId = Object.fromEntries(result.map((c) => [c.id, c.signatureState]));
      expect(byId).toEqual({
        'send-awaiting': 'awaiting',
        'send-signed': 'signed',
        'send-unverified': null,
        'send-running': undefined,
        'email-draft': undefined,
      });
    } finally {
      delete (mockCampaignRepo as any).query;
    }
  });

  it('findOne returns campaign by id', async () => {
    const result = await service.findOne('uuid-1');
    expect(result).toEqual(mockCampaign);
    expect(mockCampaignRepo.findOneBy).toHaveBeenCalledWith({ id: 'uuid-1' });
  });

  it('findOne throws NotFoundException for unknown id', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
    await expect(service.findOne('no-exist')).rejects.toThrow(NotFoundException);
  });

  describe('getAttachmentRetentionInfo', () => {
    it('ritorna la data di scadenza più vicina tra gli allegati non ancora eliminati', async () => {
      const qb = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ min: '2026-08-01T00:00:00.000Z' }),
      };
      mockRecipientRepo.createQueryBuilder.mockReturnValueOnce(qb);

      const result = await service.getAttachmentRetentionInfo('c1');

      expect(qb.where).toHaveBeenCalledWith('r.campaign_id = :campaignId', { campaignId: 'c1' });
      expect(result).toEqual({ earliestExpiryAt: '2026-08-01T00:00:00.000Z' });
    });

    it('ritorna null se nessun allegato ha una scadenza calcolata', async () => {
      const qb = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ min: null }),
      };
      mockRecipientRepo.createQueryBuilder.mockReturnValueOnce(qb);

      const result = await service.getAttachmentRetentionInfo('c1');

      expect(result).toEqual({ earliestExpiryAt: null });
    });
  });

  it('create saves and returns campaign with createdBy', async () => {
    const dto = { name: 'Test', channelType: 'EMAIL' as const };
    const result = await service.create(dto, 'op1');
    expect(result).toEqual(mockCampaign);
    expect(mockCampaignRepo.save).toHaveBeenCalled();
  });

  it('create: persiste isLegalValue quando passato nel dto', async () => {
    const dto = { name: 'Test', channelType: 'EMAIL' as const, isLegalValue: true };
    await service.create(dto, 'op1');
    expect(mockCampaignRepo.create).toHaveBeenCalledWith(expect.objectContaining({ isLegalValue: true }));
  });

  it('create: isLegalValue false di default se non passato nel dto', async () => {
    const dto = { name: 'Test', channelType: 'EMAIL' as const };
    await service.create(dto, 'op1');
    expect(mockCampaignRepo.create).toHaveBeenCalledWith(expect.objectContaining({ isLegalValue: false }));
  });

  it('create: salva groupId quando presente nel dto', async () => {
    const dto = { name: 'Test gruppo', channelType: 'SEND' as const, groupId: 'group-uuid-1' };
    await service.create(dto, 'op1');
    expect(mockCampaignRepo.create).toHaveBeenCalledWith(expect.objectContaining({ groupId: 'group-uuid-1' }));
  });

  it('create: groupId è null quando assente dal dto', async () => {
    const dto = { name: 'Test singolo', channelType: 'EMAIL' as const };
    await service.create(dto, 'op1');
    expect(mockCampaignRepo.create).toHaveBeenCalledWith(expect.objectContaining({ groupId: null }));
  });

  describe('setExternalClientId', () => {
    it('aggiorna la colonna externalClientId sulla campagna', async () => {
      await service.setExternalClientId('camp-1', 'client-1');
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'camp-1' }, { externalClientId: 'client-1' });
    });
  });

  describe('addSingleRecipient', () => {
    it('crea e salva un Recipient PENDING con i dati passati', async () => {
      mockRecipientRepo.create.mockReturnValue({ id: 'rec-1' });
      mockRecipientRepo.save.mockResolvedValue({ id: 'rec-1' });

      const result = await service.addSingleRecipient('camp-1', {
        codiceFiscale: 'RSSMRA80A01H501U',
        email: 'test@example.com',
        pec: null,
        extraData: { indirizzo: 'Via Roma 1' },
      });

      expect(mockRecipientRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          campaignId: 'camp-1',
          codiceFiscale: 'RSSMRA80A01H501U',
          email: 'test@example.com',
          pec: null,
          extraData: { indirizzo: 'Via Roma 1' },
          status: RecipientStatus.PENDING,
        }),
      );
      expect(result).toEqual({ id: 'rec-1' });
    });
  });

  it('launch throws BadRequestException when no pending recipients', async () => {
    // atomic UPDATE succeeds (affected: 1), campaign fetched, but no recipients
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce(mockCampaign);
    mockRecipientRepo.find.mockResolvedValueOnce([]);
    await expect(service.launch('uuid-1', ADMIN_REQUESTER)).rejects.toThrow(BadRequestException);
  });

  it('launch throws BadRequestException when campaign not in DRAFT', async () => {
    // atomic UPDATE fails because campaign is not in DRAFT (affected: 0) and exists
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 0 });
    mockCampaignRepo.existsBy.mockResolvedValueOnce(true);
    await expect(service.launch('uuid-1', ADMIN_REQUESTER)).rejects.toThrow(BadRequestException);
  });

  it('launch throws NotFoundException when campaign does not exist', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 0 });
    mockCampaignRepo.existsBy.mockResolvedValueOnce(false);
    await expect(service.launch('no-exist', ADMIN_REQUESTER)).rejects.toThrow(NotFoundException);
  });

  it('launch() usa UPDATE atomico WHERE status=draft invece di findOneBy+update separati', async () => {
    // Setup: createQueryBuilder returns affected: 0 — launch must throw BadRequestException
    const mockQb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 0 }),
    };
    mockCampaignRepo.createQueryBuilder = jest.fn().mockReturnValue(mockQb);
    mockCampaignRepo.existsBy.mockResolvedValueOnce(true);
    mockRecipientRepo.find = jest.fn().mockResolvedValue([]);

    await expect(service.launch('camp-1', ADMIN_REQUESTER)).rejects.toThrow('Only draft campaigns can be launched');
    expect(mockQb.execute).toHaveBeenCalled();
  });

  it('launch(): blocca un user non autorizzato su campagna POSTAL', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'POSTAL', createdBy: 'user1' });
    mockPostalAuthorizedUsersService.isAuthorized.mockResolvedValueOnce(false);

    const result = await service.launch('c-postal-blocked', { username: 'user1', role: 'user' });

    expect(result.blocked).toBe(true);
    expect(result.message).toContain('Non sei autorizzato');
    expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-postal-blocked' }, { status: CampaignStatus.DRAFT });
  });

  it('launch(): un admin lancia POSTAL senza controllare la tabella', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'POSTAL' });

    const result = await service.launch('c-postal-admin', ADMIN_REQUESTER);

    // Non ci interessa l'esito finale del lancio (richiederebbe allegati
    // reali su disco, altro test se ne occupa già) — solo che il gate
    // di autorizzazione POSTAL non scatti mai per un admin.
    expect(mockPostalAuthorizedUsersService.isAuthorized).not.toHaveBeenCalled();
    expect(result.message).not.toContain('Non sei autorizzato');
  });

  it('launch(): un user autorizzato in tabella lancia POSTAL', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'POSTAL', createdBy: 'user2' });
    mockPostalAuthorizedUsersService.isAuthorized.mockResolvedValueOnce(true);

    const result = await service.launch('c-postal-user-ok', { username: 'user2', role: 'user' });

    expect(mockPostalAuthorizedUsersService.isAuthorized).toHaveBeenCalledWith('user2');
    expect(result.message).not.toContain('Non sei autorizzato');
  });

  it('launch(): un canale non-POSTAL non controlla mai la tabella', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'EMAIL', createdBy: 'user3' });
    mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1' }]);

    const result = await service.launch('c-email', { username: 'user3', role: 'user' });

    expect(mockPostalAuthorizedUsersService.isAuthorized).not.toHaveBeenCalled();
    expect(result.blocked).toBeUndefined();
  });

  it('launch(): un user non può avviare la campagna di un altro operatore e la bozza torna DRAFT', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'SEND', createdBy: 'op1' });

    await expect(service.launch('c-altrui', { username: 'dirigente', role: 'user' })).rejects.toThrow('altro operatore');
    expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-altrui' }, { status: CampaignStatus.DRAFT });
  });

  it('launch() POSTAL Servizio Agol senza protocolla lancia BadRequestException e riporta la campagna a DRAFT', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      channelType: 'POSTAL',
      channelConfig: { postalServiceType: 'AgolMarket', attachments: [{ key: 'doc', label: 'Documento' }] },
    });

    await expect(service.launch('c1', ADMIN_REQUESTER)).rejects.toThrow('Protocollazione obbligatoria per Atto Giudiziario');

    expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c1' }, { status: CampaignStatus.DRAFT });
  });

  it('launch() POSTAL Servizio Raccomandata senza protocolla NON blocca per protocollo (protocollo opzionale fuori da Agol)', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      channelType: 'POSTAL',
      channelConfig: { postalServiceType: 'RaccomandataMarket4' },
    });

    // Nessun allegato configurato: blocca comunque (obbligatorio per POSTAL),
    // ma per un motivo indipendente dal protocollo — prova che il gate
    // assertSendProtocolConfigured non scatta fuori da SEND/Agol.
    const result = await service.launch('c1', ADMIN_REQUESTER);

    expect(result.blocked).toBe(true);
    expect(result.message).not.toContain('Protocollazione obbligatoria');
  });

  it('launch accoda i job BullMQ con jobId = attemptId', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelConfig: {} });
    mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1' }, { id: 'r2' }]);
    mockAttemptRepo.createQueryBuilder.mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      returning: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }, { id: 'att-2' }] }),
    });

    await service.launch('c1', ADMIN_REQUESTER);

    expect(mockQueue.addBulk).toHaveBeenCalledWith(
      mockCampaign.channelType,
      [
        expect.objectContaining({ opts: { jobId: 'att-1' } }),
        expect.objectContaining({ opts: { jobId: 'att-2' } }),
      ],
    );
  });

  it('launch NON accoda job sui motori canale per campagne SEND, ma accoda PROTOCOLLAZIONE (demoni pollano lo stato QUEUED)', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'SEND', channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], physicalAddressConfig: SEND_ADDRESS_CFG } });
    mockRecipientRepo.find.mockResolvedValue([{ id: 'r1', extraData: SEND_ADDRESS_EXTRA }]);
    mockAttemptRepo.createQueryBuilder.mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      returning: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }] }),
    });

    const result = await service.launch('c1', ADMIN_REQUESTER);

    expect(mockQueue.addBulk).toHaveBeenCalledTimes(1);
    expect(mockQueue.addBulk).toHaveBeenCalledWith(
      'PROTOCOLLAZIONE',
      [expect.objectContaining({ opts: { jobId: 'att-1' } })],
    );
    expect(result).toEqual({ launched: 1, campaignId: 'c1' });
  });

  it('launch accoda un job PROTOCOLLAZIONE per attempt con jobId=attemptId per campagne SEND', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'SEND', channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], physicalAddressConfig: SEND_ADDRESS_CFG } });
    mockRecipientRepo.find.mockResolvedValue([{ id: 'r1', extraData: SEND_ADDRESS_EXTRA }, { id: 'r2', extraData: SEND_ADDRESS_EXTRA }]);
    mockAttemptRepo.createQueryBuilder.mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      returning: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }, { id: 'att-2' }] }),
    });

    await service.launch('c1', ADMIN_REQUESTER);

    expect(mockQueue.addBulk).toHaveBeenCalledWith(
      'PROTOCOLLAZIONE',
      [
        expect.objectContaining({ opts: { jobId: 'att-1' } }),
        expect.objectContaining({ opts: { jobId: 'att-2' } }),
      ],
    );
  });

  describe('launch(): SEND bloccato senza indirizzo fisico', () => {
    // Recipients principali del lancio = ultima find (findMissingAttachments
    // prima, senza file mappati qui → nessun blocco allegati).
    const setupSend = (channelConfig: Record<string, unknown>, recipients: unknown[]) => {
      mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({
        ...mockCampaign,
        channelType: 'SEND',
        channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], ...channelConfig },
      });
      mockSignatureVerificationBulkService.getLatestStatus.mockResolvedValueOnce({
        status: 'done', totalRows: 1, validCount: 1, invalidCount: 0, errorMessage: null,
      });
      mockRecipientRepo.find.mockResolvedValue(recipients);
    };

    it('mappatura indirizzo assente → bloccato, torna in bozza', async () => {
      setupSend({}, [{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', extraData: {} }]);
      const result = await service.launch('c-send-noaddr', ADMIN_REQUESTER);
      expect(result.blocked).toBe(true);
      expect(result.code).toBe('MISSING_PHYSICAL_ADDRESS');
      expect(result.message).toContain('Passo 3');
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-send-noaddr' }, { status: CampaignStatus.DRAFT });
      expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('anche un solo destinatario con indirizzo vuoto → bloccato, nominativo nel messaggio', async () => {
      setupSend({ physicalAddressConfig: SEND_ADDRESS_CFG }, [
        { id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', fullName: 'ROSSI MARIO', extraData: SEND_ADDRESS_EXTRA },
        { id: 'r2', codiceFiscale: 'VRDLGU80A01H501X', fullName: 'VERDI LUIGI', extraData: { ...SEND_ADDRESS_EXTRA, indirizzo: '' } },
      ]);
      const result = await service.launch('c-send-partial', ADMIN_REQUESTER);
      expect(result.code).toBe('MISSING_PHYSICAL_ADDRESS');
      expect(result.message).toContain('1 destinatari su 2');
      expect(result.message).toContain('VERDI LUIGI');
      expect(result.message).not.toContain('ROSSI MARIO');
      expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('provincia mancante su indirizzo italiano → bloccato', async () => {
      setupSend({ physicalAddressConfig: SEND_ADDRESS_CFG }, [
        { id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', extraData: { ...SEND_ADDRESS_EXTRA, provincia: '' } },
      ]);
      const result = await service.launch('c-send-noprov', ADMIN_REQUESTER);
      expect(result.code).toBe('MISSING_PHYSICAL_ADDRESS');
    });
  });

  describe('getMaggioliExport: campagna PEC', () => {
    it('ultimo tentativo PEC per destinatario: inviato → notifica con protocollo, fallito → non esportabile', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c-pec', channelType: 'PEC', channelConfig: {} });
      mockRecipientRepo.find.mockResolvedValueOnce([
        { id: 'r1', extraData: { external_id: '123456789012345678' } },
        { id: 'r2', extraData: { external_id: '999999999999999999' } },
      ]);
      mockAttemptRepo.find.mockResolvedValueOnce([
        { recipientId: 'r1', attemptNumber: 1, status: 'failed', sentAt: null, protocolNumber: null, protocolYear: null },
        { recipientId: 'r1', attemptNumber: 2, status: 'success', sentAt: new Date('2026-05-04T08:30:00Z'), protocolNumber: 77, protocolYear: 2026 },
        { recipientId: 'r2', attemptNumber: 1, status: 'failed', sentAt: null, protocolNumber: null, protocolYear: null },
      ]);
      const exp = await service.getMaggioliExport('c-pec');
      expect(exp.notifiche).toEqual([{ ocr: '1234567890123456', dataNotifica: '2026-05-04T08:30:00.000Z', raccomandata: '77/2026', canale: 'PEC' }]);
      expect(exp.mancate).toEqual([]);
      expect(exp.nonEsportabili).toBe(1);
      expect(mockAttemptRepo.find).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ channelType: 'PEC' }) }));
    });

    it('canale senza export (EMAIL) → BadRequest', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c-mail', channelType: 'EMAIL', channelConfig: {} });
      await expect(service.getMaggioliExport('c-mail')).rejects.toThrow(BadRequestException);
    });
  });

  it('launch rifiuta campagne SEND senza channelConfig.protocolla=true (fail fast, niente insert attempt)', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'SEND', channelConfig: {} });

    await expect(service.launch('c-no-protocolla', ADMIN_REQUESTER)).rejects.toThrow(BadRequestException);
    expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-no-protocolla' }, { status: CampaignStatus.DRAFT });
  });

  it('launch rifiuta campagne SEND con channelConfig.protocolla=false', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'SEND', channelConfig: { protocolla: false } });

    await expect(service.launch('c-protocolla-false', ADMIN_REQUESTER)).rejects.toThrow(BadRequestException);
    expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('launch(): SEND massivo bloccato se la verifica firma non è mai stata avviata', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      channelType: 'SEND',
      channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], wizSingleMode: false },
    });
    mockSignatureVerificationBulkService.getLatestStatus.mockResolvedValueOnce(null);

    const result = await service.launch('c-send-nosig', ADMIN_REQUESTER);

    expect(result.blocked).toBe(true);
    expect(result.message).toContain('Verifica firma');
  });

  it('launch(): SEND massivo bloccato se la verifica ha trovato allegati non validi', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      channelType: 'SEND',
      channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], wizSingleMode: false },
    });
    mockSignatureVerificationBulkService.getLatestStatus.mockResolvedValueOnce({
      status: 'done', totalRows: 5, validCount: 4, invalidCount: 1, errorMessage: null,
    });

    const result = await service.launch('c-send-invalid', ADMIN_REQUESTER);

    expect(result.blocked).toBe(true);
    expect(result.code).toBe('UNSIGNED_ATTACHMENTS');
    expect(result.message).toContain('1');
  });

  it('launch(): SEND massivo con allegati non validi supera il gate firma se forzato', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      channelType: 'SEND',
      channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], wizSingleMode: false },
    });
    mockSignatureVerificationBulkService.getLatestStatus.mockResolvedValueOnce({
      status: 'done', totalRows: 5, validCount: 4, invalidCount: 1, errorMessage: null,
    });
    // (1) findMissingAttachments, (2) recipients principali: vuoti → il lancio
    // si ferma DOPO il gate firma, su "No pending recipients".
    mockRecipientRepo.find.mockResolvedValueOnce([]);
    mockRecipientRepo.find.mockResolvedValueOnce([]);

    await expect(
      service.launch('c-send-forced', ADMIN_REQUESTER, { forceUnsignedAttachments: true }),
    ).rejects.toThrow('No pending recipients');
    expect(mockCampaignRepo.update).not.toHaveBeenCalledWith({ id: 'c-send-forced' }, { status: CampaignStatus.DRAFT });
  });

  it('launch(): SEND massivo con obbligo di firma attivo resta bloccato anche se forzato', async () => {
    mockSettings.get.mockImplementation(async (key?: string) => (key === 'send.requireSignedAttachments' ? true : null));
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      channelType: 'SEND',
      channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], wizSingleMode: false },
    });
    mockSignatureVerificationBulkService.getLatestStatus.mockResolvedValueOnce({
      status: 'done', totalRows: 5, validCount: 4, invalidCount: 1, errorMessage: null,
    });

    try {
      const result = await service.launch('c-send-required', ADMIN_REQUESTER, { forceUnsignedAttachments: true });

      expect(result.blocked).toBe(true);
      expect(result.code).toBe('UNSIGNED_ATTACHMENTS');
      expect(result.message).toContain('Firma digitale obbligatoria');
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-send-required' }, { status: CampaignStatus.DRAFT });
    } finally {
      mockSettings.get.mockImplementation(async () => null);
    }
  });

  it('launch(): SEND massivo bloccato se la firma remota è in corso', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      channelType: 'SEND',
      channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], wizSingleMode: false },
    });
    mockRemoteSignJobRepo.exists.mockResolvedValueOnce(true);

    const result = await service.launch('c-send-signing', ADMIN_REQUESTER, { forceUnsignedAttachments: true });

    expect(result.blocked).toBe(true);
    expect(result.message).toBe('Firma remota in corso: attendi la fine prima di lanciare.');
    expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-send-signing' }, { status: CampaignStatus.DRAFT });
  });

  it('launch(): Invio Manuale SEND bloccato se la firma remota è in corso', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      channelType: 'SEND',
      channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], wizSingleMode: true },
    });
    mockRemoteSignJobRepo.exists.mockResolvedValueOnce(true);

    const result = await service.launch('c-single-signing', ADMIN_REQUESTER);

    expect(result.blocked).toBe(true);
    expect(result.message).toBe('Firma remota in corso: attendi la fine prima di lanciare.');
  });

  it('launch(): SEND massivo con verifica in corso resta bloccato anche se forzato', async () => {
    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      channelType: 'SEND',
      channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], wizSingleMode: false },
    });
    mockSignatureVerificationBulkService.getLatestStatus.mockResolvedValueOnce({
      status: 'processing', totalRows: 5, validCount: 0, invalidCount: 0, errorMessage: null,
    });

    const result = await service.launch('c-send-pending', ADMIN_REQUESTER, { forceUnsignedAttachments: true });

    expect(result.blocked).toBe(true);
    expect(result.message).toContain('Verifica firma');
  });

  it('launch(): SEND singolo NON bloccato da firma non valida, solo warning', async () => {
    // File reale su disco (stesso pattern `tmpDirRef`/`getUploadsDir` mockato
    // già usato altrove in questo file per `finalizeAttachments`) — niente
    // `fs.existsSync =`/`fs.readFileSync =` diretti: `fs` qui è il modulo
    // Node reale (non mockato con `vi.mock('fs')`, che romperebbe gli altri
    // test di questo file basati su file veri), e sotto ESM/esModuleInterop
    // le sue proprietà non sono riassegnabili (stesso gotcha già noto per
    // `vi.spyOn` su `import * as fs`).
    const tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-sig-'));
    tmpDirRef.dir = tmpDir;
    fs.writeFileSync(join(tmpDir, 'nonfirmato.p7m'), 'dummy');

    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      channelType: 'SEND',
      channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], wizSingleMode: true, physicalAddressConfig: SEND_ADDRESS_CFG },
    });
    // 4 chiamate sequenziali a recipientRepo.find dentro launch() per SEND
    // singolo: (1) verifica firma sincrona, (2) findMissingAttachments
    // dentro checkAttachmentsBlocking, (3) controllo doppio invio (qui senza
    // allegato risolto: nessuna impronta, nessuna query), (4) recipients
    // principali del lancio.
    mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1', extraData: { doc: 'nonfirmato.p7m' } }]);
    mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1' }]);
    mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', extraData: {} }]);
    mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1', extraData: SEND_ADDRESS_EXTRA }]);
    mockSignatureVerificationService.verify.mockResolvedValueOnce({ valid: false, reason: 'CA non riconosciuta' });
    mockAttemptRepo.createQueryBuilder.mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      returning: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }] }),
    });

    try {
      const result = await service.launch('c-send-single', ADMIN_REQUESTER);

      expect(result.blocked).toBeUndefined();
      expect(result.signatureWarning).toContain('CA non riconosciuta');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  describe('launch(): doppio invio SEND (CF + hash allegati, 30 giorni)', () => {
    const CF = 'RSSMRA80A01H501U';
    const setup = (channelType = 'SEND') => {
      const tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-dup-'));
      tmpDirRef.dir = tmpDir;
      fs.writeFileSync(join(tmpDir, 'atto.pdf'), 'stesso atto');
      fs.writeFileSync(join(tmpDir, 'vecchio.pdf'), 'stesso atto');
      mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({
        ...mockCampaign,
        id: 'c-new',
        channelType,
        channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Atto' }], wizSingleMode: true, physicalAddressConfig: SEND_ADDRESS_CFG },
      });
      mockSignatureVerificationService.verify.mockResolvedValue({ valid: true });
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1', extraData: { doc: 'atto.pdf' } }]);
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1' }]);
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1', codiceFiscale: CF, extraData: { doc: 'atto.pdf' } }]);
      return tmpDir;
    };
    const previousRow = (over: Record<string, unknown>) => ({
      id: 'old-r', codice_fiscale: CF, extra_data: { doc: 'vecchio.pdf' },
      campaign_id: 'c-old', campaign_name: 'Invio singolo a ROSSI MARIO',
      channel_config: { attachments: [{ key: 'doc', label: 'Atto' }] }, created_at: new Date('2026-12-01T09:00:00Z'), ...over,
    });

    it('stesso CF + stesso file già notificato (impronta calcolata al volo) → bloccato, bozza', async () => {
      const tmpDir = setup();
      mockRecipientRepo.query.mockImplementation(async (sql: string) => (sql.includes('SELECT') ? [previousRow({})] : []));
      try {
        const result = await service.launch('c-new', ADMIN_REQUESTER);
        expect(result.blocked).toBe(true);
        expect(result.code).toBe('DUPLICATE_ATTACHMENTS');
        expect(result.message).toContain(`${CF}: già inviato con «Invio singolo a ROSSI MARIO»`);
        expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-new' }, { status: CampaignStatus.DRAFT });
        // Nessun hash salvato: solo la SELECT degli invii precedenti.
        expect(mockRecipientRepo.query.mock.calls.every(([sql]: [string]) => !sql.includes('UPDATE'))).toBe(true);
      } finally {
        mockRecipientRepo.query.mockReset().mockResolvedValue([]);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('solo uno degli allegati di un invio precedente → bloccato', async () => {
      const tmpDir = setup();
      fs.writeFileSync(join(tmpDir, 'informativa.pdf'), 'altra pagina');
      mockRecipientRepo.query.mockImplementation(async (sql: string) => (sql.includes('SELECT') ? [previousRow({
        extra_data: { doc: 'vecchio.pdf', doc2: 'informativa.pdf' },
        channel_config: { attachments: [{ key: 'doc', label: 'Atto' }, { key: 'doc2', label: 'Informativa' }] },
      })] : []));
      try {
        const result = await service.launch('c-new', ADMIN_REQUESTER);
        expect(result.code).toBe('DUPLICATE_ATTACHMENTS');
      } finally {
        mockRecipientRepo.query.mockReset().mockResolvedValue([]);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('stesso CF, documento diverso → nessun blocco', async () => {
      const tmpDir = setup();
      fs.writeFileSync(join(tmpDir, 'vecchio.pdf'), 'altro atto');
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1', extraData: SEND_ADDRESS_EXTRA }]);
      mockAttemptRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(), into: jest.fn().mockReturnThis(), values: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(), execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }] }),
      });
      mockRecipientRepo.query.mockImplementation(async (sql: string) => (sql.includes('SELECT') ? [previousRow({})] : []));
      try {
        const result = await service.launch('c-new', ADMIN_REQUESTER);
        expect(result.blocked).toBeUndefined();
      } finally {
        mockRecipientRepo.query.mockReset().mockResolvedValue([]);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('query: solo SEND, non test, non bozza, destinatari non falliti, 30 giorni', async () => {
      const tmpDir = setup();
      mockRecipientRepo.query.mockImplementation(async (sql: string) => (sql.includes('SELECT') ? [previousRow({})] : []));
      try {
        await service.launch('c-new', ADMIN_REQUESTER);
        const [sql, params] = mockRecipientRepo.query.mock.calls.find(([q]: [string]) => q.includes('SELECT'))!;
        expect(sql).toContain("c.channel_type = 'SEND'");
        expect(sql).toContain('c.is_test = false');
        expect(sql).toContain("c.status <> 'draft'");
        expect(sql).toContain("r.status NOT IN ('failed', 'cancelled', 'skipped')");
        expect(sql).toContain("last.send_status IN ('CANCELLED', 'REFUSED')");
        expect(sql).toContain("last.response_payload ? 'cancellationRequestedAt'");
        expect(params).toEqual([[CF], 'c-new', 30]);
      } finally {
        mockRecipientRepo.query.mockReset().mockResolvedValue([]);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('codice avviso pagoPA già usato da un\'altra campagna SEND → bloccato prima di SEND (409 DUPLICATED), bozza', async () => {
      const paymentConfig = { enabled: true, amountColumn: 'importo', amountType: 'euro', noticeNumberColumn: 'iuv', payeeFiscalCodeType: 'static', payeeFiscalCodeStatic: '00000000001' };
      const tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-iuv-'));
      tmpDirRef.dir = tmpDir;
      fs.writeFileSync(join(tmpDir, 'atto.pdf'), 'atto nuovo');
      mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({
        ...mockCampaign,
        id: 'c-new',
        channelType: 'SEND',
        channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Atto' }], wizSingleMode: true, physicalAddressConfig: SEND_ADDRESS_CFG, paymentConfig },
      });
      mockSignatureVerificationService.verify.mockResolvedValue({ valid: true });
      const extra = { doc: 'atto.pdf', iuv: '301000000000000001', importo: '10,00', ...SEND_ADDRESS_EXTRA };
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1', extraData: extra }]);
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1' }]);
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1', codiceFiscale: CF, extraData: extra }]);
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1', codiceFiscale: CF, extraData: extra }]);
      // Campagna precedente: colonna con altro nome, codice con spazi.
      mockRecipientRepo.query.mockImplementation(async (sql: string) => (sql.includes('noticeNumberColumn') ? [{
        codice_fiscale: 'BNCLGU80A01H501X', full_name: null, email: null, pec: null,
        extra_data: { IUV: '3010 0000 0000 0000 01', importo: '5' },
        campaign_name: 'TARI 2025', channel_config: { paymentConfig: { ...paymentConfig, noticeNumberColumn: 'IUV' } },
      }] : []));
      try {
        const result = await service.launch('c-new', ADMIN_REQUESTER);
        expect(result.blocked).toBe(true);
        expect(result.code).toBe('DUPLICATE_NOTICE_CODE');
        expect(result.message).toContain(`${CF}: codice avviso 301000000000000001 già usato in «TARI 2025»`);
        expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-new' }, { status: CampaignStatus.DRAFT });
        const [, params] = mockRecipientRepo.query.mock.calls.find(([q]: [string]) => q.includes('noticeNumberColumn'))!;
        expect(params).toEqual([['301000000000000001'], ['r1']]);
      } finally {
        mockRecipientRepo.query.mockReset().mockResolvedValue([]);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('oggetto SEND oltre 134 caratteri → rifiutato al lancio, bozza', async () => {
      mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({
        ...mockCampaign,
        channelType: 'SEND',
        channelConfig: { protocolla: true, subject: 'x'.repeat(135), attachments: [{ key: 'doc', label: 'Atto' }] },
      });
      await expect(service.launch('c-new', ADMIN_REQUESTER)).rejects.toThrow('Oggetto SEND troppo lungo: 135 caratteri');
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-new' }, { status: CampaignStatus.DRAFT });
    });
  });

  it('launch(): SEND singolo con obbligo di firma attivo → bloccato, non solo warning', async () => {
    const tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-sig-'));
    tmpDirRef.dir = tmpDir;
    fs.writeFileSync(join(tmpDir, 'nonfirmato.pdf'), 'dummy');
    mockSettings.get.mockImplementation(async (key?: string) => (key === 'send.requireSignedAttachments' ? true : null));

    mockCampaignQb.execute.mockResolvedValueOnce({ affected: 1 });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      channelType: 'SEND',
      channelConfig: { protocolla: true, attachments: [{ key: 'doc', label: 'Documento' }], wizSingleMode: true },
    });
    mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1', extraData: { doc: 'nonfirmato.pdf' } }]);
    mockSignatureVerificationService.verify.mockResolvedValueOnce({ valid: false, reason: 'firma assente' });

    try {
      const result = await service.launch('c-send-single-req', ADMIN_REQUESTER);

      expect(result.blocked).toBe(true);
      expect(result.code).toBe('UNSIGNED_ATTACHMENTS');
      expect(result.message).toContain('firma assente');
      expect(result.signatureWarning).toBeUndefined();
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-send-single-req' }, { status: CampaignStatus.DRAFT });
    } finally {
      mockSettings.get.mockImplementation(async () => null);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('uploadCsv uses increment for totalRecipients instead of update (no overwrite)', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
    await expect(
      service.uploadCsv('no-campaign', '/tmp/nonexistent.csv'),
    ).rejects.toThrow(NotFoundException);
    expect(mockCampaignRepo.increment).not.toHaveBeenCalled();
  });

  it('uploadCsv SEND: riporta signatureCheck sui destinatari ricreati con gli stessi allegati', async () => {
    const tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'upload-csv-'));
    const csvPath = join(tmpDir, 'r.csv');
    fs.writeFileSync(csvPath, 'codice_fiscale,doc\nRSSMRA80A01H501U,A.pdf\nVRDLGU80A01H501U,NUOVO.pdf\n');
    const check = { valid: false, reason: 'non firmato', checkedAt: '2026-10-15T10:00:00.000Z' };
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({
      ...mockCampaign,
      status: CampaignStatus.DRAFT,
      channelType: 'SEND',
      channelConfig: { attachments: [{ key: 'doc', label: 'Documento' }] },
    });
    mockRecipientRepo.find.mockResolvedValueOnce([{ extraData: { doc: 'A.pdf' }, signatureCheck: check }]);

    await service.uploadCsv('uuid-1', csvPath);

    const saved = mockRecipientRepo.save.mock.calls.at(-1)![0] as Partial<Recipient>[];
    expect(saved.find((r) => r.extraData?.['doc'] === 'A.pdf')?.signatureCheck).toEqual(check);
    expect(saved.find((r) => r.extraData?.['doc'] === 'NUOVO.pdf')?.signatureCheck).toBeNull();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('getStats calcola aggregati corretti', async () => {
    mockRecipientRepo.find.mockResolvedValueOnce([
      { downloadCount: 2, lastDownloadedAt: new Date('2026-06-26') },
      { downloadCount: 0, lastDownloadedAt: null },
    ]);
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, totalRecipients: 2, sentCount: 2 });

    const stats = await service.getStats('uuid-1');

    expect(stats).toEqual({
      campaignId: 'uuid-1',
      totalRecipients: 2,
      totalSent: 2,
      totalDownloaded: 1,
      downloadPercentage: 50,
      lastDownloadAt: new Date('2026-06-26'),
    });
  });

  it('getStats lancia NotFoundException se la campagna non esiste', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
    await expect(service.getStats('no-exist')).rejects.toThrow(NotFoundException);
  });

  it('getRecipientStats pagina i risultati e seleziona i nuovi campi', async () => {
    const qb: any = {};
    ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getManyAndCount = jest.fn().mockResolvedValue([
      [{ id: 'r1', fullName: 'Mario Rossi', codiceFiscale: 'AAA1', email: null, pec: null, status: 'sent', downloadCount: 0, firstDownloadedAt: null, lastDownloadedAt: null, attachmentDeletedAt: null }],
      1,
    ]);
    mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);

    const page = await service.getRecipientStats('uuid-1', 1, 20);

    expect(mockRecipientRepo.createQueryBuilder).toHaveBeenCalledWith('r');
    expect(qb.where).toHaveBeenCalledWith('r.campaignId = :campaignId', { campaignId: 'uuid-1' });
    expect(qb.andWhere).not.toHaveBeenCalled();
    expect(qb.skip).toHaveBeenCalledWith(0);
    expect(qb.take).toHaveBeenCalledWith(20);
    expect(page).toEqual({ campaignId: 'uuid-1', page: 1, pageSize: 20, total: 1, items: expect.any(Array) });
  });

  it('getRecipientStats applica il filtro search su fullName o codiceFiscale', async () => {
    const qb: any = {};
    ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
    mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);

    await service.getRecipientStats('uuid-1', 1, 20, 'rossi');

    expect(qb.andWhere).toHaveBeenCalledWith(
      `(unaccent(lower(r.fullName)) LIKE unaccent(lower(:search)) OR r.codiceFiscale ILIKE :search OR ${identifierSearchSql('r', 'CAST(:searchExtCol AS text)', 'search')})`,
      { search: '%rossi%', searchExtCol: 'external_id' },
    );
  });

  it('getRecipientStats applica il filtro status su recipient.status', async () => {
    const qb: any = {};
    ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
    mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);

    await service.getRecipientStats('uuid-1', 1, 20, undefined, 'failed');

    expect(qb.andWhere).toHaveBeenCalledWith('r.status = :status', { status: 'failed' });
  });

  it('getRecipientStats applica il filtro deliveryStatus via EXISTS sull\'ultimo attempt (send_status o postal_status)', async () => {
    const qb: any = {};
    ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
    mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);

    await service.getRecipientStats('uuid-1', 1, 20, undefined, undefined, 'ACCEPTED');

    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('na.send_status = :deliveryStatus OR na.postal_status = :deliveryStatus'),
      { deliveryStatus: 'ACCEPTED' },
    );
  });

  it('getRecipientStats applica il filtro postalDeliveryStatus="AppIoSostituito" su na.postal_status, mai su na.postal_delivery_status (sempre NULL per questo bucket)', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'POSTAL' });
    const qb: any = {};
    ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
    mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);

    await service.getRecipientStats('uuid-1', 1, 20, undefined, undefined, undefined, undefined, undefined, 'AppIoSostituito');

    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining(`na.postal_status = 'AppIoSostituito'`),
      { campaignChannelType: 'POSTAL' },
    );
  });

  it('getRecipientStats applica il filtro postalDeliveryStatus="NonTracciato" (nessuna AR: postal_delivery_status resta sempre NULL)', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'POSTAL' });
    const qb: any = {};
    ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
    mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);

    await service.getRecipientStats('uuid-1', 1, 20, undefined, undefined, undefined, undefined, undefined, 'NonTracciato');

    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('na.postal_delivery_status IS NULL'),
      { campaignChannelType: 'POSTAL' },
    );
  });

  it('getRecipientStats applica i tag "diverted"+"appio" come due andWhere separati (AND, non OR)', async () => {
    const qb: any = {};
    ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
    mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);

    await service.getRecipientStats('uuid-1', 1, 20, undefined, undefined, undefined, ['diverted', 'appio']);

    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining(`r.inad_check->>'diverted')::boolean = true`));
    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining(`response_payload -> 'appIo' IS NOT NULL`));
    // "primary" non richiesto: nessun andWhere sul suo pattern COALESCE.
    expect(qb.andWhere).not.toHaveBeenCalledWith(expect.stringContaining('COALESCE'));
  });

  it('getRecipientStats applica il tag "primary" (non dirottato)', async () => {
    const qb: any = {};
    ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
    mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);

    await service.getRecipientStats('uuid-1', 1, 20, undefined, undefined, undefined, ['primary']);

    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('COALESCE'));
  });

  it('bug reale: hasDownload yes/no e "Senza download" contano anche i DownloadEvent (Portale, App IO), non solo download_count', async () => {
    const qb: any = {};
    ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
    mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);

    const hasDownload = '(r.download_count > 0 OR EXISTS (SELECT 1 FROM download_events de_x WHERE de_x.recipient_id = r.id))';

    await service.getRecipientStats('uuid-1', 1, 20, undefined, undefined, undefined, undefined, 'yes');
    expect(qb.andWhere).toHaveBeenLastCalledWith(hasDownload);

    await service.getRecipientStats('uuid-1', 1, 20, undefined, undefined, undefined, undefined, 'no');
    expect(qb.andWhere).toHaveBeenLastCalledWith(`NOT ${hasDownload}`);

    await service.getRecipientStats('uuid-1', 1, 20, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, '__DOWNLOAD_NONE__');
    expect(qb.andWhere).toHaveBeenLastCalledWith(`NOT ${hasDownload}`);
  });

  it('getRecipientStats mostra come download il massimo tra download_count e numero di DownloadEvent', async () => {
    const qb: any = {};
    ['select', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getManyAndCount = jest.fn().mockResolvedValue([[
      { id: 'r-portale', downloadCount: 0 },
      { id: 'r-link', downloadCount: 2 },
    ], 2]);
    mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);
    mockAttemptRepo.find = jest.fn().mockResolvedValue([]);
    mockDownloadEventRepo.find = jest.fn().mockResolvedValue([
      { recipientId: 'r-portale' }, { recipientId: 'r-portale' }, { recipientId: 'r-portale' },
      { recipientId: 'r-link' },
    ]);

    const page = await service.getRecipientStats('uuid-1', 1, 20);

    expect(page.items.map((i) => i.downloadCount)).toEqual([3, 2]);
  });

  describe('CampaignsService.getRecipientFilterOptions', () => {
    it('ritorna gli status e i deliveryStatus distinti realmente presenti per la campagna', async () => {
      const statusQb: any = {};
      ['select', 'addSelect', 'where', 'groupBy'].forEach((m) => { statusQb[m] = jest.fn().mockReturnValue(statusQb); });
      statusQb.getRawMany = jest.fn().mockResolvedValue([{ value: 'sent', count: '10' }, { value: 'failed', count: '5' }]);

      const deliveryQb: any = {};
      ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy'].forEach((m) => { deliveryQb[m] = jest.fn().mockReturnValue(deliveryQb); });
      deliveryQb.getRawMany = jest.fn().mockResolvedValue([{ value: 'ACCEPTED', count: '12' }, { value: 'DELIVERED', count: '20' }]);

      const postalDeliveryQb: any = {};
      ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy'].forEach((m) => { postalDeliveryQb[m] = jest.fn().mockReturnValue(postalDeliveryQb); });
      postalDeliveryQb.getRawMany = jest.fn().mockResolvedValue([{ value: 'CONSEGNATO', count: '15' }]);

      const pendingQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { pendingQb[m] = jest.fn().mockReturnValue(pendingQb); });
      pendingQb.getCount = jest.fn().mockResolvedValue(0);

      const pendingPostalDeliveryQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { pendingPostalDeliveryQb[m] = jest.fn().mockReturnValue(pendingPostalDeliveryQb); });
      pendingPostalDeliveryQb.getCount = jest.fn().mockResolvedValue(0);

      const appIoSostituitoQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { appIoSostituitoQb[m] = jest.fn().mockReturnValue(appIoSostituitoQb); });
      appIoSostituitoQb.getCount = jest.fn().mockResolvedValue(0);

      const downloadComboQb: any = {};
      ['select', 'addSelect', 'innerJoin', 'where', 'groupBy'].forEach((m) => { downloadComboQb[m] = jest.fn().mockReturnValue(downloadComboQb); });
      downloadComboQb.getRawMany = jest.fn().mockResolvedValue([]);

      const notDownloadedQb: any = {};
      ['where', 'andWhere'].forEach((m) => { notDownloadedQb[m] = jest.fn().mockReturnValue(notDownloadedQb); });
      notDownloadedQb.getCount = jest.fn().mockResolvedValue(0);

      mockRecipientRepo.createQueryBuilder = jest.fn()
        .mockReturnValueOnce(statusQb)
        .mockReturnValueOnce(deliveryQb)
        .mockReturnValueOnce(postalDeliveryQb)
        .mockReturnValueOnce(pendingQb)
        .mockReturnValueOnce(pendingPostalDeliveryQb)
        .mockReturnValueOnce(appIoSostituitoQb)
        .mockReturnValueOnce(downloadComboQb)
        .mockReturnValueOnce(notDownloadedQb);

      const result = await service.getRecipientFilterOptions('uuid-1');

      expect(result).toEqual({
        statuses: [{ value: 'sent', count: 10 }, { value: 'failed', count: 5 }],
        deliveryStatuses: [{ value: 'ACCEPTED', count: 12 }, { value: 'DELIVERED', count: 20 }],
        postalDeliveryStatuses: [{ value: 'CONSEGNATO', count: 15 }],
        posteCheckedCount: 0,
        resentCount: 0,
        downloadChannelCombos: [],
      });
      // "Senza download" coerente con le combinazioni canale: niente eventi e contatore a zero.
      expect(notDownloadedQb.andWhere).toHaveBeenCalledWith(
        'NOT (r.download_count > 0 OR EXISTS (SELECT 1 FROM download_events de_x WHERE de_x.recipient_id = r.id))',
      );
    });

    it('aggiunge un bucket "AppIoSostituito" distinto quando alcuni destinatari POSTAL sono stati sostituiti da App IO esclusiva', async () => {
      const statusQb: any = {};
      ['select', 'addSelect', 'where', 'groupBy'].forEach((m) => { statusQb[m] = jest.fn().mockReturnValue(statusQb); });
      statusQb.getRawMany = jest.fn().mockResolvedValue([]);

      const deliveryQb: any = {};
      ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy'].forEach((m) => { deliveryQb[m] = jest.fn().mockReturnValue(deliveryQb); });
      deliveryQb.getRawMany = jest.fn().mockResolvedValue([]);

      const postalDeliveryQb: any = {};
      ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy'].forEach((m) => { postalDeliveryQb[m] = jest.fn().mockReturnValue(postalDeliveryQb); });
      postalDeliveryQb.getRawMany = jest.fn().mockResolvedValue([{ value: 'Consegnato', count: '11' }]);

      const pendingQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { pendingQb[m] = jest.fn().mockReturnValue(pendingQb); });
      pendingQb.getCount = jest.fn().mockResolvedValue(0);

      const pendingPostalDeliveryQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { pendingPostalDeliveryQb[m] = jest.fn().mockReturnValue(pendingPostalDeliveryQb); });
      pendingPostalDeliveryQb.getCount = jest.fn().mockResolvedValue(0);

      const appIoSostituitoQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { appIoSostituitoQb[m] = jest.fn().mockReturnValue(appIoSostituitoQb); });
      appIoSostituitoQb.getCount = jest.fn().mockResolvedValue(6);

      const downloadComboQb: any = {};
      ['select', 'addSelect', 'innerJoin', 'where', 'groupBy'].forEach((m) => { downloadComboQb[m] = jest.fn().mockReturnValue(downloadComboQb); });
      downloadComboQb.getRawMany = jest.fn().mockResolvedValue([]);

      const notDownloadedQb: any = {};
      ['where', 'andWhere'].forEach((m) => { notDownloadedQb[m] = jest.fn().mockReturnValue(notDownloadedQb); });
      notDownloadedQb.getCount = jest.fn().mockResolvedValue(0);

      mockRecipientRepo.createQueryBuilder = jest.fn()
        .mockReturnValueOnce(statusQb)
        .mockReturnValueOnce(deliveryQb)
        .mockReturnValueOnce(postalDeliveryQb)
        .mockReturnValueOnce(pendingQb)
        .mockReturnValueOnce(pendingPostalDeliveryQb)
        .mockReturnValueOnce(appIoSostituitoQb)
        .mockReturnValueOnce(downloadComboQb)
        .mockReturnValueOnce(notDownloadedQb);

      const result = await service.getRecipientFilterOptions('uuid-1');

      expect(result.postalDeliveryStatuses).toEqual(expect.arrayContaining([
        { value: 'Consegnato', count: 11 },
        { value: 'AppIoSostituito', count: 6 },
      ]));
    });

    it('bucket "NonTracciato" (mai "In corso") per una campagna Ordinaria: nessuna AR, nessun evento di consegna arriverà mai', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'POSTAL', channelConfig: { postalServiceType: 'Lettera' } });

      const statusQb: any = {};
      ['select', 'addSelect', 'where', 'groupBy'].forEach((m) => { statusQb[m] = jest.fn().mockReturnValue(statusQb); });
      statusQb.getRawMany = jest.fn().mockResolvedValue([]);

      const deliveryQb: any = {};
      ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy'].forEach((m) => { deliveryQb[m] = jest.fn().mockReturnValue(deliveryQb); });
      deliveryQb.getRawMany = jest.fn().mockResolvedValue([]);

      const postalDeliveryQb: any = {};
      ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy'].forEach((m) => { postalDeliveryQb[m] = jest.fn().mockReturnValue(postalDeliveryQb); });
      postalDeliveryQb.getRawMany = jest.fn().mockResolvedValue([]);

      const pendingQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { pendingQb[m] = jest.fn().mockReturnValue(pendingQb); });
      pendingQb.getCount = jest.fn().mockResolvedValue(0);

      const pendingPostalDeliveryQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { pendingPostalDeliveryQb[m] = jest.fn().mockReturnValue(pendingPostalDeliveryQb); });
      pendingPostalDeliveryQb.getCount = jest.fn().mockResolvedValue(11);

      const appIoSostituitoQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { appIoSostituitoQb[m] = jest.fn().mockReturnValue(appIoSostituitoQb); });
      appIoSostituitoQb.getCount = jest.fn().mockResolvedValue(0);

      const downloadComboQb: any = {};
      ['select', 'addSelect', 'innerJoin', 'where', 'groupBy'].forEach((m) => { downloadComboQb[m] = jest.fn().mockReturnValue(downloadComboQb); });
      downloadComboQb.getRawMany = jest.fn().mockResolvedValue([]);

      const notDownloadedQb: any = {};
      ['where', 'andWhere'].forEach((m) => { notDownloadedQb[m] = jest.fn().mockReturnValue(notDownloadedQb); });
      notDownloadedQb.getCount = jest.fn().mockResolvedValue(0);

      const divertedQb: any = {};
      ['where', 'andWhere'].forEach((m) => { divertedQb[m] = jest.fn().mockReturnValue(divertedQb); });
      divertedQb.getCount = jest.fn().mockResolvedValue(0);

      mockRecipientRepo.createQueryBuilder = jest.fn()
        .mockReturnValueOnce(statusQb)
        .mockReturnValueOnce(deliveryQb)
        .mockReturnValueOnce(postalDeliveryQb)
        .mockReturnValueOnce(pendingQb)
        .mockReturnValueOnce(pendingPostalDeliveryQb)
        .mockReturnValueOnce(appIoSostituitoQb)
        .mockReturnValueOnce(downloadComboQb)
        .mockReturnValueOnce(notDownloadedQb)
        .mockReturnValueOnce(divertedQb);

      const result = await service.getRecipientFilterOptions('uuid-1');

      expect(result.postalDeliveryStatuses).toEqual([{ value: 'NonTracciato', count: 11 }]);
    });

    it('AR presente (Raccomandata + checkbox): resta bucket "In corso" (sentinel pending), mai NonTracciato', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'POSTAL', channelConfig: { postalServiceType: 'RaccomandataMarket', postalReturnReceipt: true } });

      const statusQb: any = {};
      ['select', 'addSelect', 'where', 'groupBy'].forEach((m) => { statusQb[m] = jest.fn().mockReturnValue(statusQb); });
      statusQb.getRawMany = jest.fn().mockResolvedValue([]);

      const deliveryQb: any = {};
      ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy'].forEach((m) => { deliveryQb[m] = jest.fn().mockReturnValue(deliveryQb); });
      deliveryQb.getRawMany = jest.fn().mockResolvedValue([]);

      const postalDeliveryQb: any = {};
      ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy'].forEach((m) => { postalDeliveryQb[m] = jest.fn().mockReturnValue(postalDeliveryQb); });
      postalDeliveryQb.getRawMany = jest.fn().mockResolvedValue([]);

      const pendingQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { pendingQb[m] = jest.fn().mockReturnValue(pendingQb); });
      pendingQb.getCount = jest.fn().mockResolvedValue(0);

      const pendingPostalDeliveryQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { pendingPostalDeliveryQb[m] = jest.fn().mockReturnValue(pendingPostalDeliveryQb); });
      pendingPostalDeliveryQb.getCount = jest.fn().mockResolvedValue(4);

      const appIoSostituitoQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { appIoSostituitoQb[m] = jest.fn().mockReturnValue(appIoSostituitoQb); });
      appIoSostituitoQb.getCount = jest.fn().mockResolvedValue(0);

      const downloadComboQb: any = {};
      ['select', 'addSelect', 'innerJoin', 'where', 'groupBy'].forEach((m) => { downloadComboQb[m] = jest.fn().mockReturnValue(downloadComboQb); });
      downloadComboQb.getRawMany = jest.fn().mockResolvedValue([]);

      const notDownloadedQb: any = {};
      ['where', 'andWhere'].forEach((m) => { notDownloadedQb[m] = jest.fn().mockReturnValue(notDownloadedQb); });
      notDownloadedQb.getCount = jest.fn().mockResolvedValue(0);

      const divertedQb: any = {};
      ['where', 'andWhere'].forEach((m) => { divertedQb[m] = jest.fn().mockReturnValue(divertedQb); });
      divertedQb.getCount = jest.fn().mockResolvedValue(0);

      mockRecipientRepo.createQueryBuilder = jest.fn()
        .mockReturnValueOnce(statusQb)
        .mockReturnValueOnce(deliveryQb)
        .mockReturnValueOnce(postalDeliveryQb)
        .mockReturnValueOnce(pendingQb)
        .mockReturnValueOnce(pendingPostalDeliveryQb)
        .mockReturnValueOnce(appIoSostituitoQb)
        .mockReturnValueOnce(downloadComboQb)
        .mockReturnValueOnce(notDownloadedQb)
        .mockReturnValueOnce(divertedQb);

      const result = await service.getRecipientFilterOptions('uuid-1');

      expect(result.postalDeliveryStatuses).toEqual([{ value: '__POSTAL_DELIVERY_PENDING__', count: 4 }]);
    });

    it('POSTAL: dirottati nel bucket "DirottatoAPec" di Recapito Poste; in Stato documento contano come esito legale (consegnato via PEC)', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'POSTAL' });

      const statusQb: any = {};
      ['select', 'addSelect', 'where', 'groupBy'].forEach((m) => { statusQb[m] = jest.fn().mockReturnValue(statusQb); });
      statusQb.getRawMany = jest.fn().mockResolvedValue([]);

      const deliveryQb: any = {};
      ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy'].forEach((m) => { deliveryQb[m] = jest.fn().mockReturnValue(deliveryQb); });
      deliveryQb.getRawMany = jest.fn().mockResolvedValue([]);

      const postalDeliveryQb: any = {};
      ['select', 'addSelect', 'leftJoin', 'where', 'andWhere', 'groupBy'].forEach((m) => { postalDeliveryQb[m] = jest.fn().mockReturnValue(postalDeliveryQb); });
      postalDeliveryQb.getRawMany = jest.fn().mockResolvedValue([]);

      const pendingQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { pendingQb[m] = jest.fn().mockReturnValue(pendingQb); });
      pendingQb.getCount = jest.fn().mockResolvedValue(0);

      const pendingPostalDeliveryQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { pendingPostalDeliveryQb[m] = jest.fn().mockReturnValue(pendingPostalDeliveryQb); });
      pendingPostalDeliveryQb.getCount = jest.fn().mockResolvedValue(0);

      const appIoSostituitoQb: any = {};
      ['leftJoin', 'where', 'andWhere'].forEach((m) => { appIoSostituitoQb[m] = jest.fn().mockReturnValue(appIoSostituitoQb); });
      appIoSostituitoQb.getCount = jest.fn().mockResolvedValue(0);

      const downloadComboQb: any = {};
      ['select', 'addSelect', 'innerJoin', 'where', 'groupBy'].forEach((m) => { downloadComboQb[m] = jest.fn().mockReturnValue(downloadComboQb); });
      downloadComboQb.getRawMany = jest.fn().mockResolvedValue([]);

      const notDownloadedQb: any = {};
      ['where', 'andWhere'].forEach((m) => { notDownloadedQb[m] = jest.fn().mockReturnValue(notDownloadedQb); });
      notDownloadedQb.getCount = jest.fn().mockResolvedValue(0);

      const divertedQb: any = {};
      ['where', 'andWhere'].forEach((m) => { divertedQb[m] = jest.fn().mockReturnValue(divertedQb); });
      divertedQb.getCount = jest.fn().mockResolvedValue(528);

      mockRecipientRepo.createQueryBuilder = jest.fn()
        .mockReturnValueOnce(statusQb)
        .mockReturnValueOnce(deliveryQb)
        .mockReturnValueOnce(postalDeliveryQb)
        .mockReturnValueOnce(pendingQb)
        .mockReturnValueOnce(pendingPostalDeliveryQb)
        .mockReturnValueOnce(appIoSostituitoQb)
        .mockReturnValueOnce(downloadComboQb)
        .mockReturnValueOnce(notDownloadedQb)
        .mockReturnValueOnce(divertedQb);

      mockRecipientRepo.query.mockResolvedValueOnce([{ value: 'delivered', count: 528 }]);
      const result = await service.getRecipientFilterOptions('uuid-1');

      expect(result.deliveryStatuses).toEqual([{ value: 'delivered', count: 528 }]);
      expect(result.postalDeliveryStatuses).toEqual(expect.arrayContaining([{ value: 'DirottatoAPec', count: 528 }]));
    });
  });

  describe('CampaignsService.getRecipientStats — colonne SEND', () => {
    it('include iun/protocollo/stato SEND per l\'ultimo attempt di ciascun destinatario', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ id: 'camp-1', channelType: 'SEND' });
      const mockQb = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([
          [{ id: 'r1', fullName: 'Mario Rossi', codiceFiscale: 'RSSMRA85M01H501Z', email: null, pec: null, status: 'sent', downloadCount: 0, firstDownloadedAt: null, lastDownloadedAt: null, attachmentDeletedAt: null }],
          1,
        ]),
      };
      mockRecipientRepo.createQueryBuilder.mockReturnValue(mockQb);
      mockAttemptRepo.find.mockResolvedValueOnce([
        { recipientId: 'r1', attemptNumber: 1, iun: null, sendStatus: null, sendStatusUpdatedAt: null, protocolNumber: 55, protocolYear: 2026 },
        { recipientId: 'r1', attemptNumber: 2, iun: 'ABCD-1234', sendStatus: 'ACCEPTED', sendStatusUpdatedAt: new Date('2026-07-11T08:00:00Z'), protocolNumber: 56, protocolYear: 2026 },
      ]);

      const result = await service.getRecipientStats('camp-1', 1, 50);

      expect(result.items[0]).toMatchObject({
        id: 'r1',
        iun: 'ABCD-1234',
        sendStatus: 'ACCEPTED',
        protocolNumber: 56,
        protocolYear: 2026,
      });
    });

    it('non aggiunge campi SEND per campagne di altri canali', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ id: 'camp-2', channelType: 'EMAIL' });
      const mockQb = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([
          [{ id: 'r2', fullName: 'Luigi Bianchi', codiceFiscale: 'BNCLGU80A01H501Y', email: 'l@b.it', pec: null, status: 'sent', downloadCount: 1, firstDownloadedAt: null, lastDownloadedAt: null, attachmentDeletedAt: null }],
          1,
        ]),
      };
      mockRecipientRepo.createQueryBuilder.mockReturnValue(mockQb);

      const result = await service.getRecipientStats('camp-2', 1, 50);

      expect(result.items[0].iun).toBeUndefined();
    });

    it('trova il protocolNumber anche per un destinatario dirottato da INAD su un canale diverso da quello di campagna (POSTAL->PEC)', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ id: 'camp-3', channelType: 'POSTAL', channelConfig: { protocolla: true } });
      const mockQb = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([
          [{ id: 'r3', fullName: 'Anna Verdi', codiceFiscale: 'VRDNNA80A01H501Z', email: null, pec: 'anna@pec.it', status: 'sent', downloadCount: 0, firstDownloadedAt: null, lastDownloadedAt: null, attachmentDeletedAt: null }],
          1,
        ]),
      };
      mockRecipientRepo.createQueryBuilder.mockReturnValue(mockQb);
      // Attempt reale: dirottato da INAD, channelType='PEC' mentre la campagna è POSTAL.
      mockAttemptRepo.find.mockResolvedValueOnce([
        { recipientId: 'r3', channelType: 'PEC', attemptNumber: 1, protocolNumber: 999, protocolYear: 2026 },
      ]);

      const result = await service.getRecipientStats('camp-3', 1, 50);

      // La query attempt non deve filtrare per channelType di campagna: un
      // destinatario dirottato da INAD ha channelType diverso (PEC) da
      // campaign.channelType (POSTAL) sul suo attempt reale.
      expect(mockAttemptRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.not.objectContaining({ channelType: expect.anything() }) }),
      );
      expect(result.items[0]).toMatchObject({ id: 'r3', protocolNumber: 999, protocolYear: 2026 });
    });
  });

  it('assertDraftForAttachments passa per campagna DRAFT', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, status: CampaignStatus.DRAFT });
    await expect(service.assertDraftForAttachments('uuid-1')).resolves.toBeUndefined();
  });

  it('assertDraftForAttachments lancia BadRequestException se la firma remota è in corso', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, status: CampaignStatus.DRAFT });
    mockRemoteSignJobRepo.exists.mockResolvedValueOnce(true);
    await expect(service.assertDraftForAttachments('uuid-1')).rejects.toThrow(
      'Firma remota in corso: attendi la fine prima di caricare allegati.',
    );
  });

  it('assertDraftForAttachments lancia BadRequestException per campagna QUEUED', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, status: CampaignStatus.QUEUED });
    await expect(service.assertDraftForAttachments('uuid-1')).rejects.toThrow(BadRequestException);
  });

  it('assertDraftForAttachments lancia NotFoundException se la campagna non esiste', async () => {
    mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
    await expect(service.assertDraftForAttachments('no-exist')).rejects.toThrow(NotFoundException);
  });

  describe('finalizeAttachments', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-att-'));
      tmpDirRef.dir = tmpDir;
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('estrae i PDF da uno zip e rimuove lo zip', async () => {
      const zip = new AdmZip();
      zip.addFile('avviso_A.pdf', Buffer.from('%PDF-1.4 A'));
      zip.addFile('cartella/avviso_B.pdf', Buffer.from('%PDF-1.4 B'));
      zip.addFile('leggimi.txt', Buffer.from('ignorami'));
      const zipPath = join(tmpDir, 'lotto.zip');
      zip.writeZip(zipPath);

      mockCampaignRepo.findOneBy.mockResolvedValue({ id: 'c1', channelConfig: { allegatoKey: 'allegato' } });
      mockRecipientRepo.find.mockResolvedValue([
        { extraData: { allegato: 'avviso_A.pdf' } },
        { extraData: { allegato: 'avviso_B.pdf' } },
      ]);

      const result = await service.finalizeAttachments('c1', [
        { path: zipPath, originalname: 'lotto.zip' } as any,
      ]);

      expect(fs.existsSync(join(tmpDir, 'avviso_A.pdf'))).toBe(true);
      expect(fs.existsSync(join(tmpDir, 'avviso_B.pdf'))).toBe(true);
      expect(fs.existsSync(zipPath)).toBe(false);
      expect(fs.existsSync(join(tmpDir, 'leggimi.txt'))).toBe(false);
      expect(result.uploaded).toBe(2);
      expect(result.discarded).toBe(0);
    });

    it('scarta i PDF non referenziati da alcun destinatario', async () => {
      for (const name of ['ok1.pdf', 'ok2.pdf', 'orfano1.pdf', 'orfano2.pdf']) {
        fs.writeFileSync(join(tmpDir, name), '%PDF');
      }
      mockCampaignRepo.findOneBy.mockResolvedValue({ id: 'c1', channelConfig: { allegatoKey: 'allegato' } });
      mockRecipientRepo.find.mockResolvedValue([
        { extraData: { allegato: 'ok1.pdf' } },
        { extraData: { allegato: 'ok2.pdf' } },
      ]);

      const result = await service.finalizeAttachments('c1', []);

      expect(result.uploaded).toBe(2);
      expect(result.discarded).toBe(2);
      expect(fs.existsSync(join(tmpDir, 'orfano1.pdf'))).toBe(false);
      expect(fs.existsSync(join(tmpDir, 'ok1.pdf'))).toBe(true);
    });

    it('non scarta gli allegati oltre il primo (multi-allegato per destinatario)', async () => {
      fs.writeFileSync(join(tmpDir, 'TASSA.pdf'), '%PDF');
      fs.writeFileSync(join(tmpDir, 'RUOLO.pdf'), '%PDF');
      mockCampaignRepo.findOneBy.mockResolvedValue({
        id: 'c1',
        channelConfig: {
          attachments: [
            { key: 'tassa', label: 'Tassa' },
            { key: 'ruolo', label: 'Ruolo' },
          ],
        },
      });
      mockRecipientRepo.find.mockResolvedValue([
        { extraData: { tassa: 'TASSA.pdf', ruolo: 'RUOLO.pdf' } },
      ]);

      const result = await service.finalizeAttachments('c1', []);

      expect(fs.existsSync(join(tmpDir, 'TASSA.pdf'))).toBe(true);
      expect(fs.existsSync(join(tmpDir, 'RUOLO.pdf'))).toBe(true);
      expect(result.discarded).toBe(0);
    });

    it('se nessun destinatario referenzia allegati non scarta nulla (safety — bug reale corretto: il docstring lo prometteva, il codice non lo faceva)', async () => {
      // Caso reale: upload di uno ZIP mentre i Recipient non sono ancora
      // sincronizzati in DB (o mappatura colonna/allegatoKey che non
      // combacia) — referenced vuoto svuotava silenziosamente la cartella,
      // "caricati ok X, scartati Y" con Y=tutti, nessun errore visibile.
      fs.writeFileSync(join(tmpDir, 'x.pdf'), '%PDF');
      mockCampaignRepo.findOneBy.mockResolvedValue({ id: 'c1', channelConfig: {} });
      mockRecipientRepo.find.mockResolvedValue([{ extraData: { nota: 'senza pdf' } }]);

      const result = await service.finalizeAttachments('c1', []);
      expect(result.discarded).toBe(0);
      expect(fs.existsSync(join(tmpDir, 'x.pdf'))).toBe(true);
    });

    it('con mappatura esplicita blocca tutto se anche un solo destinatario ha la colonna mappata vuota (bug reale: parser CSV a monte svuotava la colonna, 0 scartati mascherava il problema)', async () => {
      fs.writeFileSync(join(tmpDir, 'ok1.pdf'), '%PDF');
      mockCampaignRepo.findOneBy.mockResolvedValue({
        id: 'c1',
        channelConfig: { attachments: [{ key: 'nomefile', label: 'Avviso' }] },
      });
      mockRecipientRepo.find.mockResolvedValue([
        { extraData: { nomefile: 'ok1.pdf' } },
        { extraData: { nomefile: '' } },
      ]);

      const result = await service.finalizeAttachments('c1', []);

      expect(result.blocked).toBe(true);
      expect(result.message).toContain('1 allegato mancante');
      expect(fs.existsSync(join(tmpDir, 'ok1.pdf'))).toBe(false);
    });

    it('con mappatura esplicita blocca tutto se il file referenziato non è tra quelli caricati', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValue({
        id: 'c1',
        channelConfig: { attachments: [{ key: 'nomefile', label: 'Avviso' }] },
      });
      mockRecipientRepo.find.mockResolvedValue([
        { extraData: { nomefile: 'assente.pdf' } },
      ]);

      const result = await service.finalizeAttachments('c1', []);

      expect(result.blocked).toBe(true);
      expect(result.message).toContain('non trovato tra quelli caricati');
    });

    it('con validate:false (file intermedio di un upload multi-file) non blocca né cancella i file già caricati', async () => {
      // Bug reale: invio singolo SEND con due PDF caricati uno alla volta via
      // chunked upload — il complete del primo file validava entrambi gli slot,
      // trovava il secondo assente, bloccava e CANCELLAVA il primo; il complete
      // del secondo trovava allora il primo assente → upload sempre bloccato.
      fs.writeFileSync(join(tmpDir, 'primo.pdf'), '%PDF');
      mockCampaignRepo.findOneBy.mockResolvedValue({
        id: 'c1',
        channelConfig: { attachments: [{ key: 'a1', label: 'Atto' }, { key: 'a2', label: 'Allegato' }] },
      });
      mockRecipientRepo.find.mockResolvedValue([
        { extraData: { a1: 'primo.pdf', a2: 'secondo.pdf' } },
      ]);

      const partial = await service.finalizeAttachments('c1', [], { validate: false });
      expect(partial.blocked).toBeFalsy();
      expect(fs.existsSync(join(tmpDir, 'primo.pdf'))).toBe(true);

      fs.writeFileSync(join(tmpDir, 'secondo.pdf'), '%PDF');
      const final = await service.finalizeAttachments('c1', []);
      expect(final.blocked).toBeFalsy();
      expect(final.attachmentsPresent).toBe(2);
    });

    it('ridenomina i file per farli coincidere con il case-sensitivity referenziato nel CSV', async () => {
      fs.writeFileSync(join(tmpDir, 'ok_file.PDF'), '%PDF');
      mockCampaignRepo.findOneBy.mockResolvedValue({ id: 'c1', channelConfig: { allegatoKey: 'allegato' } });
      mockRecipientRepo.find.mockResolvedValue([
        { extraData: { allegato: 'ok_file.pdf' } },
      ]);

      const result = await service.finalizeAttachments('c1', []);

      expect(result.uploaded).toBe(1);
      expect(result.discarded).toBe(0);
      const files = fs.readdirSync(tmpDir);
      expect(files.includes('ok_file.PDF')).toBe(false);
      expect(files.includes('ok_file.pdf')).toBe(true);
    });

    it('non cancella e non scarta il file draft_recipients.csv', async () => {
      fs.writeFileSync(join(tmpDir, 'draft_recipients.csv'), 'headers,data');
      fs.writeFileSync(join(tmpDir, 'ok_file.pdf'), '%PDF');
      mockCampaignRepo.findOneBy.mockResolvedValue({ id: 'c1', channelConfig: { allegatoKey: 'allegato' } });
      mockRecipientRepo.find.mockResolvedValue([
        { extraData: { allegato: 'ok_file.pdf' } },
      ]);

      const result = await service.finalizeAttachments('c1', []);

      expect(result.uploaded).toBe(1);
      expect(result.discarded).toBe(0);
      const files = fs.readdirSync(tmpDir);
      expect(files.includes('draft_recipients.csv')).toBe(true);
      expect(files.includes('ok_file.pdf')).toBe(true);
    });
  });

  describe('resolveAttachmentPreviewFilePath', () => {
    // getUploadsDir è mockato globalmente in cima a questo file (vedi
    // `vi.mock('../attachments/attachment-paths', ...)`) per restituire
    // sempre `tmpDirRef.dir`, ignorando il campaignId passato — pattern
    // già usato da `finalizeAttachments` più sopra. Non serve quindi (e
    // non avrebbe effetto) impostare `process.env['ATTACHMENTS_PATH']`.
    const OWNER = { username: 'op1', role: 'user' as const };
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'preview-file-'));
      tmpDirRef.dir = tmpDir;
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('risolve il path se il file esiste nella cartella upload della campagna', async () => {
      fs.writeFileSync(join(tmpDir, 'avviso.pdf'), '%PDF-1.4 test');
      mockCampaignRepo.findOneBy.mockResolvedValue({ ...mockCampaign, id: 'c', createdBy: 'op1', signerUsername: 'dirigente', status: CampaignStatus.QUEUED });

      const result = await service.resolveAttachmentPreviewFilePath('campaign-1', 'avviso.pdf', OWNER);

      expect(result.path).toBe(join(tmpDir, 'avviso.pdf'));
      expect(result.contentType).toBe('application/pdf');
    });

    it('lancia NotFoundException se il filename non è tra i file presenti (whitelist)', async () => {
      fs.writeFileSync(join(tmpDir, 'reale.pdf'), '%PDF-1.4 test');
      mockCampaignRepo.findOneBy.mockResolvedValue({ ...mockCampaign, id: 'c', createdBy: 'op1', signerUsername: 'dirigente', status: CampaignStatus.QUEUED });

      await expect(service.resolveAttachmentPreviewFilePath('campaign-2', '../../../etc/passwd', OWNER))
        .rejects.toThrow(NotFoundException);
      await expect(service.resolveAttachmentPreviewFilePath('campaign-2', 'non-esiste.pdf', OWNER))
        .rejects.toThrow(NotFoundException);
    });

    it('lancia NotFoundException se la campagna non esiste', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValue(null);
      await expect(service.resolveAttachmentPreviewFilePath('inesistente', 'x.pdf', OWNER))
        .rejects.toThrow(NotFoundException);
    });

    it('usa Content-Type octet-stream per estensioni non-pdf', async () => {
      fs.writeFileSync(join(tmpDir, 'dati.zip'), 'PK...');
      mockCampaignRepo.findOneBy.mockResolvedValue({ ...mockCampaign, id: 'c', createdBy: 'op1', signerUsername: 'dirigente', status: CampaignStatus.QUEUED });

      const result = await service.resolveAttachmentPreviewFilePath('campaign-3', 'dati.zip', OWNER);
      expect(result.contentType).toBe('application/octet-stream');
    });

    it('creatore, admin e firmatario ottengono il path; altro user → 403 + audit', async () => {
      fs.writeFileSync(join(tmpDir, 'avviso.pdf'), '%PDF-1.4 test');
      mockCampaignRepo.findOneBy.mockResolvedValue({ ...mockCampaign, id: 'c1', name: 'Test', createdBy: 'op1', signerUsername: 'dirigente', status: CampaignStatus.QUEUED });
      const audit = { log: jest.fn() };
      (service as any).auditLogs = audit;
      try {
        for (const r of [OWNER, { username: 'boss', role: 'admin' as const }, { username: 'dirigente', role: 'user' as const }]) {
          await expect(service.resolveAttachmentPreviewFilePath('c1', 'avviso.pdf', r)).resolves.toMatchObject({ path: join(tmpDir, 'avviso.pdf') });
        }
        await expect(service.resolveAttachmentPreviewFilePath('c1', 'avviso.pdf', { username: 'altro', role: 'user' }))
          .rejects.toThrow(ForbiddenException);
        expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
          action: 'ATTACHMENT_ACCESS_DENIED', operator: 'altro', campaignId: 'c1',
          details: { endpoint: 'attachments/preview-file' },
        }));
      } finally {
        (service as any).auditLogs = undefined;
      }
    });
  });

  describe('launch — validazione allegati bloccante', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-launch-'));
      tmpDirRef.dir = tmpDir;
      mockCampaignQb.execute.mockResolvedValue({ affected: 1 });
      mockCampaignRepo.createQueryBuilder.mockReturnValue(mockCampaignQb);
      mockAttemptRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }, { id: 'att-2' }, { id: 'att-3' }] }),
      });
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('blocca il lancio e riporta la campagna a DRAFT se manca un allegato mappato', async () => {
      const campaignWithAttachments = {
        ...mockCampaign,
        id: 'c-att',
        channelConfig: { attachments: [{ key: 'file', label: 'Avviso TARI' }] },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignWithAttachments);
      // Only create xxx.pdf, not xyz.pdf that r3 needs
      fs.writeFileSync(join(tmpDir, 'xxx.pdf'), '%PDF');

      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select.extraData) {
          return Promise.resolve([
            { id: 'r1', codiceFiscale: 'AAA1', extraData: { file: 'xxx.pdf' } },
            { id: 'r2', codiceFiscale: 'BBB2', extraData: { file: 'xxx.pdf' } },
            { id: 'r3', codiceFiscale: 'CCC3', extraData: { file: 'xyz.pdf' } },
          ]);
        }
        return Promise.resolve([{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }]);
      });

      // NON deve lanciare un'eccezione HTTP (400): il reverse proxy di produzione
      // intercetta le risposte non-2xx e ne sostituisce il body con una pagina HTML
      // propria, rendendo illeggibile il messaggio di errore dal frontend (stesso
      // problema già risolto altrove — vedi io-services.service.ts `test()`).
      // Deve invece rispondere 200 con blocked:true e il messaggio nel body.
      const result = await service.launch('c-att', ADMIN_REQUESTER);
      expect(result.blocked).toBe(true);
      expect(result.message).toContain('Impossibile avviare');
      expect(result.launched).toBe(0);
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-att' }, { status: CampaignStatus.DRAFT });
      expect(mockQueue.addBulk).not.toHaveBeenCalled();
    });

    it('lancia normalmente se tutti gli allegati mappati sono presenti', async () => {
      const campaignWithAttachments = {
        ...mockCampaign,
        id: 'c-att-ok',
        channelConfig: { attachments: [{ key: 'file', label: 'Avviso TARI' }], body: '%%elenco_allegati%%' },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignWithAttachments);
      // Create all needed files
      fs.writeFileSync(join(tmpDir, 'xxx.pdf'), '%PDF');

      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select.extraData) {
          return Promise.resolve([{ id: 'r1', codiceFiscale: 'AAA1', extraData: { file: 'xxx.pdf' } }]);
        }
        return Promise.resolve([{ id: 'r1' }]);
      });

      const result = await service.launch('c-att-ok', ADMIN_REQUESTER);
      expect(result.launched).toBe(1);
    });

    it('blocca EMAIL con allegati se il template non contiene alcun placeholder allegato', async () => {
      const campaign = {
        ...mockCampaign,
        id: 'c-no-placeholder',
        channelType: 'EMAIL',
        channelConfig: {
          attachments: [{ key: 'file', label: 'Avviso TARI' }],
          body: 'Gentile %%nominativo%%, saluti.',
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaign);
      fs.writeFileSync(join(tmpDir, 'xxx.pdf'), '%PDF');
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select.extraData) {
          return Promise.resolve([{ id: 'r1', codiceFiscale: 'AAA1', extraData: { file: 'xxx.pdf' } }]);
        }
        return Promise.resolve([{ id: 'r1' }]);
      });

      const result = await service.launch('c-no-placeholder', ADMIN_REQUESTER);
      expect(result.blocked).toBe(true);
      expect(result.message).toContain('elenco_allegati');
      expect(result.launched).toBe(0);
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-no-placeholder' }, { status: CampaignStatus.DRAFT });
      expect(mockQueue.addBulk).not.toHaveBeenCalled();
    });

    it('lancia EMAIL con allegati se il template contiene %%elenco_allegati%%', async () => {
      const campaign = {
        ...mockCampaign,
        id: 'c-elenco-ok',
        channelType: 'EMAIL',
        channelConfig: {
          attachments: [{ key: 'file', label: 'Avviso TARI' }],
          body: 'Gentile %%nominativo%%, vedi %%elenco_allegati%%.',
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaign);
      fs.writeFileSync(join(tmpDir, 'xxx.pdf'), '%PDF');
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select.extraData) {
          return Promise.resolve([{ id: 'r1', codiceFiscale: 'AAA1', extraData: { file: 'xxx.pdf' } }]);
        }
        return Promise.resolve([{ id: 'r1' }]);
      });

      const result = await service.launch('c-elenco-ok', ADMIN_REQUESTER);
      expect(result.launched).toBe(1);
    });

    it('blocca EMAIL con 2 allegati se manca il link singolo per uno dei due', async () => {
      const campaign = {
        ...mockCampaign,
        id: 'c-parziale',
        channelType: 'EMAIL',
        channelConfig: {
          attachments: [{ key: 'file1', label: 'Avviso' }, { key: 'file2', label: 'Ruolo' }],
          body: 'Documenti: %%allegato1%%',
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaign);
      fs.writeFileSync(join(tmpDir, 'xxx.pdf'), '%PDF');
      fs.writeFileSync(join(tmpDir, 'yyy.pdf'), '%PDF');
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select.extraData) {
          return Promise.resolve([{ id: 'r1', codiceFiscale: 'AAA1', extraData: { file1: 'xxx.pdf', file2: 'yyy.pdf' } }]);
        }
        return Promise.resolve([{ id: 'r1' }]);
      });

      const result = await service.launch('c-parziale', ADMIN_REQUESTER);
      expect(result.blocked).toBe(true);
      expect(result.launched).toBe(0);
    });

    it('NON blocca POSTAL con allegati e body senza placeholder (corpo non è contenuto reale)', async () => {
      const campaign = {
        ...mockCampaign,
        id: 'c-postal',
        channelType: 'POSTAL',
        channelConfig: {
          attachments: [{ key: 'file', label: 'Lettera' }],
          body: '',
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaign);
      fs.writeFileSync(join(tmpDir, 'xxx.pdf'), '%PDF');
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select.extraData) {
          return Promise.resolve([{ id: 'r1', codiceFiscale: 'AAA1', extraData: { file: 'xxx.pdf' } }]);
        }
        return Promise.resolve([{ id: 'r1' }]);
      });

      const result = await service.launch('c-postal', ADMIN_REQUESTER);
      expect(result.blocked).toBeUndefined();
      expect(result.launched).toBe(1);
    });

    it('blocca la co-consegna App IO differenziata se bodyOverride non ha placeholder, anche se il corpo primario è ok', async () => {
      const campaign = {
        ...mockCampaign,
        id: 'c-appio-override',
        channelType: 'EMAIL',
        channelConfig: {
          attachments: [{ key: 'file', label: 'Avviso TARI' }],
          body: 'Corpo primario con %%elenco_allegati%%.',
          secondaryChannels: [
            { channel: 'APP_IO', mode: 'parallel', bodyOverride: 'Testo App IO senza placeholder allegati.' },
          ],
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaign);
      fs.writeFileSync(join(tmpDir, 'xxx.pdf'), '%PDF');
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select.extraData) {
          return Promise.resolve([{ id: 'r1', codiceFiscale: 'AAA1', extraData: { file: 'xxx.pdf' } }]);
        }
        return Promise.resolve([{ id: 'r1' }]);
      });

      const result = await service.launch('c-appio-override', ADMIN_REQUESTER);
      expect(result.blocked).toBe(true);
      expect(result.message).toContain('App IO');
      expect(result.launched).toBe(0);
    });

    it('blocca EMAIL senza allegati se il corpo contiene %%elenco_allegati%%', async () => {
      const campaign = {
        ...mockCampaign,
        id: 'c-orfano',
        channelType: 'EMAIL',
        channelConfig: { attachments: [], body: '<p>Gentile %%nominativo%%</p><p>%%elenco_allegati%%</p>' },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaign);
      mockRecipientRepo.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', extraData: {} }]);

      const result = await service.launch('c-orfano', ADMIN_REQUESTER);
      expect(result.blocked).toBe(true);
      expect(result.launched).toBe(0);
      expect(result.message).toBe('Impossibile avviare: il template contiene segnaposto degli allegati, ma la campagna non ne ha: toglili dal testo o aggiungi gli allegati al Passo 3.');
    });

    it('blocca EMAIL con 1 allegato se il corpo contiene %%allegato2%%', async () => {
      const campaign = {
        ...mockCampaign,
        id: 'c-orfano-k',
        channelType: 'EMAIL',
        channelConfig: { attachments: [{ key: 'file', label: 'Avviso' }], body: '%%allegato1%% %%Allegato2%%' },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaign);
      fs.writeFileSync(join(tmpDir, 'xxx.pdf'), '%PDF');
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select.extraData) {
          return Promise.resolve([{ id: 'r1', codiceFiscale: 'AAA1', extraData: { file: 'xxx.pdf' } }]);
        }
        return Promise.resolve([{ id: 'r1' }]);
      });

      const result = await service.launch('c-orfano-k', ADMIN_REQUESTER);
      expect(result.blocked).toBe(true);
      expect(result.message).toBe('Impossibile avviare: il template contiene %%Allegato2%%, ma la campagna ha solo 1 allegato: toglilo dal testo o aggiungi l\'allegato al Passo 3.');
    });

    it('riga allegato vuota salvata in una bozza vecchia: testo senza segnaposto → nessun blocco segnaposto', async () => {
      const campaign = {
        ...mockCampaign,
        id: 'c-riga-vuota',
        channelType: 'EMAIL',
        channelConfig: { attachments: [{ key: '', label: '' }], body: '<p>Gentile %%nominativo%%</p>' },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaign);
      mockRecipientRepo.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', extraData: {} }]);

      const result = await service.launch('c-riga-vuota', ADMIN_REQUESTER);
      expect(result.message ?? '').not.toContain('segnaposto');
      expect(result.message ?? '').not.toContain('Elenco Allegati');
    });

    it('riga allegato vuota + %%elenco_allegati%% → messaggio segnaposto orfano', async () => {
      const campaign = {
        ...mockCampaign,
        id: 'c-riga-vuota-elenco',
        channelType: 'EMAIL',
        channelConfig: { attachments: [{ key: '', label: '' }], body: '<p>%%elenco_allegati%%</p>' },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaign);
      mockRecipientRepo.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', extraData: {} }]);

      const result = await service.launch('c-riga-vuota-elenco', ADMIN_REQUESTER);
      expect(result.blocked).toBe(true);
      expect(result.message).toBe('Impossibile avviare: il template contiene segnaposto degli allegati, ma la campagna non ne ha: toglili dal testo o aggiungi gli allegati al Passo 3.');
    });

    it('blocca il testo App IO differenziato senza allegati se contiene %%elenco_allegati%%', async () => {
      const campaign = {
        ...mockCampaign,
        id: 'c-orfano-io',
        channelType: 'EMAIL',
        channelConfig: {
          body: 'Gentile %%nominativo%%',
          wizSingleMode: true,
          secondaryChannels: [{ channel: 'APP_IO', mode: 'parallel', bodyOverride: 'Testo App IO %%elenco_allegati%%' }],
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaign);
      mockRecipientRepo.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', extraData: {} }]);

      const result = await service.launch('c-orfano-io', ADMIN_REQUESTER);
      expect(result.blocked).toBe(true);
      expect(result.message).toBe('Impossibile avviare: il testo App IO differenziato contiene segnaposto degli allegati, ma la campagna non ne ha: toglili dal testo o aggiungi gli allegati al Passo 1.');
    });
  });

  describe('launch — check INAD extract-loop (sotto soglia)', () => {
    beforeEach(() => {
      mockCampaignQb.execute.mockResolvedValue({ affected: 1 });
      mockCampaignRepo.createQueryBuilder.mockReturnValue(mockCampaignQb);
      mockAttemptRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }, { id: 'att-2' }] }),
      });
      mockInadService.extractDigitalAddress.mockReset();
      mockInadService.startBulkExtraction.mockReset();
    });

    it('override verso PEC un destinatario EMAIL con domicilio INAD trovato, sotto soglia', async () => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const campaignEmail = { ...mockCampaign, id: 'c-inad-1', channelType: 'EMAIL', channelConfig: {} };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignEmail);
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select?.extraData) return Promise.resolve([]);
        return Promise.resolve([
          { id: 'r1', codiceFiscale: 'CF1', pec: null },
          { id: 'r2', codiceFiscale: 'CF2', pec: null },
        ]);
      });
      mockInadService.extractDigitalAddress.mockImplementation(async (cf: string) => {
        if (cf === 'CF1') return { found: true, data: { codiceFiscale: 'CF1', since: '2026-01-01', digitalAddress: [{ digitalAddress: 'trovato@pec.it', usageInfo: { motivation: 'CESSAZIONE_VOLONTARIA', dateEndValidity: '2020-01-01' } }] } };
        return { found: false };
      });

      const result = await service.launch('c-inad-1', ADMIN_REQUESTER);

      expect(result.launched).toBe(2);
      expect(mockInadService.extractDigitalAddress).toHaveBeenCalledWith('CF1');
      expect(mockInadService.extractDigitalAddress).toHaveBeenCalledWith('CF2');
      expect(mockRecipientRepo.update).toHaveBeenCalledWith(
        { id: 'r1' },
        expect.objectContaining({ pec: 'trovato@pec.it', inadCheck: expect.objectContaining({ found: true }) }),
      );
      expect(mockRecipientRepo.update).toHaveBeenCalledWith(
        { id: 'r2' },
        expect.objectContaining({ inadCheck: expect.objectContaining({ found: false }) }),
      );
      expect(mockInadService.startBulkExtraction).not.toHaveBeenCalled();
    });

    it('quota INAD esaurita (401) sotto soglia: mai invio senza protezione, campagna va in CHECKING_INAD con batch non sottomesso', async () => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const campaignEmail = { ...mockCampaign, id: 'c-inad-quota', channelType: 'EMAIL', channelConfig: {} };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignEmail);
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select?.extraData) return Promise.resolve([]);
        return Promise.resolve([
          { id: 'r1', codiceFiscale: 'CF1', pec: null },
          { id: 'r2', codiceFiscale: 'CF2', pec: null },
        ]);
      });
      mockInadService.extractDigitalAddress.mockRejectedValue(
        new InadQuotaExceededError('INAD quota giornaliera esaurita'),
      );
      mockInadService.startBulkExtraction.mockRejectedValue(
        new InadQuotaExceededError('INAD quota giornaliera esaurita'),
      );

      const result = await service.launch('c-inad-quota', ADMIN_REQUESTER);

      expect(result.launched).toBe(0);
      expect(mockCampaignRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CampaignStatus.CHECKING_INAD,
          channelConfig: expect.objectContaining({
            inadCheck: expect.objectContaining({
              batches: [expect.objectContaining({ id: null, done: false })],
            }),
          }),
        }),
      );
      expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('campagna PEC, destinatario PIVA con PEC Registro Imprese difforme: PENDING_REVIEW, mai sovrascrive recipient.pec, escluso dal lancio', async () => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const campaignPec = { ...mockCampaign, id: 'c-inad-piva', channelType: 'PEC', channelConfig: {} };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignPec);
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select?.extraData) return Promise.resolve([]);
        return Promise.resolve([
          { id: 'r-piva', codiceFiscale: '12345678901', pec: 'originale@pec.it' },
          { id: 'r-persona', codiceFiscale: 'RSSMRA80A01H501U', pec: 'persona@pec.it' },
        ]);
      });
      mockRegistroImpreseService.dettaglioImpresa.mockResolvedValue({ found: true, pec: 'tributi@bancaesempio.it' });
      mockInadService.extractDigitalAddress.mockResolvedValue({ found: false });

      const result = await service.launch('c-inad-piva', ADMIN_REQUESTER);

      expect(mockRecipientRepo.update).toHaveBeenCalledWith(
        { id: 'r-piva' },
        expect.objectContaining({
          status: RecipientStatus.PENDING_REVIEW,
          inadCheck: expect.objectContaining({ found: true, diverted: true, foundAddress: 'tributi@bancaesempio.it' }),
        }),
      );
      // Mai sovrascritta: nessuna chiamata update per r-piva include pec.
      for (const call of mockRecipientRepo.update.mock.calls) {
        if (call[0]?.id === 'r-piva') {
          expect(call[1]).not.toHaveProperty('pec');
        }
      }
      // Solo r-persona viene accodato: r-piva resta fuori da questo lancio.
      const insertBuilder = mockAttemptRepo.createQueryBuilder();
      expect(insertBuilder.values).toHaveBeenCalledWith([expect.objectContaining({ recipientId: 'r-persona' })]);
      void result;
    });

    it('campagna PEC, PIVA con PEC Registro Imprese uguale a quella su file salvo maiuscole: nessun PENDING_REVIEW, accodato col canale PEC', async () => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const campaignPec = { ...mockCampaign, id: 'c-inad-piva-case', channelType: 'PEC', channelConfig: {} };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignPec);
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select?.extraData) return Promise.resolve([]);
        return Promise.resolve([{ id: 'r-piva', codiceFiscale: '01926010685', pec: '01926010685@IMPRESA.ITALIA.IT' }]);
      });
      mockRegistroImpreseService.dettaglioImpresa.mockResolvedValue({ found: true, pec: '01926010685@impresa.italia.it' });

      await service.launch('c-inad-piva-case', ADMIN_REQUESTER);

      const updateCall = mockRecipientRepo.update.mock.calls.find((c: any) => c[0]?.id === 'r-piva');
      expect(updateCall![1]).not.toHaveProperty('status');
      expect(updateCall![1]).not.toHaveProperty('pec');
      expect(updateCall![1].inadCheck).toEqual(expect.objectContaining({ found: true, diverted: false }));
      const insertBuilder = mockAttemptRepo.createQueryBuilder();
      expect(insertBuilder.values).toHaveBeenCalledWith([expect.objectContaining({ recipientId: 'r-piva', channelType: 'PEC' })]);
    });

    it('campagna EMAIL, PIVA trovata su Registro Imprese ma SENZA PEC: mai dirottato a PEC (bug reale: found=true non implica PEC presente)', async () => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const campaignEmail = { ...mockCampaign, id: 'c-inad-piva-nopec', channelType: 'EMAIL', channelConfig: {} };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignEmail);
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select?.extraData) return Promise.resolve([]);
        return Promise.resolve([{ id: 'r-piva', codiceFiscale: '01450570682', pec: null, email: 'a@gmail.com' }]);
      });
      // Impresa trovata (found:true) ma senza PEC censita — risposta reale
      // Registro Imprese per ditte individuali/senza domicilio digitale.
      mockRegistroImpreseService.dettaglioImpresa.mockResolvedValue({ found: true, pec: null });

      await service.launch('c-inad-piva-nopec', ADMIN_REQUESTER);

      expect(mockRecipientRepo.update).toHaveBeenCalledWith(
        { id: 'r-piva' },
        expect.objectContaining({ inadCheck: expect.objectContaining({ found: true, diverted: false }) }),
      );
      // Nessuna scrittura pec, nessun dirottamento: il destinatario resta EMAIL.
      const updateCall = mockRecipientRepo.update.mock.calls.find((c: any) => c[0]?.id === 'r-piva');
      expect(updateCall![1]).not.toHaveProperty('pec');
      const insertBuilder = mockAttemptRepo.createQueryBuilder();
      expect(insertBuilder.values).toHaveBeenCalledWith([expect.objectContaining({ recipientId: 'r-piva', channelType: 'EMAIL' })]);
    });

    it('non fa alcun check INAD se il toggle è disattivato', async () => {
      mockSettings.get.mockImplementation(async () => false);
      const campaignEmail = { ...mockCampaign, id: 'c-inad-2', channelType: 'EMAIL', channelConfig: {} };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignEmail);
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select?.extraData) return Promise.resolve([]);
        return Promise.resolve([{ id: 'r1' }]);
      });

      await service.launch('c-inad-2', ADMIN_REQUESTER);

      expect(mockInadService.extractDigitalAddress).not.toHaveBeenCalled();
    });

    it('non fa alcun check INAD per campagne SEND anche col toggle attivo', async () => {
      const tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-launch-inad-'));
      tmpDirRef.dir = tmpDir;
      try {
        fs.writeFileSync(join(tmpDir, 'x.pdf'), '%PDF');
        mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : (key === 'send.environment' ? undefined : null)));
        const campaignSend = { ...mockCampaign, id: 'c-inad-3', channelType: 'SEND', channelConfig: { protocolla: true, attachments: [{ key: 'a', label: 'A' }] } };
        mockCampaignRepo.findOneBy.mockResolvedValue(campaignSend);
        mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
          if (select?.extraData) return Promise.resolve([{ id: 'r1', codiceFiscale: 'CF1', extraData: { a: 'x.pdf' } }]);
          return Promise.resolve([{ id: 'r1' }]);
        });

        await service.launch('c-inad-3', ADMIN_REQUESTER);

        expect(mockInadService.extractDigitalAddress).not.toHaveBeenCalled();
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('non fa alcun check INAD per campagne wizard singolo (channelConfig.wizSingleMode) anche col toggle attivo', async () => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const campaignSingle = { ...mockCampaign, id: 'c-inad-4', channelType: 'EMAIL', channelConfig: { wizSingleMode: true } };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignSingle);
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select?.extraData) return Promise.resolve([]);
        return Promise.resolve([{ id: 'r1' }]);
      });

      await service.launch('c-inad-4', ADMIN_REQUESTER);

      expect(mockInadService.extractDigitalAddress).not.toHaveBeenCalled();
    });
  });

  describe('launch — check INAD bulk (sopra soglia)', () => {
    beforeEach(() => {
      mockCampaignQb.execute.mockResolvedValue({ affected: 1 });
      mockCampaignRepo.createQueryBuilder.mockReturnValue(mockCampaignQb);
      mockInadService.startBulkExtraction.mockReset();
      mockInadService.getBulkResult.mockReset();
    });

    it('avvia il bulk e porta la campagna a CHECKING_INAD senza creare attempt', async () => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const campaignEmail = { ...mockCampaign, id: 'c-bulk-1', channelType: 'EMAIL', channelConfig: {} };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignEmail);
      const manyRecipients = Array.from({ length: 150 }, (_, i) => ({ id: `r${i}`, codiceFiscale: `CF${i}` }));
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select?.extraData) return Promise.resolve([]);
        return Promise.resolve(manyRecipients);
      });
      mockInadService.startBulkExtraction.mockResolvedValue({ id: 'batch-1' });

      const result = await service.launch('c-bulk-1', ADMIN_REQUESTER);

      expect(result.launched).toBe(0);
      expect(mockInadService.startBulkExtraction).toHaveBeenCalledTimes(1);
      const [cfList] = mockInadService.startBulkExtraction.mock.calls[0];
      expect(cfList).toHaveLength(150);
      expect(mockCampaignRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: CampaignStatus.CHECKING_INAD }),
      );
      expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('quota INAD esaurita (401) sopra soglia: mai launch() in errore, batch non sottomessi marcati id:null', async () => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const campaignEmail = { ...mockCampaign, id: 'c-bulk-quota', channelType: 'EMAIL', channelConfig: {} };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignEmail);
      const manyRecipients = Array.from({ length: 150 }, (_, i) => ({ id: `r${i}`, codiceFiscale: `CF${i}` }));
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select?.extraData) return Promise.resolve([]);
        return Promise.resolve(manyRecipients);
      });
      mockInadService.startBulkExtraction.mockRejectedValue(
        new InadQuotaExceededError('INAD quota giornaliera esaurita'),
      );

      const result = await service.launch('c-bulk-quota', ADMIN_REQUESTER);

      expect(result.launched).toBe(0);
      expect(mockCampaignRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CampaignStatus.CHECKING_INAD,
          channelConfig: expect.objectContaining({
            inadCheck: expect.objectContaining({
              batches: [expect.objectContaining({ id: null, recipientIds: manyRecipients.map((r) => r.id), done: false })],
            }),
          }),
        }),
      );
    });

    it('INAD irraggiungibile sopra soglia: campagna torna in bozza con messaggio, mai QUEUED senza attempt', async () => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const campaignPec = { ...mockCampaign, id: 'c-bulk-down', channelType: 'PEC', channelConfig: {} };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignPec);
      const manyRecipients = Array.from({ length: 150 }, (_, i) => ({ id: `r${i}`, codiceFiscale: `CF${i}` }));
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select?.extraData) return Promise.resolve([]);
        return Promise.resolve(manyRecipients);
      });
      mockInadService.startBulkExtraction.mockRejectedValue(new TypeError('fetch failed'));
      mockCampaignRepo.update.mockClear();
      mockCampaignRepo.save.mockClear();

      const result = await service.launch('c-bulk-down', ADMIN_REQUESTER);

      expect(result).toEqual(expect.objectContaining({ launched: 0, blocked: true, message: expect.stringContaining('bozza') }));
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c-bulk-down' }, { status: CampaignStatus.DRAFT });
      expect(mockCampaignRepo.save).not.toHaveBeenCalledWith(expect.objectContaining({ status: CampaignStatus.CHECKING_INAD }));
      expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('finalizeInadCheck applica i risultati e lancia createAttemptsAndEnqueue', async () => {
      const campaignChecking = {
        ...mockCampaign,
        id: 'c-bulk-2',
        channelType: 'EMAIL',
        status: CampaignStatus.CHECKING_INAD,
        channelConfig: {
          inadCheck: {
            mechanism: 'bulk',
            batches: [{ id: 'batch-2', recipientIds: ['r1', 'r2'], done: false }],
            requestedAt: '2026-01-01T00:00:00Z',
          },
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignChecking);
      // Tre find() distinti nello stesso metodo, select diversa: batchRecipients
      // (codiceFiscale, per il match con getBulkResult), overriddenRecipients
      // (inadCheck, per calcolare channelOverrides — riflette l'update scritto
      // subito prima nello stesso metodo, qui simulato a mano) e allRecipients
      // (solo id). Un mock unico piatto nasconderebbe il vero comportamento di
      // channelOverrides — vedi bug corretto sotto.
      mockRecipientRepo.find.mockImplementation(({ select }: { select?: Record<string, boolean> }) => {
        if (select?.inadCheck) {
          return Promise.resolve([
            { id: 'r1', pec: 'trovato@pec.it', inadCheck: { diverted: true } },
            { id: 'r2', pec: null, inadCheck: { diverted: false } },
          ]);
        }
        return Promise.resolve([
          { id: 'r1', codiceFiscale: 'CF1', pec: null, email: 'e1@x.it' },
          { id: 'r2', codiceFiscale: 'CF2', pec: null, email: 'e2@x.it' },
        ]);
      });
      mockInadService.getBulkResult.mockResolvedValue([
        { codiceFiscale: 'CF1', since: '2026-01-01', digitalAddress: [{ digitalAddress: 'trovato@pec.it' }] },
        { codiceFiscale: 'CF2', since: '2026-01-01' },
      ]);
      mockAttemptRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }, { id: 'att-2' }] }),
      });

      await service.finalizeInadCheck('c-bulk-2');

      expect(mockInadService.getBulkResult).toHaveBeenCalledWith('batch-2');
      expect(mockRecipientRepo.update).toHaveBeenCalledWith(
        { id: 'r1' },
        expect.objectContaining({ pec: 'trovato@pec.it' }),
      );
      expect(mockCampaignQb.set).toHaveBeenCalledWith({ status: CampaignStatus.QUEUED });
      expect(mockCampaignQb.where).toHaveBeenCalledWith('id = :id AND status = :checking', {
        id: 'c-bulk-2',
        checking: CampaignStatus.CHECKING_INAD,
      });
      expect(mockAttemptRepo.createQueryBuilder).toHaveBeenCalled();
      // Bug reale: engineName calcolato una sola volta per l'intero batch (solo
      // campaign.channelType) infilava il job di un destinatario dirottato da
      // INAD (r1 -> PEC) nella coda EMAIL della campagna — mai nella coda PEC
      // reale. Ogni destinatario va accodato sulla SUA coda effettiva.
      expect(mockQueue.addBulk).toHaveBeenCalledWith('PEC', [
        expect.objectContaining({ data: expect.objectContaining({ recipientId: 'r1', channel: 'PEC' }) }),
      ]);
      expect(mockQueue.addBulk).toHaveBeenCalledWith('EMAIL', [
        expect.objectContaining({ data: expect.objectContaining({ recipientId: 'r2', channel: 'EMAIL' }) }),
      ]);
    });

    it('finalizeInadCheck: domicilio INAD uguale alla PEC su file salvo maiuscole/spazi → diverted:false, pec non riscritta', async () => {
      const campaignChecking = {
        ...mockCampaign,
        id: 'c-bulk-case',
        channelType: 'PEC',
        status: CampaignStatus.CHECKING_INAD,
        channelConfig: {
          inadCheck: {
            mechanism: 'bulk',
            batches: [{ id: 'batch-case', recipientIds: ['r1'], done: false }],
            requestedAt: '2026-01-01T00:00:00Z',
          },
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignChecking);
      mockRecipientRepo.find.mockImplementation(({ select }: { select?: Record<string, boolean> }) => {
        if (select?.inadCheck) return Promise.resolve([{ id: 'r1', pec: 'mario.rossi@pec.it', inadCheck: { diverted: false } }]);
        return Promise.resolve([{ id: 'r1', codiceFiscale: 'CF1', pec: 'MARIO.ROSSI@PEC.IT', email: null }]);
      });
      mockInadService.getBulkResult.mockResolvedValue([
        { codiceFiscale: 'CF1', since: '2026-01-01', digitalAddress: [{ digitalAddress: ' mario.rossi@pec.it' }] },
      ]);
      mockAttemptRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }] }),
      });

      await service.finalizeInadCheck('c-bulk-case');

      const updateCall = mockRecipientRepo.update.mock.calls.find((c: any) => c[0]?.id === 'r1');
      expect(updateCall![1]).not.toHaveProperty('pec');
      expect(updateCall![1].inadCheck).toEqual(expect.objectContaining({ found: true, diverted: false }));
    });

    it('finalizeInadCheck non ricrea gli attempt se un altro invocatore ha già vinto la transizione a QUEUED (race)', async () => {
      const campaignChecking = {
        ...mockCampaign,
        id: 'c-bulk-race',
        channelType: 'EMAIL',
        status: CampaignStatus.CHECKING_INAD,
        channelConfig: {
          inadCheck: {
            mechanism: 'bulk',
            batches: [{ id: 'batch-race', recipientIds: ['r1', 'r2'], done: false }],
            requestedAt: '2026-01-01T00:00:00Z',
          },
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignChecking);
      mockRecipientRepo.find.mockResolvedValue([
        { id: 'r1', codiceFiscale: 'CF1', pec: null, email: 'e1@x.it' },
        { id: 'r2', codiceFiscale: 'CF2', pec: null, email: 'e2@x.it' },
      ]);
      mockInadService.getBulkResult.mockResolvedValue([
        { codiceFiscale: 'CF1', since: '2026-01-01', digitalAddress: [{ digitalAddress: 'trovato@pec.it' }] },
        { codiceFiscale: 'CF2', since: '2026-01-01' },
      ]);
      // Simula un'altra invocazione concorrente che ha già vinto la
      // transizione CHECKING_INAD -> QUEUED su questo campaignId.
      mockCampaignQb.execute.mockResolvedValueOnce({ affected: 0 });

      await service.finalizeInadCheck('c-bulk-race');

      expect(mockCampaignQb.set).toHaveBeenCalledWith({ status: CampaignStatus.QUEUED });
      expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(mockQueue.addBulk).not.toHaveBeenCalled();
    });

    it('nessun destinatario con CF (bulk path, tutti privi): salta CHECKING_INAD e lancia direttamente', async () => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const campaignEmail = { ...mockCampaign, id: 'c-bulk-nocf', channelType: 'EMAIL', channelConfig: {} };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignEmail);
      const manyRecipientsNoCf = Array.from({ length: 150 }, (_, i) => ({ id: `r${i}`, codiceFiscale: null }));
      mockRecipientRepo.find.mockImplementation(({ select }: { select: { extraData?: boolean } }) => {
        if (select?.extraData) return Promise.resolve([]);
        return Promise.resolve(manyRecipientsNoCf);
      });
      mockAttemptRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ raw: manyRecipientsNoCf.map((r) => ({ id: `att-${r.id}` })) }),
      });

      const result = await service.launch('c-bulk-nocf', ADMIN_REQUESTER);

      expect(result.launched).toBe(150);
      expect(mockInadService.startBulkExtraction).not.toHaveBeenCalled();
      expect(mockCampaignRepo.save).not.toHaveBeenCalled();
      // Lo stato QUEUED è già stato impostato dall'update atomico iniziale di
      // launch(): non deve mai passare da CHECKING_INAD in questo caso.
      expect(mockCampaignQb.set).not.toHaveBeenCalledWith({ status: CampaignStatus.CHECKING_INAD });
    });
  });

  describe('finalizeInadCheck — batch non ancora pronto (retry manuale)', () => {
    it('non chiama getBulkResult né crea attempt se un batch pending è ancora IN_ELABORAZIONE', async () => {
      const campaignChecking = {
        ...mockCampaign,
        id: 'c-bulk-notready',
        channelType: 'EMAIL',
        status: CampaignStatus.CHECKING_INAD,
        channelConfig: {
          inadCheck: {
            mechanism: 'bulk',
            batches: [{ id: 'batch-notready', recipientIds: ['r1', 'r2'], done: false }],
            requestedAt: '2026-01-01T00:00:00Z',
          },
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignChecking);
      mockInadService.getBulkState.mockResolvedValue('IN_ELABORAZIONE');

      await expect(service.finalizeInadCheck('c-bulk-notready')).resolves.not.toThrow();

      expect(mockInadService.getBulkState).toHaveBeenCalledWith('batch-notready');
      expect(mockInadService.getBulkResult).not.toHaveBeenCalled();
      expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(mockCampaignRepo.save).not.toHaveBeenCalled();
    });

    it('batch non ancora sottomesso (id: null, quota INAD esaurita al lancio) è trattato come non pronto, mai getBulkState(null)', async () => {
      const campaignChecking = {
        ...mockCampaign,
        id: 'c-bulk-unsent',
        channelType: 'EMAIL',
        status: CampaignStatus.CHECKING_INAD,
        channelConfig: {
          inadCheck: {
            mechanism: 'bulk',
            batches: [{ id: null, recipientIds: ['r1', 'r2'], done: false }],
            requestedAt: '2026-01-01T00:00:00Z',
          },
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignChecking);

      await expect(service.finalizeInadCheck('c-bulk-unsent')).resolves.not.toThrow();

      expect(mockInadService.getBulkState).not.toHaveBeenCalled();
      expect(mockInadService.getBulkResult).not.toHaveBeenCalled();
      expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(mockCampaignRepo.save).not.toHaveBeenCalled();
    });

    it('con più batch pending, non processa nessun batch (nemmeno quelli già pronti) se anche uno solo non è DISPONIBILE', async () => {
      const campaignChecking = {
        ...mockCampaign,
        id: 'c-bulk-multi-notready',
        channelType: 'EMAIL',
        status: CampaignStatus.CHECKING_INAD,
        channelConfig: {
          inadCheck: {
            mechanism: 'bulk',
            batches: [
              { id: 'batch-ready', recipientIds: ['r1', 'r2'], done: false },
              { id: 'batch-notready', recipientIds: ['r3', 'r4'], done: false },
            ],
            requestedAt: '2026-01-01T00:00:00Z',
          },
        },
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignChecking);
      mockInadService.getBulkState.mockImplementation((id: string) =>
        Promise.resolve(id === 'batch-ready' ? 'DISPONIBILE' : 'IN_ELABORAZIONE'),
      );

      await expect(service.finalizeInadCheck('c-bulk-multi-notready')).resolves.not.toThrow();

      expect(mockInadService.getBulkState).toHaveBeenCalledWith('batch-ready');
      expect(mockInadService.getBulkState).toHaveBeenCalledWith('batch-notready');
      expect(mockInadService.getBulkResult).not.toHaveBeenCalled();
      expect(mockRecipientRepo.update).not.toHaveBeenCalled();
      expect(mockAttemptRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(mockCampaignRepo.save).not.toHaveBeenCalled();
      expect(mockCampaignQb.set).not.toHaveBeenCalledWith({ status: CampaignStatus.QUEUED });
    });
  });

  describe('getChannelBreakdown', () => {
    it('ritorna null se la campagna non ha né co-consegna App IO né destinatari con inadCheck', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelConfig: {} });
      mockRecipientRepo.find.mockResolvedValueOnce([
        { id: 'r1', status: RecipientStatus.SENT, inadCheck: null },
      ]);

      const result = await service.getChannelBreakdown('uuid-1');

      expect(result).toBeNull();
    });

    it('classifica correttamente le 5 categorie di consegna e il conteggio inadDiverted', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({
        ...mockCampaign,
        channelConfig: { appIo: { mode: 'parallel', ioServiceId: 'svc-1' } },
      });
      mockRecipientRepo.find.mockResolvedValueOnce([
        { id: 'r-primary-only', status: RecipientStatus.SENT, inadCheck: null },
        { id: 'r-both', status: RecipientStatus.SENT, inadCheck: { found: true, diverted: true } },
        { id: 'r-appio-only', status: RecipientStatus.SENT, inadCheck: { found: true, diverted: false } },
        { id: 'r-appio-despite-fail', status: RecipientStatus.FAILED, inadCheck: null },
        { id: 'r-neither', status: RecipientStatus.FAILED, inadCheck: null },
        { id: 'r-pending', status: RecipientStatus.PENDING, inadCheck: { found: true, diverted: true } },
      ]);
      mockAttemptRepo.find.mockResolvedValueOnce([
        { recipientId: 'r-primary-only', responsePayload: {} },
        { recipientId: 'r-both', responsePayload: { appIo: { success: true } } },
        { recipientId: 'r-appio-only', responsePayload: { appIo: { success: true }, deliveredVia: 'APP_IO' } },
        { recipientId: 'r-appio-despite-fail', responsePayload: { appIo: { success: true } } },
        { recipientId: 'r-neither', responsePayload: { appIo: { success: false, error: 'timeout' } } },
      ]);

      const result = await service.getChannelBreakdown('uuid-1');

      // inadDiverted conta SOLO diverted:true, su TUTTI i destinatari (anche
      // PENDING/non ancora inviati) — non solo SENT/FAILED come le altre
      // categorie, perché descrive una decisione di instradamento presa al
      // lancio, non un esito di invio. r-both e r-pending hanno diverted:true,
      // r-appio-only ha found:true ma diverted:false (indirizzo INAD coincideva
      // con quello già configurato) e non va contato.
      expect(result).toEqual({
        primaryOnly: 1,
        both: 1,
        appIoOnly: 1,
        appIoDespitePrimaryFail: 1,
        neither: 1,
        inadDiverted: 2,
        appIoMode: 'parallel',
        inadCheckRan: true,
      });
    });

    it('ritorna un breakdown (non null) con solo inadDiverted valorizzato se non c\'è App IO ma c\'è INAD', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelConfig: {} });
      mockRecipientRepo.find.mockResolvedValueOnce([
        { id: 'r1', status: RecipientStatus.SENT, inadCheck: { found: true, diverted: true } },
      ]);
      mockAttemptRepo.find.mockResolvedValueOnce([]);

      const result = await service.getChannelBreakdown('uuid-1');

      expect(result).toEqual({
        primaryOnly: 1,
        both: 0,
        appIoOnly: 0,
        appIoDespitePrimaryFail: 0,
        neither: 0,
        inadDiverted: 1,
        appIoMode: 'none',
        inadCheckRan: true,
      });
    });

    it('inadCheckRan true e inadDiverted 0 (INAD eseguito, nessun dirottamento) — distinto da "mai eseguito" (bug reale: prima indistinguibile in UI)', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelConfig: {} });
      mockRecipientRepo.find.mockResolvedValueOnce([
        { id: 'r1', status: RecipientStatus.SENT, inadCheck: { found: false, diverted: false } },
      ]);
      mockAttemptRepo.find.mockResolvedValueOnce([]);

      const result = await service.getChannelBreakdown('uuid-1');

      expect(result).toEqual({
        primaryOnly: 1,
        both: 0,
        appIoOnly: 0,
        appIoDespitePrimaryFail: 0,
        neither: 0,
        inadDiverted: 0,
        appIoMode: 'none',
        inadCheckRan: true,
      });
    });
  });

  describe('getRecipientIdsByChannelOutcome', () => {
    it('ritorna solo gli id dei destinatari che matchano la categoria richiesta', async () => {
      mockRecipientRepo.find.mockResolvedValueOnce([
        { id: 'r1', status: RecipientStatus.SENT },
        { id: 'r2', status: RecipientStatus.SENT },
        { id: 'r3', status: RecipientStatus.FAILED },
      ]);
      mockAttemptRepo.find.mockResolvedValueOnce([
        { recipientId: 'r1', responsePayload: { appIo: { success: true } } },
        { recipientId: 'r2', responsePayload: {} },
        { recipientId: 'r3', responsePayload: { appIo: { success: true } } },
      ]);

      const ids = await service.getRecipientIdsByChannelOutcome('camp-1', 'both');

      expect(ids).toEqual(['r1']);
    });

    it('campagna inesistente → NotFoundException', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
      await expect(service.getRecipientIdsByChannelOutcome('camp-x', 'both')).rejects.toThrow(NotFoundException);
    });
  });

  describe('getEffectiveChannelBreakdown', () => {
    it('bucketizza i destinatari SENT per canale effettivo (deliveredVia APP_IO > attempt.channelType)', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'POSTAL' });
      mockRecipientRepo.find.mockResolvedValueOnce([
        { id: 'r-postal', status: RecipientStatus.SENT },
        { id: 'r-appio', status: RecipientStatus.SENT },
        { id: 'r-pec-inad', status: RecipientStatus.SENT },
        { id: 'r-failed', status: RecipientStatus.FAILED },
      ]);
      mockAttemptRepo.find.mockResolvedValueOnce([
        { recipientId: 'r-postal', channelType: 'POSTAL', responsePayload: {} },
        { recipientId: 'r-appio', channelType: 'POSTAL', responsePayload: { deliveredVia: 'APP_IO' } },
        { recipientId: 'r-pec-inad', channelType: 'PEC', responsePayload: {} },
      ]);

      const result = await service.getEffectiveChannelBreakdown('uuid-1');

      expect(result).toEqual({ POSTAL: 1, APP_IO: 1, PEC: 1 });
    });

    it('ritorna oggetto vuoto se nessun destinatario è SENT', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'EMAIL' });
      mockRecipientRepo.find.mockResolvedValueOnce([]);

      const result = await service.getEffectiveChannelBreakdown('uuid-1');

      expect(result).toEqual({});
      expect(mockAttemptRepo.find).not.toHaveBeenCalled();
    });

    it('co-delivery parallela: destinatario con due attempt attemptNumber=1 (PEC + APP_IO) conta UNA sola volta come "APP_IO + PEC"', async () => {
      // Regressione bug: un destinatario con canale primario (PEC) e App IO secondario
      // entrambi riusciti produce due attempt con attemptNumber=1.
      // Prima del fix veniva contato due volte (una in "APP_IO", una in "PEC");
      // dopo il fix viene contato una volta sola nella chiave combinata "APP_IO + PEC".
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, channelType: 'PEC' });
      mockRecipientRepo.find.mockResolvedValueOnce([
        { id: 'r-pec-only', status: RecipientStatus.SENT },
        { id: 'r-pec-and-appio', status: RecipientStatus.SENT },
      ]);
      mockAttemptRepo.find.mockResolvedValueOnce([
        // r-pec-only: solo PEC
        { recipientId: 'r-pec-only', channelType: 'PEC', responsePayload: {} },
        // r-pec-and-appio: due attempt con attemptNumber=1 (co-delivery parallela)
        { recipientId: 'r-pec-and-appio', channelType: 'PEC', responsePayload: {} },
        { recipientId: 'r-pec-and-appio', channelType: 'PEC', responsePayload: { deliveredVia: 'APP_IO' } },
      ]);

      const result = await service.getEffectiveChannelBreakdown('uuid-1');

      // r-pec-only → 1 PEC; r-pec-and-appio → 1 "APP_IO + PEC" (chiave ordinata)
      expect(result).toEqual({ PEC: 1, 'APP_IO + PEC': 1 });
      // La somma totale non deve mai superare il numero di destinatari SENT (2)
      const total = Object.values(result as Record<string, number>).reduce((s, v) => s + v, 0);
      expect(total).toBe(2);
    });
  });

  describe('getDownloadCombinationStats', () => {
    it('lancia NotFoundException se la campagna non esiste', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
      await expect(service.getDownloadCombinationStats('missing')).rejects.toThrow(NotFoundException);
    });

    it('ritorna combinazioni vuote se la campagna non ha destinatari', async () => {
      mockRecipientRepo.find.mockResolvedValueOnce([]);

      const result = await service.getDownloadCombinationStats('uuid-1');

      expect(result).toEqual({ sentCount: 0, combinations: [], postalNoDigitalDownloaded: 0 });
      expect(mockDownloadEventRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('raggruppa solo i destinatari notificati (SENT) per canale, esclude i falliti senza download', async () => {
      mockRecipientRepo.find.mockResolvedValueOnce([
        { id: 'r-primary', status: RecipientStatus.SENT },
        { id: 'r-portal-plus-primary', status: RecipientStatus.SENT },
        { id: 'r-sent-not-downloaded', status: RecipientStatus.SENT },
        { id: 'r-failed-no-download', status: RecipientStatus.FAILED },
      ]);
      const qbMock = {
        innerJoin: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([
          { recipientId: 'r-primary', channel: 'EMAIL' },
          { recipientId: 'r-portal-plus-primary', channel: 'CITIZEN_PORTAL' },
          { recipientId: 'r-portal-plus-primary', channel: 'EMAIL' },
        ]),
      };
      mockDownloadEventRepo.createQueryBuilder = jest.fn().mockReturnValue(qbMock);

      const result = await service.getDownloadCombinationStats('uuid-1');

      // sentCount conta i notificati (3 SENT); il fallito senza download non entra nel grafico.
      expect(result.sentCount).toBe(3);
      expect(result.combinations).toEqual(
        expect.arrayContaining([
          { channels: ['EMAIL'], count: 1, sentSuccessfully: true },
          { channels: ['CITIZEN_PORTAL', 'EMAIL'], count: 1, sentSuccessfully: true },
          { channels: [], count: 1, sentSuccessfully: true },
        ]),
      );
      expect(result.combinations).toHaveLength(3);
      expect(qbMock.where).toHaveBeenCalledWith('r.campaignId = :campaignId', { campaignId: 'uuid-1' });
    });

    it('marca sentSuccessfully: false chi scarica pur non essendo notificato con successo', async () => {
      mockRecipientRepo.find.mockResolvedValueOnce([
        { id: 'r-failed-downloaded', status: RecipientStatus.FAILED },
      ]);
      const qbMock = {
        innerJoin: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([{ recipientId: 'r-failed-downloaded', channel: 'CITIZEN_PORTAL' }]),
      };
      mockDownloadEventRepo.createQueryBuilder = jest.fn().mockReturnValue(qbMock);

      const result = await service.getDownloadCombinationStats('uuid-1');

      expect(result.sentCount).toBe(0);
      expect(result.combinations).toEqual([{ channels: ['CITIZEN_PORTAL'], count: 1, sentSuccessfully: false }]);
    });

    it('considera notificato con successo il fallito primario con App IO co-consegna riuscita (payload primo tentativo)', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({
        ...mockCampaign,
        channelConfig: { appIo: { mode: 'parallel', ioServiceId: 'svc-1' } },
      });
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r-appio-despite-fail', status: RecipientStatus.FAILED }]);
      mockAttemptRepo.find = jest.fn().mockResolvedValueOnce([
        { recipientId: 'r-appio-despite-fail', responsePayload: { appIo: { success: true } } },
      ]);
      const qbMock = {
        innerJoin: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([{ recipientId: 'r-appio-despite-fail', channel: 'APP_IO' }]),
      };
      mockDownloadEventRepo.createQueryBuilder = jest.fn().mockReturnValue(qbMock);

      const result = await service.getDownloadCombinationStats('uuid-1');

      expect(mockAttemptRepo.find).toHaveBeenCalledWith({
        where: { recipientId: In(['r-appio-despite-fail']) },
        select: { recipientId: true, responsePayload: true },
      });
      expect(result.sentCount).toBe(1);
      expect(result.combinations).toEqual([{ channels: ['APP_IO'], count: 1, sentSuccessfully: true }]);
    });
  });

  describe('getGlobalStats', () => {
    function makeQb(terminal: { rawOne?: any; rawMany?: any[]; count?: number }) {
      const qb: any = {};
      ['select', 'addSelect', 'innerJoin', 'leftJoin', 'where', 'andWhere', 'groupBy', 'orderBy', 'having', 'andHaving', 'setParameters', 'limit'].forEach((m) => {
        qb[m] = jest.fn().mockReturnValue(qb);
      });
      qb.getRawOne = jest.fn().mockResolvedValue(terminal.rawOne);
      qb.getRawMany = jest.fn().mockResolvedValue(terminal.rawMany ?? []);
      qb.getCount = jest.fn().mockResolvedValue(terminal.count ?? 0);
      return qb;
    }

    // Ordine di creazione dei query builder in getGlobalStats:
    // recipientRepo → totals, monthly, daily, channel, neverDownloaded
    // campaignRepo → leaderboard · downloadEventRepo → downloadChannel
    // attemptRepo → cost, saving (righe costo SEND), ultimi 100 cartacei SEND
    function wire(opts: {
      totals?: any; monthly?: any[]; daily?: any[]; channel?: any[]; never?: number; saving?: any[];
      leaderboard?: any[]; downloadChannel?: any[]; cost?: any;
    }, track?: any[]) {
      const mk = (t: { rawOne?: any; rawMany?: any[]; count?: number }) => {
        const qb = makeQb(t);
        track?.push(qb);
        return qb;
      };
      mockRecipientRepo.createQueryBuilder = jest
        .fn()
        .mockImplementationOnce(() => mk({ rawOne: opts.totals }))
        .mockImplementationOnce(() => mk({ rawMany: opts.monthly ?? [] }))
        .mockImplementationOnce(() => mk({ rawMany: opts.daily ?? [] }))
        .mockImplementationOnce(() => mk({ rawMany: opts.channel ?? [] }))
        .mockImplementationOnce(() => mk({ count: opts.never ?? 0 }));
      mockCampaignRepo.createQueryBuilder = jest.fn().mockImplementationOnce(() => mk({ rawMany: opts.leaderboard ?? [] }));
      mockDownloadEventRepo.createQueryBuilder = jest.fn().mockImplementationOnce(() => mk({ rawMany: opts.downloadChannel ?? [] }));
      mockAttemptRepo.createQueryBuilder = jest
        .fn()
        .mockImplementationOnce(() => mk({ rawOne: opts.cost }))
        .mockImplementationOnce(() => mk({ rawMany: opts.saving ?? [] }))
        .mockImplementationOnce(() => mk({ rawMany: [] }));
    }

    it('assembla il DTO dai conteggi sullo stato attuale dei destinatari', async () => {
      wire({
        totals: { totalRecipients: '100', totalSent: '90', totalFailed: '10', totalDownloadable: '80', totalDownloaded: '60' },
        monthly: [{ month: '2026-06', sent: '50', downloaded: '30' }, { month: '2026-07', sent: '40', downloaded: '0' }],
        daily: [{ date: '2026-07-05', sent: '12', failed: '2' }],
        channel: [{ channel: 'EMAIL', sent: '90' }],
        never: 15,
        leaderboard: [{ campaignId: 'c1', campaignName: 'Tari', totalRecipients: '100', sentCount: '90', downloadableCount: '80', downloadedCount: '60' }],
        downloadChannel: [{ channel: 'EMAIL', count: '55' }],
        cost: { totalCostCents: '2431' },
      });

      const result = await service.getGlobalStats('2026-06-01', '2026-07-08');

      expect(result.totals).toEqual({
        totalRecipients: 100,
        totalSent: 90,
        totalFailed: 10,
        totalDownloaded: 60,
        totalDownloadable: 80,
        // Percentuale sugli inviati con un download possibile (80), mai sul
        // totale né sugli inviati: falliti e lettere solo cartacee non hanno
        // mai avuto nulla da scaricare.
        downloadPercentage: 75,
        totalCostCents: 2431,
        totalSavingCents: 0,
      });
      expect(result.monthlyTrend).toEqual([
        { month: '2026-06', sent: 50, downloaded: 30 },
        { month: '2026-07', sent: 40, downloaded: 0 },
      ]);
      expect(result.dailyTrend).toEqual([{ date: '2026-07-05', sent: 12, failed: 2 }]);
      expect(result.channelTotals).toEqual([{ channel: 'EMAIL', sent: 90 }]);
      expect(result.downloadChannelTotals).toEqual([{ channel: 'EMAIL', count: 55 }]);
      expect(result.campaignLeaderboard).toEqual([
        { campaignId: 'c1', campaignName: 'Tari', totalRecipients: 100, sentCount: 90, downloadableCount: 80, downloadPercentage: 75 },
      ]);
      expect(result.neverDownloadedCount).toBe(15);
    });

    it('bug reale: "scaricato" = esiste un DownloadEvent (Portale/App IO inclusi), mai recipient.downloadCount', async () => {
      const qbs: any[] = [];
      wire({ totals: { totalRecipients: '0', totalSent: '0', totalFailed: '0', totalDownloaded: '0' } }, qbs);

      await service.getGlobalStats();

      const allSql = qbs.flatMap((qb) => [...qb.select.mock.calls, ...qb.addSelect.mock.calls, ...qb.where.mock.calls, ...qb.andWhere.mock.calls])
        .map((c: unknown[]) => String(c[0]));
      expect(allSql.some((sql) => /downloadCount/.test(sql))).toBe(false);
      expect(allSql.some((sql) => /download_events/.test(sql))).toBe(true);
    });

    it('classifica: esclude invii singoli, ordina stabile (% desc, inviati desc, nome) a parità di tasso', async () => {
      const qbs: any[] = [];
      wire({
        leaderboard: [
          { campaignId: 'c-b', campaignName: 'Beta', totalRecipients: '10', sentCount: '10', downloadableCount: '10', downloadedCount: '5' },
          { campaignId: 'c-a', campaignName: 'Alfa', totalRecipients: '10', sentCount: '10', downloadableCount: '10', downloadedCount: '5' },
          { campaignId: 'c-big', campaignName: 'Zeta', totalRecipients: '200', sentCount: '200', downloadableCount: '200', downloadedCount: '100' },
          { campaignId: 'c-top', campaignName: 'Top', totalRecipients: '4', sentCount: '4', downloadableCount: '4', downloadedCount: '4' },
        ],
      }, qbs);

      const result = await service.getGlobalStats();

      expect(result.campaignLeaderboard.map((c) => c.campaignId)).toEqual(['c-top', 'c-big', 'c-a', 'c-b']);
      const leaderboardQb = mockCampaignRepo.createQueryBuilder.mock.results[0].value;
      const whereClauses = [...leaderboardQb.where.mock.calls, ...leaderboardQb.andWhere.mock.calls].map((c: unknown[]) => c[0]);
      expect(whereClauses).toContain("(c.channelConfig ->> 'wizSingleMode') IS DISTINCT FROM 'true'");
      expect(leaderboardQb.having).toHaveBeenCalledWith(expect.stringMatching(/^COUNT\(r\.id\) FILTER \(WHERE r\.status = :sentStatus AND \(c\.channelType <> 'POSTAL' OR .*diverted.*appIo.*\) > 0$/));
      expect(leaderboardQb.andHaving).toHaveBeenCalledWith('COUNT(r.id) > 1');
    });

    it('ritorna totali a zero quando non ci sono campagne nel periodo', async () => {
      wire({ totals: undefined, cost: undefined });

      const result = await service.getGlobalStats();

      expect(result.totals).toEqual({
        totalRecipients: 0,
        totalSent: 0,
        totalFailed: 0,
        totalDownloaded: 0,
        totalDownloadable: 0,
        downloadPercentage: 0,
        totalCostCents: 0,
        totalSavingCents: 0,
      });
      expect(result.monthlyTrend).toEqual([]);
      expect(result.dailyTrend).toEqual([]);
      expect(result.campaignLeaderboard).toEqual([]);
    });

    it('scaricati e denominatore: solo inviati con download possibile (POSTAL solo dirottati su PEC o con App IO)', async () => {
      const qbs: any[] = [];
      wire({ totals: { totalRecipients: '0', totalSent: '0', totalFailed: '0', totalDownloaded: '0' }, cost: { totalCostCents: '0' } }, qbs);

      await service.getGlobalStats();

      const downloadSelects = qbs
        .flatMap((qb) => qb.addSelect.mock.calls as unknown[][])
        .filter(([, alias]) => ['totalDownloaded', 'downloaded', 'downloadedCount'].includes(alias as string))
        .map(([sql]) => sql as string);
      expect(downloadSelects).toHaveLength(3);
      downloadSelects.forEach((sql) => {
        expect(sql).toContain('r.status = :sentStatus');
        expect(sql).toContain("c.channelType <> 'POSTAL'");
        expect(sql).toContain("(r.inadCheck ->> 'diverted') = 'true'");
        expect(sql).toContain("(na_x.response_payload -> 'appIo' ->> 'success') = 'true'");
        expect(sql).toContain('r.download_count > 0');
      });
      const totalsQb = qbs[0];
      const denominator = totalsQb.addSelect.mock.calls.find(([, alias]: unknown[]) => alias === 'totalDownloadable');
      expect(denominator?.[0]).toContain("c.channelType <> 'POSTAL'");
      expect(denominator?.[0]).not.toContain('download_count');
    });

    it('esclude sempre le campagne isTest=true da ognuna delle 10 query aggregate', async () => {
      const qbs: any[] = [];
      wire({ totals: { totalRecipients: '0', totalSent: '0', totalFailed: '0', totalDownloaded: '0' }, cost: { totalCostCents: '0' } }, qbs);

      await service.getGlobalStats();

      expect(qbs).toHaveLength(10);
      qbs.forEach((qb, i) => {
        const andWhereCalls = qb.andWhere.mock.calls.map((c: unknown[]) => c[0]);
        expect({ query: i, hasIsTestFilter: andWhereCalls.includes('c.isTest = false') }).toEqual({ query: i, hasIsTestFilter: true });
      });
    });
  });

  describe('getNeverDownloadedRecipients', () => {
    it('mappa i destinatari sent con downloadCount=0 nel periodo', async () => {
      const qb: any = {};
      ['innerJoinAndSelect', 'where', 'andWhere', 'orderBy'].forEach((m) => {
        qb[m] = jest.fn().mockReturnValue(qb);
      });
      qb.getMany = jest.fn().mockResolvedValue([
        {
          codiceFiscale: 'AAA1',
          fullName: 'Mario Rossi',
          status: RecipientStatus.SENT,
          createdAt: new Date('2026-06-01T10:00:00Z'),
          campaign: { name: 'Tari 2026', channelType: 'EMAIL' },
        },
      ]);
      mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);

      const result = await service.getNeverDownloadedRecipients(ADMIN_REQUESTER, '2026-06-01', '2026-07-08');

      expect(result).toEqual([
        {
          codiceFiscale: 'AAA1',
          fullName: 'Mario Rossi',
          campaignName: 'Tari 2026',
          channelType: 'EMAIL',
          status: 'sent',
          createdAt: '2026-06-01T10:00:00.000Z',
        },
      ]);
      expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining("c.channelType <> 'POSTAL'"), { sentStatus: RecipientStatus.SENT });
      // Stesso perimetro del contatore neverDownloadedCount: niente campagne di test.
      expect(qb.andWhere).toHaveBeenCalledWith('c.isTest = false');
      const sqls = qb.andWhere.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(sqls).not.toContain('visibleCampaignUser');
    });

    it('altro user: righe di bozze non visibili escluse con visibleCampaignSql', async () => {
      const qb: any = {};
      ['innerJoinAndSelect', 'where', 'andWhere', 'orderBy'].forEach((m) => {
        qb[m] = jest.fn().mockReturnValue(qb);
      });
      qb.getMany = jest.fn().mockResolvedValue([]);
      mockRecipientRepo.createQueryBuilder = jest.fn().mockReturnValue(qb);
      const requester = { username: 'luigi', role: 'user' as const };

      await service.getNeverDownloadedRecipients(requester);

      const expected = visibleCampaignSql('c', requester)!;
      expect(qb.andWhere).toHaveBeenCalledWith(expected.sql, expected.params);
    });
  });

  describe('getCostAnalytics — riservatezza bozze', () => {
    const makeQb = (raw: unknown[] = []) => {
      const qb: any = {};
      ['innerJoin', 'select', 'addSelect', 'where', 'andWhere', 'groupBy', 'orderBy', 'limit'].forEach((m) => {
        qb[m] = jest.fn().mockReturnValue(qb);
      });
      qb.getRawMany = jest.fn().mockResolvedValue(raw);
      return qb;
    };

    it('user non admin: visibleCampaignSql su righe costo e POSTAL dirottati', async () => {
      const costQb = makeQb();
      const avgQb = makeQb();
      const divertedQb = makeQb();
      mockAttemptRepo.createQueryBuilder.mockReturnValueOnce(costQb).mockReturnValueOnce(avgQb);
      mockRecipientRepo.createQueryBuilder.mockReturnValueOnce(divertedQb);
      const requester = { username: 'luigi', role: 'user' as const };

      await service.getCostAnalytics(requester);

      const expected = visibleCampaignSql('c', requester)!;
      expect(costQb.andWhere).toHaveBeenCalledWith(expected.sql, expected.params);
      expect(divertedQb.andWhere).toHaveBeenCalledWith(expected.sql, expected.params);
    });

    it('admin: nessun filtro visibilità', async () => {
      const costQb = makeQb();
      const avgQb = makeQb();
      const divertedQb = makeQb();
      mockAttemptRepo.createQueryBuilder.mockReturnValueOnce(costQb).mockReturnValueOnce(avgQb);
      mockRecipientRepo.createQueryBuilder.mockReturnValueOnce(divertedQb);

      await service.getCostAnalytics(ADMIN_REQUESTER, '2026-06-01', '2026-07-08');

      const sqls = [...costQb.andWhere.mock.calls, ...divertedQb.andWhere.mock.calls].map((c: unknown[]) => String(c[0])).join(' ');
      expect(sqls).not.toContain('visibleCampaignUser');
    });
  });

  describe('remove', () => {
    it('lancia NotFoundException se la campagna non esiste', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);

      await expect(service.remove('no-exist', ADMIN_REQUESTER)).rejects.toThrow(NotFoundException);
      expect(mockCampaignRepo.delete).not.toHaveBeenCalled();
    });

    it('lancia ForbiddenException se il requester non-admin non è il creatore', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c-del', createdBy: 'op1' });

      await expect(service.remove('c-del', { username: 'op2', role: 'user' })).rejects.toThrow(ForbiddenException);
      expect(mockCampaignRepo.delete).not.toHaveBeenCalled();
    });

    it('blocca l\'eliminazione se la campagna a valore legale è già arrivata al provider (status queued)', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c-legal', createdBy: 'op1', isLegalValue: true, status: CampaignStatus.QUEUED });
      mockRecipientRepo.query.mockResolvedValueOnce([{ total: '1', open: '0', delivered: '1' }]);
      const cancelSpy = jest.spyOn(service, 'cancel');
      await expect(service.remove('c-legal', ADMIN_REQUESTER)).rejects.toThrow('Campagna a valore legale');
      expect(cancelSpy).not.toHaveBeenCalled();
      expect(mockCampaignRepo.delete).not.toHaveBeenCalled();
    });

    it('blocca l\'eliminazione per canale SEND in coda con un invio già arrivato a PN', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c-send', createdBy: 'op1', channelType: 'SEND', status: CampaignStatus.QUEUED });
      mockRecipientRepo.query.mockResolvedValueOnce([{ total: '1', open: '0', delivered: '1' }]);
      const cancelSpy = jest.spyOn(service, 'cancel');
      await expect(service.remove('c-send', ADMIN_REQUESTER)).rejects.toThrow('Campagna a valore legale');
      expect(cancelSpy).not.toHaveBeenCalled();
      expect(mockCampaignRepo.delete).not.toHaveBeenCalled();
    });

    it('blocca l\'eliminazione per POSTAL Agol in coda con una raccomandata già accettata', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c-agol', createdBy: 'op1', channelType: 'POSTAL', channelConfig: { postalServiceType: 'AgolMarket' }, status: CampaignStatus.QUEUED });
      mockRecipientRepo.query.mockResolvedValueOnce([{ total: '1', open: '0', delivered: '1' }]);
      const cancelSpy = jest.spyOn(service, 'cancel');
      await expect(service.remove('c-agol', ADMIN_REQUESTER)).rejects.toThrow('Campagna a valore legale');
      expect(cancelSpy).not.toHaveBeenCalled();
      expect(mockCampaignRepo.delete).not.toHaveBeenCalled();
    });

    describe('campagna a valore legale avviata con tutti gli invii falliti', () => {
      const failedSend = { ...mockCampaign, id: 'c-failed', createdBy: 'op1', channelType: 'SEND', status: CampaignStatus.FAILED };
      afterEach(() => mockRecipientRepo.query.mockReset().mockResolvedValue([]));

      it('nessun invio arrivato al provider → eliminabile', async () => {
        mockCampaignRepo.findOneBy.mockResolvedValueOnce(failedSend);
        mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
        mockRecipientRepo.query.mockResolvedValueOnce([{ total: '1', open: '0', delivered: '0' }]);
        const rmSpy = jest.spyOn(fs.promises, 'rm').mockResolvedValue(undefined);
        await expect(service.remove('c-failed', ADMIN_REQUESTER)).resolves.toEqual({ deleted: true });
        rmSpy.mockRestore();
        const [sql] = mockRecipientRepo.query.mock.calls[0];
        expect(sql).toContain('a.iun IS NOT NULL');
        expect(sql).toContain('a.postal_acceptance_id IS NOT NULL');
        expect(sql).toContain('a.sent_at IS NOT NULL');
      });

      it('un tentativo con IUN/raccomandata/data invio → non eliminabile', async () => {
        mockCampaignRepo.findOneBy.mockResolvedValueOnce(failedSend);
        mockRecipientRepo.query.mockResolvedValueOnce([{ total: '1', open: '0', delivered: '1' }]);
        await expect(service.remove('c-failed', ADMIN_REQUESTER)).rejects.toThrow('Campagna a valore legale');
        expect(mockCampaignRepo.delete).not.toHaveBeenCalled();
      });

      it('un destinatario non fallito → non eliminabile', async () => {
        mockCampaignRepo.findOneBy.mockResolvedValueOnce(failedSend);
        mockRecipientRepo.query.mockResolvedValueOnce([{ total: '2', open: '1', delivered: '0' }]);
        await expect(service.remove('c-failed', ADMIN_REQUESTER)).rejects.toThrow('Campagna a valore legale');
      });

      it('campagna in coda senza invii arrivati al provider → annullata ed eliminata', async () => {
        const queued = { ...failedSend, status: CampaignStatus.QUEUED };
        mockCampaignRepo.findOneBy.mockResolvedValueOnce(queued);
        mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...queued, status: CampaignStatus.CANCELLED });
        mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
        mockRecipientRepo.query
          .mockResolvedValueOnce([{ total: '1', open: '1', delivered: '0' }])
          .mockResolvedValueOnce([{ total: '1', open: '0', delivered: '0' }]);
        const cancelSpy = jest.spyOn(service, 'cancel').mockResolvedValueOnce({ cancelled: 1, campaignId: 'c-failed' });
        const rmSpy = jest.spyOn(fs.promises, 'rm').mockResolvedValue(undefined);
        await expect(service.remove('c-failed', ADMIN_REQUESTER)).resolves.toEqual({ deleted: true });
        rmSpy.mockRestore();
        expect(cancelSpy).toHaveBeenCalledWith('c-failed', ADMIN_REQUESTER);
        expect(mockCampaignRepo.delete).toHaveBeenCalledWith('c-failed');
      });

      it('campagna in coda con un invio ancora in elaborazione dopo l\'annullamento → non eliminata, riprovare', async () => {
        const running = { ...failedSend, status: CampaignStatus.RUNNING };
        mockCampaignRepo.findOneBy.mockResolvedValueOnce(running);
        mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...running, status: CampaignStatus.CANCELLED });
        mockRecipientRepo.query
          .mockResolvedValueOnce([{ total: '2', open: '2', delivered: '0' }])
          .mockResolvedValueOnce([{ total: '2', open: '1', delivered: '0' }]);
        jest.spyOn(service, 'cancel').mockResolvedValueOnce({ cancelled: 1, campaignId: 'c-failed' });
        await expect(service.remove('c-failed', ADMIN_REQUESTER)).rejects.toThrow('riprova a eliminarla tra qualche minuto');
        expect(mockCampaignRepo.delete).not.toHaveBeenCalled();
      });

      it('campagna non legale in coda → annullata prima di eliminarla', async () => {
        mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c-mail', createdBy: 'op1', channelType: 'EMAIL', status: CampaignStatus.QUEUED });
        mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c-mail', channelType: 'EMAIL', status: CampaignStatus.CANCELLED });
        mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
        const cancelSpy = jest.spyOn(service, 'cancel').mockResolvedValueOnce({ cancelled: 3, campaignId: 'c-mail' });
        const rmSpy = jest.spyOn(fs.promises, 'rm').mockResolvedValue(undefined);
        await expect(service.remove('c-mail', ADMIN_REQUESTER)).resolves.toEqual({ deleted: true });
        rmSpy.mockRestore();
        expect(cancelSpy).toHaveBeenCalled();
        expect(mockRecipientRepo.query).not.toHaveBeenCalled();
      });
    });

    it('consente l\'eliminazione di una campagna a valore legale se in stato bozza (DRAFT)', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c-legal-draft', createdBy: 'op1', isLegalValue: true, status: CampaignStatus.DRAFT });
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
      const rmSpy = jest.spyOn(fs.promises, 'rm').mockResolvedValue(undefined);

      await expect(service.remove('c-legal-draft', ADMIN_REQUESTER)).resolves.toEqual({ deleted: true });

      rmSpy.mockRestore();
    });

    it('non blocca l\'eliminazione per POSTAL con Servizio non-Agol', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c-non-agol', createdBy: 'op1', channelType: 'POSTAL', channelConfig: { postalServiceType: 'Raccomandata1000' } });
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
      const rmSpy = jest.spyOn(fs.promises, 'rm').mockResolvedValue(undefined);

      await expect(service.remove('c-non-agol', ADMIN_REQUESTER)).resolves.toEqual({ deleted: true });

      rmSpy.mockRestore();
    });

    it('rimuove la cartella allegati su disco e cancella la campagna (cascade DB su recipients/attempts)', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c-del', createdBy: 'op1' });
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
      mockCampaignRepo.delete = jest.fn().mockResolvedValue(undefined);
      tmpDirRef.dir = '/tmp/comunicapa-uploads/c-del';
      const rmSpy = jest.spyOn(fs.promises, 'rm').mockResolvedValue(undefined);

      const result = await service.remove('c-del', { username: 'op1', role: 'user' });

      expect(getUploadsDir).toHaveBeenCalledWith('c-del');
      expect(rmSpy).toHaveBeenCalledWith('/tmp/comunicapa-uploads/c-del', { recursive: true, force: true });
      expect(mockCampaignRepo.delete).toHaveBeenCalledWith('c-del');
      expect(result).toEqual({ deleted: true });

      rmSpy.mockRestore();
    });
  });

  describe('remove — cascata su campagna test collegata', () => {
    it('cancella anche la campagna test figlia quando esiste', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'parent-1' });
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ id: 'child-1', parentCampaignId: 'parent-1', isTest: true });
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1' }]);
      const rmSpy = jest.spyOn(fs.promises, 'rm').mockResolvedValue(undefined);

      await service.remove('parent-1', ADMIN_REQUESTER);

      expect(mockCampaignRepo.findOneBy).toHaveBeenCalledWith({ parentCampaignId: 'parent-1', isTest: true });
      expect(mockAttemptRepo.delete).toHaveBeenCalledWith({ recipientId: In(['r1']) });
      expect(mockRecipientRepo.delete).toHaveBeenCalledWith({ id: In(['r1']) });
      expect(mockCampaignRepo.delete).toHaveBeenCalledWith('child-1');
      expect(mockCampaignRepo.delete).toHaveBeenCalledWith('parent-1');

      rmSpy.mockRestore();
    });

    it('nessuna campagna test collegata: cancella solo la campagna madre, nessuna chiamata extra', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'parent-2' });
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
      const rmSpy = jest.spyOn(fs.promises, 'rm').mockResolvedValue(undefined);

      await service.remove('parent-2', ADMIN_REQUESTER);

      expect(mockCampaignRepo.findOneBy).toHaveBeenCalledWith({ parentCampaignId: 'parent-2', isTest: true });
      expect(mockAttemptRepo.delete).not.toHaveBeenCalled();
      expect(mockRecipientRepo.delete).not.toHaveBeenCalled();
      expect(mockCampaignRepo.delete).toHaveBeenCalledTimes(1);
      expect(mockCampaignRepo.delete).toHaveBeenCalledWith('parent-2');

      rmSpy.mockRestore();
    });
  });

  describe('setSigner', () => {
    const draft = { ...mockCampaign, id: 'c1', status: CampaignStatus.DRAFT, channelType: 'SEND', createdBy: 'op1', signerUsername: 'old.signer' };
    const OWNER = { username: 'op1', role: 'user' as const };

    beforeEach(() => {
      mockCampaignRepo.findOneBy.mockResolvedValue(draft);
      mockRemoteSignJobRepo.exists.mockReset();
      mockRemoteSignJobRepo.exists.mockResolvedValue(false);
      mockOperatorDirectory.exists.mockReset();
      mockOperatorDirectory.exists.mockResolvedValue(true);
    });

    it('campagna inesistente -> NotFoundException', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
      await expect(service.setSigner('x', 'rossi', OWNER)).rejects.toThrow(NotFoundException);
    });

    it('altro user (non creatore) -> ForbiddenException', async () => {
      await expect(service.setSigner('c1', 'rossi', { username: 'op2', role: 'user' })).rejects.toThrow(ForbiddenException);
      expect(mockCampaignRepo.update).not.toHaveBeenCalled();
    });

    it('canale non SEND -> BadRequestException', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...draft, channelType: 'EMAIL' });
      await expect(service.setSigner('c1', 'rossi', OWNER)).rejects.toThrow(BadRequestException);
    });

    it('non DRAFT -> BadRequestException', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...draft, status: CampaignStatus.RUNNING });
      await expect(service.setSigner('c1', 'rossi', OWNER)).rejects.toThrow(BadRequestException);
    });

    it('firma remota attiva -> BadRequestException col messaggio dedicato', async () => {
      mockRemoteSignJobRepo.exists.mockResolvedValueOnce(true);
      await expect(service.setSigner('c1', 'rossi', OWNER)).rejects.toThrow('Firma remota in corso: attendi la fine prima di cambiare firmatario');
      expect(mockCampaignRepo.update).not.toHaveBeenCalled();
    });

    it('username fuori rubrica -> BadRequestException', async () => {
      mockOperatorDirectory.exists.mockResolvedValueOnce(false);
      await expect(service.setSigner('c1', 'ghost', OWNER)).rejects.toThrow(BadRequestException);
      expect(mockCampaignRepo.update).not.toHaveBeenCalled();
    });

    it('null azzera il firmatario, senza consultare la rubrica', async () => {
      const res = await service.setSigner('c1', null, OWNER);
      expect(res).toEqual({ previous: 'old.signer', signerUsername: null });
      expect(mockOperatorDirectory.exists).not.toHaveBeenCalled();
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c1' }, { signerUsername: null });
    });

    it('ok: salva sulla bozza e propaga ai figli di test, restituisce il precedente', async () => {
      const res = await service.setSigner('c1', 'rossi', OWNER);
      expect(res).toEqual({ previous: 'old.signer', signerUsername: 'rossi' });
      expect(mockOperatorDirectory.exists).toHaveBeenCalledWith('rossi');
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'c1' }, { signerUsername: 'rossi' });
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ parentCampaignId: 'c1', isTest: true }, { signerUsername: 'rossi' });
    });

    it('admin può cambiare il firmatario di una bozza altrui', async () => {
      const res = await service.setSigner('c1', 'rossi', ADMIN_REQUESTER);
      expect(res.signerUsername).toBe('rossi');
    });
  });

  describe('cancel', () => {
    const mockQb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    beforeEach(() => {
      mockCampaignRepo.createQueryBuilder.mockReturnValue(mockQb);
      mockQb.execute.mockResolvedValue({ affected: 1 });
      mockQueue.getJob.mockReset();
    });

    it('lancia NotFoundException se la campagna non esiste', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
      await expect(service.cancel('missing', ADMIN_REQUESTER)).rejects.toThrow('Campaign missing not found');
    });

    it('lancia BadRequestException se la campagna non e QUEUED ne CHECKING_INAD', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, status: CampaignStatus.DRAFT });
      await expect(service.cancel('c1', ADMIN_REQUESTER)).rejects.toThrow('Solo campagne in corso o in verifica INAD possono essere annullate');
    });

    it('lancia ForbiddenException se il requester non-admin non è il creatore', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c1', status: CampaignStatus.QUEUED, createdBy: 'op1' });
      await expect(service.cancel('c1', { username: 'op2', role: 'user' })).rejects.toThrow(ForbiddenException);
    });

    it('rimuove i job in coda, marca CANCELLED recipient/attempt/campagna, salta i job gia attivi', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c1', status: CampaignStatus.QUEUED, channelType: 'EMAIL' });
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1' }, { id: 'r2' }]);
      mockAttemptRepo.find = jest.fn().mockResolvedValueOnce([
        { id: 'att-1', recipientId: 'r1' },
        { id: 'att-2', recipientId: 'r2' },
      ]);
      const removeOk = jest.fn().mockResolvedValue(undefined);
      const removeFails = jest.fn().mockRejectedValue(new Error('job is active'));
      mockQueue.getJob
        .mockResolvedValueOnce({ id: 'att-1', remove: removeOk })
        .mockResolvedValueOnce({ id: 'att-2', remove: removeFails });
      mockAttemptRepo.update = jest.fn().mockResolvedValue(undefined);
      mockRecipientRepo.update = jest.fn().mockResolvedValue(undefined);

      const result = await service.cancel('c1', ADMIN_REQUESTER);

      expect(mockQueue.getJob).toHaveBeenNthCalledWith(1, 'EMAIL', 'att-1');
      expect(mockQueue.getJob).toHaveBeenNthCalledWith(2, 'EMAIL', 'att-2');
      expect(removeOk).toHaveBeenCalled();
      expect(removeFails).toHaveBeenCalled();
      expect(mockAttemptRepo.update).toHaveBeenCalledWith({ id: In(['att-1']) }, { status: AttemptStatus.CANCELLED });
      expect(mockRecipientRepo.update).toHaveBeenCalledWith({ id: In(['r1']) }, { status: RecipientStatus.CANCELLED });
      expect(mockQb.set).toHaveBeenCalledWith({ status: CampaignStatus.CANCELLED, completedAt: expect.any(Date) });
      expect(result).toEqual({ cancelled: 1, campaignId: 'c1' });
    });

    it('annulla anche i destinatari PENDING_REVIEW (PEC da verificare), senza cercare job', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c1', status: CampaignStatus.QUEUED, channelType: 'PEC' });
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1', status: RecipientStatus.PENDING_REVIEW }]);
      mockAttemptRepo.find = jest.fn();
      mockAttemptRepo.update = jest.fn().mockResolvedValue(undefined);
      mockRecipientRepo.update = jest.fn().mockResolvedValue(undefined);

      const result = await service.cancel('c1', ADMIN_REQUESTER);

      const where = mockRecipientRepo.find.mock.calls.at(-1)[0].where;
      expect(where.status.value).toContain(RecipientStatus.PENDING_REVIEW);
      expect(mockAttemptRepo.find).not.toHaveBeenCalled();
      expect(mockRecipientRepo.update).toHaveBeenCalledWith({ id: In(['r1']) }, { status: RecipientStatus.CANCELLED });
      expect(result).toEqual({ cancelled: 1, campaignId: 'c1' });
    });

    it('non aggiorna nulla se non ci sono destinatari in coda (nessun job da rimuovere)', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c1', status: CampaignStatus.QUEUED, channelType: 'EMAIL' });
      mockRecipientRepo.find.mockResolvedValueOnce([]);
      mockAttemptRepo.update = jest.fn().mockResolvedValue(undefined);
      mockRecipientRepo.update = jest.fn().mockResolvedValue(undefined);

      const result = await service.cancel('c1', ADMIN_REQUESTER);

      expect(mockAttemptRepo.update).not.toHaveBeenCalled();
      expect(mockRecipientRepo.update).not.toHaveBeenCalled();
      expect(result).toEqual({ cancelled: 0, campaignId: 'c1' });
    });

    it('per campagne SEND annulla via update diretto DB, senza toccare BullMQ canale, ma rimuove i job PROTOCOLLAZIONE pendenti', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c1', status: CampaignStatus.QUEUED, channelType: 'SEND' });
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1' }, { id: 'r2' }]);
      mockAttemptRepo.find = jest.fn().mockResolvedValueOnce([
        { id: 'att-1', recipientId: 'r1' },
        { id: 'att-2', recipientId: 'r2' },
      ]);
      const updateQb = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }, { id: 'att-2' }] }),
      };
      mockAttemptRepo.createQueryBuilder = jest.fn().mockReturnValue(updateQb);
      mockRecipientRepo.update = jest.fn().mockResolvedValue(undefined);
      const removeOk = jest.fn().mockResolvedValue(undefined);
      mockQueue.getJob.mockResolvedValue({ id: 'job', remove: removeOk });

      const result = await service.cancel('c1', ADMIN_REQUESTER);

      expect(updateQb.set).toHaveBeenCalledWith({ status: AttemptStatus.CANCELLED });
      expect(updateQb.where).toHaveBeenCalledWith(
        'id IN (:...ids) AND status = :status',
        { ids: ['att-1', 'att-2'], status: AttemptStatus.QUEUED },
      );
      expect(mockQueue.getJob).toHaveBeenCalledWith('PROTOCOLLAZIONE', 'att-1');
      expect(mockQueue.getJob).toHaveBeenCalledWith('PROTOCOLLAZIONE', 'att-2');
      expect(removeOk).toHaveBeenCalledTimes(2);
      expect(mockRecipientRepo.update).toHaveBeenCalledWith({ id: In(['r1', 'r2']) }, { status: RecipientStatus.CANCELLED });
      expect(result).toEqual({ cancelled: 2, campaignId: 'c1' });
    });

    it('per campagne SEND non fallisce se il job PROTOCOLLAZIONE non esiste più (già consumato)', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c1', status: CampaignStatus.QUEUED, channelType: 'SEND' });
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1' }]);
      mockAttemptRepo.find = jest.fn().mockResolvedValueOnce([
        { id: 'att-1', recipientId: 'r1' },
      ]);
      const updateQb = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }] }),
      };
      mockAttemptRepo.createQueryBuilder = jest.fn().mockReturnValue(updateQb);
      mockRecipientRepo.update = jest.fn().mockResolvedValue(undefined);
      mockQueue.getJob.mockResolvedValueOnce(null);

      await expect(service.cancel('c1', ADMIN_REQUESTER)).resolves.toEqual({ cancelled: 1, campaignId: 'c1' });
    });

    it('per campagne SEND annulla solo i recipient il cui attempt è ancora QUEUED al momento dell\'update (race col demone invio)', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'c1', status: CampaignStatus.QUEUED, channelType: 'SEND' });
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1' }, { id: 'r2' }]);
      mockAttemptRepo.find = jest.fn().mockResolvedValueOnce([
        { id: 'att-1', recipientId: 'r1' },
        { id: 'att-2', recipientId: 'r2' },
      ]);
      // Il demone SendDispatchService ha già marcato att-2 SUCCESS tra la find()
      // e questo update: l'UPDATE guardato su status=QUEUED tocca solo att-1.
      const updateQb = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }] }),
      };
      mockAttemptRepo.createQueryBuilder = jest.fn().mockReturnValue(updateQb);
      mockRecipientRepo.update = jest.fn().mockResolvedValue(undefined);

      const result = await service.cancel('c1', ADMIN_REQUESTER);

      expect(mockRecipientRepo.update).toHaveBeenCalledWith({ id: In(['r1']) }, { status: RecipientStatus.CANCELLED });
      expect(mockRecipientRepo.update).not.toHaveBeenCalledWith({ id: In(['r1', 'r2']) }, expect.anything());
      expect(result).toEqual({ cancelled: 1, campaignId: 'c1' });
    });
  });

  describe('cancel — da CHECKING_INAD', () => {
    it('permette annullamento da CHECKING_INAD senza toccare job/attempt', async () => {
      const campaignChecking = { ...mockCampaign, id: 'c-cancel-inad', status: CampaignStatus.CHECKING_INAD };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignChecking);
      mockRecipientRepo.find.mockResolvedValue([]);
      mockCampaignQb.execute.mockResolvedValue({ affected: 1 });

      const result = await service.cancel('c-cancel-inad', ADMIN_REQUESTER);

      expect(result.campaignId).toBe('c-cancel-inad');
      expect(mockCampaignQb.set).toHaveBeenCalledWith(expect.objectContaining({ status: CampaignStatus.CANCELLED }));
    });
  });

  describe('skipInadCheck', () => {
    it('salta la verifica INAD e lancia con i canali originali', async () => {
      const campaignChecking = {
        ...mockCampaign,
        id: 'c-skip-1',
        channelType: 'EMAIL',
        status: CampaignStatus.CHECKING_INAD,
        channelConfig: {},
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignChecking);
      mockRecipientRepo.find.mockResolvedValue([{ id: 'r1' }]);
      mockAttemptRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ raw: [{ id: 'att-1' }] }),
      });

      const result = await service.skipInadCheck('c-skip-1');

      expect(result.launched).toBe(1);
      expect(mockCampaignRepo.save).toHaveBeenCalledWith(expect.objectContaining({ status: CampaignStatus.QUEUED }));
    });

    it('rifiuta se la campagna non è in CHECKING_INAD', async () => {
      const campaignQueued = { ...mockCampaign, id: 'c-skip-2', status: CampaignStatus.QUEUED };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignQueued);
      await expect(service.skipInadCheck('c-skip-2')).rejects.toThrow(BadRequestException);
    });

    it('non ricrea gli attempt se un\'altra invocazione concorrente ha già vinto la transizione', async () => {
      const campaignChecking = {
        ...mockCampaign,
        id: 'c-skip-race',
        channelType: 'EMAIL',
        status: CampaignStatus.CHECKING_INAD,
        channelConfig: {},
      };
      mockCampaignRepo.findOneBy.mockResolvedValue(campaignChecking);
      mockCampaignQb.execute.mockResolvedValueOnce({ affected: 0 });

      const result = await service.skipInadCheck('c-skip-race');

      expect(result).toEqual({ launched: 0, campaignId: 'c-skip-race' });
      expect(mockRecipientRepo.find).not.toHaveBeenCalled();
    });
  });

  describe('CampaignsService.getSendStageCounts', () => {
    it('calcola gli stadi basandosi sull\'ultimo attempt per ciascun destinatario', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ id: 'camp-1', channelType: 'SEND' });
      mockRecipientRepo.find.mockResolvedValueOnce([{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }, { id: 'r4' }]);
      mockAttemptRepo.find.mockResolvedValueOnce([
        { recipientId: 'r1', attemptNumber: 1, status: AttemptStatus.FAILED, protocolledAt: null },
        { recipientId: 'r1', attemptNumber: 2, status: AttemptStatus.FAILED, protocolledAt: null },
        { recipientId: 'r2', attemptNumber: 1, status: AttemptStatus.QUEUED, protocolledAt: new Date() },
        { recipientId: 'r3', attemptNumber: 1, status: AttemptStatus.SUCCESS, protocolledAt: new Date() },
        { recipientId: 'r4', attemptNumber: 1, status: AttemptStatus.QUEUED, protocolledAt: null },
      ]);

      const result = await service.getSendStageCounts('camp-1');

      expect(result).toEqual({ queued: 1, protocollato: 1, inviato: 1, fallito: 1 });
    });

    it('lancia NotFoundException se la campagna non esiste', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);
      await expect(service.getSendStageCounts('camp-inesistente')).rejects.toThrow(NotFoundException);
    });
  });

  describe('launchTestSend', () => {
    it('launchTestSend(): un user non può inviare il test della campagna di un altro operatore', async () => {
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'parent-1', createdBy: 'op1' });

      await expect(service.launchTestSend(
        'parent-1',
        { codiceFiscale: 'RSSMRA80A01H501U', extraData: {} },
        { username: 'dirigente', role: 'user' },
      )).rejects.toThrow('altro operatore');
      expect(mockCampaignRepo.save).not.toHaveBeenCalled();
    });

    it.each(['SEND', 'POSTAL'])('launchTestSend(): rifiuta il canale %s (a pagamento; POSTAL senza App IO né INAD)', async (channelType) => {
      // Controllo INAD spento: un mock lasciato attivo da un test precedente lo accenderebbe.
      mockSettings.get.mockImplementation(async () => null);
      mockCampaignRepo.findOneBy.mockResolvedValueOnce({ ...mockCampaign, id: 'parent-1', channelType, createdBy: 'user1', channelConfig: { protocolla: true } });

      await expect(service.launchTestSend(
        'parent-1',
        { codiceFiscale: 'RSSMRA80A01H501U', extraData: {} },
        { username: 'user1', role: 'user' },
      )).rejects.toThrow('Invio di prova non disponibile');
      expect(mockCampaignRepo.save).not.toHaveBeenCalled();
      expect(mockCampaignRepo.create).not.toHaveBeenCalled();
      expect(mockQueue.addBulk).not.toHaveBeenCalled();
    });

    it('POSTAL con INAD attivo ma CF di prova senza domicilio digitale → bloccato, nessun invio', async () => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const parent = {
        id: 'parent-1',
        name: 'Campagna Raccomandata AR',
        channelType: 'POSTAL',
        channelConfig: { attachments: [{ key: 'file', label: 'Avviso' }] },
        createdBy: 'operator1',
      };
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(parent).mockResolvedValueOnce(null);
      const child = { ...parent, id: 'child-1', isTest: true, parentCampaignId: 'parent-1' };
      mockCampaignRepo.create.mockReturnValue(child);
      mockCampaignRepo.save.mockResolvedValue(child);
      const testRecipient = { id: 'recipient-test', campaignId: 'child-1', codiceFiscale: 'RSSMRA80A01H501U', extraData: { file: 'xyz.pdf' } };
      mockRecipientRepo.create.mockReturnValue(testRecipient);
      mockRecipientRepo.save.mockResolvedValue(testRecipient);
      mockRecipientRepo.find.mockResolvedValue([
        { id: 'recipient-test', codiceFiscale: 'RSSMRA80A01H501U', extraData: { file: 'xyz.pdf' }, pec: null },
      ]);
      const childDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-testsend-noinad-'));
      fs.writeFileSync(join(childDir, 'xyz.pdf'), '%PDF');
      (getUploadsDir as jest.Mock).mockImplementation((id: string) => (id === 'child-1' ? childDir : '/tmp/comunicapa-nonexistent-parent-dir'));
      mockInadService.extractDigitalAddress.mockResolvedValue({ found: false });

      try {
        const result = await service.launchTestSend('parent-1', { codiceFiscale: 'RSSMRA80A01H501U', extraData: { file: 'xyz.pdf' } }, ADMIN_REQUESTER);

        expect(result.blocked).toBe(true);
        expect(result.message).toContain('domicilio digitale');
        expect(mockRecipientRepo.delete).toHaveBeenCalledWith({ id: 'recipient-test' });
        expect(mockQueue.addBulk).not.toHaveBeenCalled();
      } finally {
        mockSettings.get.mockImplementation(async () => null);
        fs.rmSync(childDir, { recursive: true, force: true });
      }
    });

    it('crea una campagna figlia isTest=true al primo invio di prova', async () => {
      const parent = {
        id: 'parent-1',
        name: 'Campagna TARI 2026',
        channelType: 'EMAIL',
        channelConfig: { subject: 'Avviso', body: 'Corpo' },
        createdBy: 'operator1',
        signerUsername: 'verdi',
      };
      mockCampaignRepo.findOneBy
        .mockResolvedValueOnce(parent) // findOneBy({id: parentCampaignId})
        .mockResolvedValueOnce(null); // findOneBy({parentCampaignId, isTest: true}) -> nessun child esistente
      mockCampaignRepo.create.mockReturnValue({ ...parent, id: 'child-1', isTest: true, parentCampaignId: 'parent-1' });
      mockCampaignRepo.save.mockResolvedValue({ ...parent, id: 'child-1', isTest: true, parentCampaignId: 'parent-1' });
      mockRecipientRepo.create.mockReturnValue({ id: 'recipient-1' });
      mockRecipientRepo.save.mockResolvedValue({ id: 'recipient-1' });

      const insertResult = { raw: [{ id: 'attempt-1' }] };
      mockAttemptRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue(insertResult),
      });
      mockRecipientRepo.update.mockResolvedValue(undefined);
      mockAttemptRepo.findOne.mockResolvedValue({ id: 'attempt-1' });
      mockQueue.addBulk.mockResolvedValue(undefined);

      const dto = { codiceFiscale: 'RSSMRA80A01H501U', email: 'test@example.com', extraData: { full_name: 'Mario Rossi' } };
      const result = await service.launchTestSend('parent-1', dto, ADMIN_REQUESTER);

      expect(result.testCampaignId).toBe('child-1');
      expect(result.attemptId).toBeTruthy();
      expect(mockCampaignRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ isTest: true, parentCampaignId: 'parent-1', name: '[TEST] Campagna TARI 2026', signerUsername: 'verdi' }),
      );
    });

    it('riusa la campagna figlia esistente al secondo invio di prova, aggiornando channelConfig', async () => {
      const parent = {
        id: 'parent-1',
        name: 'Campagna TARI 2026',
        channelType: 'EMAIL',
        channelConfig: { subject: 'Nuovo oggetto' },
        createdBy: 'operator1',
      };
      const existingChild = { id: 'child-1', isTest: true, parentCampaignId: 'parent-1', channelType: 'EMAIL', channelConfig: {} };
      mockCampaignRepo.findOneBy.mockResolvedValueOnce(parent).mockResolvedValueOnce(existingChild);
      mockCampaignRepo.update.mockResolvedValue(undefined);
      mockRecipientRepo.create.mockReturnValue({ id: 'recipient-2' });
      mockRecipientRepo.save.mockResolvedValue({ id: 'recipient-2' });

      const insertResult = { raw: [{ id: 'attempt-2' }] };
      mockAttemptRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue(insertResult),
      });
      mockRecipientRepo.update.mockResolvedValue(undefined);
      mockAttemptRepo.findOne.mockResolvedValue({ id: 'attempt-2' });
      mockQueue.addBulk.mockResolvedValue(undefined);

      const dto = { codiceFiscale: 'VRDLGU85B02H501X', extraData: {} };
      const result = await service.launchTestSend('parent-1', dto, ADMIN_REQUESTER);

      expect(result.testCampaignId).toBe('child-1');
      expect(mockCampaignRepo.create).not.toHaveBeenCalled();
      expect(mockCampaignRepo.update).toHaveBeenCalledWith({ id: 'child-1' }, { channelConfig: parent.channelConfig });
    });

    describe('con cartelle upload reali su disco', () => {
      let parentDir: string;
      let childDir: string;

      beforeEach(() => {
        parentDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-testsend-parent-'));
        childDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-testsend-child-'));
        (getUploadsDir as jest.Mock).mockImplementation((id: string) => (id === 'parent-1' ? parentDir : childDir));
      });

      afterEach(() => {
        fs.rmSync(parentDir, { recursive: true, force: true });
        fs.rmSync(childDir, { recursive: true, force: true });
      });

      it('copia fisicamente gli allegati dalla cartella upload della madre a quella della figlia, svuotandola prima', async () => {
        const parent = { id: 'parent-1', name: 'Campagna TARI 2026', channelType: 'EMAIL', channelConfig: {}, createdBy: 'operator1' };
        mockCampaignRepo.findOneBy
          .mockResolvedValueOnce(parent) // findOneBy({id: parentCampaignId})
          .mockResolvedValueOnce(null); // nessun child esistente
        mockCampaignRepo.create.mockReturnValue({ ...parent, id: 'child-1', isTest: true, parentCampaignId: 'parent-1' });
        mockCampaignRepo.save.mockResolvedValue({ ...parent, id: 'child-1', isTest: true, parentCampaignId: 'parent-1' });
        mockRecipientRepo.create.mockReturnValue({ id: 'recipient-1' });
        mockRecipientRepo.save.mockResolvedValue({ id: 'recipient-1' });
        mockAttemptRepo.createQueryBuilder.mockReturnValue({
          insert: jest.fn().mockReturnThis(),
          into: jest.fn().mockReturnThis(),
          values: jest.fn().mockReturnThis(),
          returning: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-1' }] }),
        });
        mockAttemptRepo.findOne.mockResolvedValue({ id: 'attempt-1' });
        mockQueue.addBulk.mockResolvedValue(undefined);

        // Cartella madre con un allegato reale; cartella figlia con un file
        // stantio da una precedente prova, deve essere svuotata prima della copia.
        fs.writeFileSync(join(parentDir, 'avviso.pdf'), '%PDF');
        fs.writeFileSync(join(childDir, 'vecchio.pdf'), 'stale');

        await service.launchTestSend('parent-1', { codiceFiscale: 'RSSMRA80A01H501U', extraData: {} }, ADMIN_REQUESTER);

        expect(fs.existsSync(join(childDir, 'vecchio.pdf'))).toBe(false);
        expect(fs.existsSync(join(childDir, 'avviso.pdf'))).toBe(true);
        expect(fs.readFileSync(join(childDir, 'avviso.pdf'), 'utf8')).toBe('%PDF');
      });

      it("blocca il test-send se manca l'allegato mappato per il destinatario di prova appena creato — verifica il riordino (recipient creato prima del check allegati)", async () => {
        const parent = {
          id: 'parent-1',
          name: 'Campagna Email',
          channelType: 'EMAIL',
          channelConfig: { attachments: [{ key: 'file', label: 'Avviso' }] },
          createdBy: 'operator1',
        };
        const existingChild = {
          id: 'child-1',
          isTest: true,
          parentCampaignId: 'parent-1',
          channelType: 'EMAIL',
          channelConfig: {},
        };
        mockCampaignRepo.findOneBy.mockResolvedValueOnce(parent).mockResolvedValueOnce(existingChild);
        mockCampaignRepo.update.mockResolvedValue(undefined);

        const testRecipient = { id: 'recipient-test', campaignId: 'child-1', codiceFiscale: 'RSSMRA80A01H501U', extraData: { file: 'xyz.pdf' } };
        mockRecipientRepo.create.mockReturnValue(testRecipient);
        mockRecipientRepo.save.mockResolvedValue(testRecipient);
        // findMissingAttachments interroga i recipient PENDING della figlia: deve
        // vedere ESATTAMENTE il destinatario appena creato (non uno vuoto, non uno
        // stantio) — se il riordino del fix venisse invertito, questo mock non
        // verrebbe nemmeno raggiunto prima del check, e il blocco non scatterebbe
        // mai (nessun PENDING trovato), facendo fallire questo test.
        mockRecipientRepo.find.mockResolvedValueOnce([
          { id: 'recipient-test', codiceFiscale: 'RSSMRA80A01H501U', extraData: { file: 'xyz.pdf' } },
        ]);

        // Nessun file nella cartella madre/figlia: 'xyz.pdf' atteso dal CF di
        // prova non è presente -> findMissingAttachments deve segnalarlo.

        const result = await service.launchTestSend('parent-1', {
          codiceFiscale: 'RSSMRA80A01H501U',
          extraData: { file: 'xyz.pdf' },
        }, ADMIN_REQUESTER);

        expect(result.blocked).toBe(true);
        expect(result.message).toContain('Impossibile avviare');
        // Il recipient di prova È stato creato (prerequisito del fix — riordino),
        // ma viene ripulito perché il blocco è scattato.
        expect(mockRecipientRepo.save).toHaveBeenCalled();
        expect(mockRecipientRepo.delete).toHaveBeenCalledWith({ id: 'recipient-test' });
        // Nessun invio reale: createAttemptsAndEnqueue non deve mai essere raggiunto.
        expect(mockQueue.addBulk).not.toHaveBeenCalled();
      });
    });

    it.each(['EMAIL', 'POSTAL'])('applica lo stesso check INAD del lancio reale: destinatario di prova dirottato %s→PEC', async (channelType) => {
      mockSettings.get.mockImplementation(async (key?: string) => (key === 'inad.checkEnabled' ? true : null));
      const parent = {
        id: 'parent-1',
        name: 'Campagna di prova',
        channelType,
        channelConfig: { body: 'Avviso %%elenco_allegati%%', attachments: [{ key: 'file', label: 'Avviso' }] },
        createdBy: 'operator1',
      };
      mockCampaignRepo.findOneBy
        .mockResolvedValueOnce(parent)
        .mockResolvedValueOnce(null);
      const child = { ...parent, id: 'child-1', isTest: true, parentCampaignId: 'parent-1' };
      mockCampaignRepo.create.mockReturnValue(child);
      mockCampaignRepo.save.mockResolvedValue(child);

      const testRecipient = { id: 'recipient-test', campaignId: 'child-1', codiceFiscale: 'RSSMRA80A01H501U', extraData: { file: 'xyz.pdf' } };
      mockRecipientRepo.create.mockReturnValue(testRecipient);
      mockRecipientRepo.save.mockResolvedValue(testRecipient);
      // findMissingAttachments (allegato mappato "file" presente in extraData) + runInadExtractLoop
      // rileggono il recipient appena creato — stesso recipient in entrambi i punti.
      mockRecipientRepo.find.mockResolvedValue([
        { id: 'recipient-test', codiceFiscale: 'RSSMRA80A01H501U', extraData: { file: 'xyz.pdf' }, pec: null },
      ]);
      const childDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-testsend-inad-'));
      fs.writeFileSync(join(childDir, 'xyz.pdf'), '%PDF');
      (getUploadsDir as jest.Mock).mockImplementation((id: string) => (id === 'child-1' ? childDir : '/tmp/comunicapa-nonexistent-parent-dir'));
      mockRecipientRepo.update.mockResolvedValue(undefined);

      mockInadService.extractDigitalAddress.mockResolvedValue({
        found: true,
        data: { codiceFiscale: 'RSSMRA80A01H501U', since: '2026-01-01', digitalAddress: [{ digitalAddress: 'trovato@pec.it', usageInfo: { motivation: 'CESSAZIONE_VOLONTARIA', dateEndValidity: '2020-01-01' } }] },
      });

      const insertResult = { raw: [{ id: 'attempt-test' }] };
      const insertValues = jest.fn().mockReturnThis();
      mockAttemptRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: insertValues,
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue(insertResult),
      });
      mockAttemptRepo.findOne.mockResolvedValue({ id: 'attempt-test' });
      mockQueue.addBulk.mockResolvedValue(undefined);

      const result = await service.launchTestSend('parent-1', {
        codiceFiscale: 'RSSMRA80A01H501U',
        extraData: { file: 'xyz.pdf' },
      }, ADMIN_REQUESTER);

      expect(result.blocked).toBeUndefined();
      expect(mockInadService.extractDigitalAddress).toHaveBeenCalledWith('RSSMRA80A01H501U');
      expect(insertValues).toHaveBeenCalledWith([
        expect.objectContaining({ recipientId: 'recipient-test', channelType: 'PEC' }),
      ]);
      // Il job va accodato sulla coda PEC reale (dirottamento INAD), mai sulla
      // coda del canale della campagna.
      expect(mockQueue.addBulk).toHaveBeenCalledWith(
        'PEC',
        expect.arrayContaining([
          expect.objectContaining({ data: expect.objectContaining({ channel: 'PEC' }) }),
        ]),
      );
      fs.rmSync(childDir, { recursive: true, force: true });
    });
  });
});

describe('CampaignsService.getDuplicateSource', () => {
  const campaignRepoMock = { findOneBy: jest.fn() };
  const mockSettings = {
    get: jest.fn(async () => null),
  };
  const mockConfig = {
    get: jest.fn(() => 'test-secret'),
  };

  const buildModule = () =>
    Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: campaignRepoMock },
        { provide: getRepositoryToken(Recipient), useValue: {} },
        { provide: getRepositoryToken(NotificationAttempt), useValue: {} },
        { provide: getRepositoryToken(DownloadEvent), useValue: {} },
        { provide: NotificationQueuesService, useValue: {} },
        { provide: AppSettingsService, useValue: mockSettings },
        { provide: ConfigService, useValue: mockConfig },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();

  it('lancia NotFoundException se la campagna non esiste', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue(null);
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await expect(service.getDuplicateSource('missing-id')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('ritorna nome/canale/config della campagna sorgente, senza destinatari', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({
      id: 'c1',
      name: 'Avviso TARI 2026',
      description: 'Descrizione originale',
      channelType: 'EMAIL',
      channelConfig: { subject: 'Oggetto %nominativo%', body: '<p>Corpo</p>', mailConfigId: 'mc1' },
      status: CampaignStatus.COMPLETED,
      isLegalValue: false,
    });
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const result = await service.getDuplicateSource('c1');

    expect(result).toEqual({
      name: 'Avviso TARI 2026',
      description: 'Descrizione originale',
      channelType: 'EMAIL',
      channelConfig: { subject: 'Oggetto %nominativo%', body: '<p>Corpo</p>', mailConfigId: 'mc1' },
      status: CampaignStatus.COMPLETED,
      isLegalValue: false,
    });
  });
});

describe('CampaignsService.getFailures / retryRecipient', () => {
  const campaignRepoMock = { findOneBy: jest.fn(), decrement: jest.fn(), increment: jest.fn(), save: jest.fn((c) => c), update: jest.fn() };
  const recipientRepoMock = { findOne: jest.fn(), update: jest.fn(), find: jest.fn(), createQueryBuilder: jest.fn() };
  const attemptRepoMock = {
    find: jest.fn(),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const queuesMock = { addBulk: jest.fn(), removeFailedJob: jest.fn().mockResolvedValue(1) };
  const mockSettings = {
    get: jest.fn(async () => null),
  };
  const mockConfig = {
    get: jest.fn(() => 'test-secret'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const buildModule = () =>
    Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: campaignRepoMock },
        { provide: getRepositoryToken(Recipient), useValue: recipientRepoMock },
        { provide: getRepositoryToken(NotificationAttempt), useValue: attemptRepoMock },
        { provide: getRepositoryToken(DownloadEvent), useValue: {} },
        { provide: NotificationQueuesService, useValue: queuesMock },
        { provide: AppSettingsService, useValue: mockSettings },
        { provide: ConfigService, useValue: mockConfig },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();

  it('getFailures ritorna solo i destinatari il cui stato attuale è FAILED, con ultimo tentativo', async () => {
    const qb: any = {};
    ['leftJoin', 'select', 'addSelect', 'where', 'andWhere', 'orderBy'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getRawMany = jest.fn().mockResolvedValue([
      {
        recipientId: 'r1',
        codiceFiscale: 'RSSMRA80A01H501X',
        fullName: 'Mario Rossi',
        errorMessage: 'SMTP timeout',
        attemptNumber: 2,
        lastAttemptAt: new Date('2026-07-01T10:00:00Z'),
        recipientCreatedAt: new Date('2026-06-30T00:00:00Z'),
      },
    ]);
    recipientRepoMock.createQueryBuilder = jest.fn().mockReturnValue(qb);
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const result = await service.getFailures('c1');

    expect(recipientRepoMock.createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(qb.where).toHaveBeenCalledWith('r.campaignId = :campaignId', { campaignId: 'c1' });
    expect(qb.andWhere).toHaveBeenCalledWith('r.status = :status', { status: RecipientStatus.FAILED });
    expect(result).toEqual([{
      recipientId: 'r1',
      codiceFiscale: 'RSSMRA80A01H501X',
      fullName: 'Mario Rossi',
      errorMessage: 'SMTP timeout',
      attemptNumber: 2,
      lastAttemptAt: '2026-07-01T10:00:00.000Z',
    }]);
  });

  it('getFailures usa una query aggregata invece di una findOne per destinatario (no N+1)', async () => {
    const qb: any = {};
    ['leftJoin', 'select', 'addSelect', 'where', 'andWhere', 'orderBy'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getRawMany = jest.fn().mockResolvedValue([
      {
        recipientId: 'r1',
        codiceFiscale: 'AAA1',
        fullName: 'Mario Rossi',
        errorMessage: 'timeout',
        attemptNumber: 2,
        lastAttemptAt: new Date('2026-07-01T10:00:00Z'),
        recipientCreatedAt: new Date('2026-06-30T09:00:00Z'),
      },
      {
        recipientId: 'r2',
        codiceFiscale: 'BBB2',
        fullName: null,
        errorMessage: null,
        attemptNumber: null,
        lastAttemptAt: null,
        recipientCreatedAt: new Date('2026-06-30T09:05:00Z'),
      },
    ]);
    recipientRepoMock.createQueryBuilder = jest.fn().mockReturnValue(qb);
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const result = await service.getFailures('c1');

    expect(recipientRepoMock.createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(attemptRepoMock.findOne).not.toHaveBeenCalled();
    expect(result).toEqual([
      { recipientId: 'r1', codiceFiscale: 'AAA1', fullName: 'Mario Rossi', errorMessage: 'timeout', attemptNumber: 2, lastAttemptAt: '2026-07-01T10:00:00.000Z' },
      { recipientId: 'r2', codiceFiscale: 'BBB2', fullName: null, errorMessage: null, attemptNumber: 0, lastAttemptAt: '2026-06-30T09:05:00.000Z' },
    ]);
  });

  it('getFailures non ritorna un destinatario FAILED poi ritentato con successo (SENT)', async () => {
    // Il destinatario r1 è stato ritentato con successo: il suo stato attuale è SENT,
    // quindi la query su Recipient con status FAILED non lo include più anche se
    // esiste ancora una NotificationAttempt storica con status FAILED per lui.
    const qb: any = {};
    ['leftJoin', 'select', 'addSelect', 'where', 'andWhere', 'orderBy'].forEach((m) => {
      qb[m] = jest.fn().mockReturnValue(qb);
    });
    qb.getRawMany = jest.fn().mockResolvedValue([]);
    recipientRepoMock.createQueryBuilder = jest.fn().mockReturnValue(qb);
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const result = await service.getFailures('c1');

    expect(qb.where).toHaveBeenCalledWith('r.campaignId = :campaignId', { campaignId: 'c1' });
    expect(qb.andWhere).toHaveBeenCalledWith('r.status = :status', { status: RecipientStatus.FAILED });
    expect(result).toEqual([]);
  });

  it('retryRecipient crea un nuovo attempt, riaccoda il job e decrementa failedCount', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'EMAIL' });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED });
    attemptRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'attempt-1', attemptNumber: 1 });
    const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] });
    attemptRepoMock.createQueryBuilder.mockReturnValue({
      insert: () => ({ into: () => ({ values: () => ({ returning: () => ({ execute: insertExec }) }) }) }),
    });
    recipientRepoMock.update.mockResolvedValue({ affected: 1 });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const result = await service.retryRecipient('c1', 'r1');

    expect(recipientRepoMock.update).toHaveBeenCalledWith({ id: 'r1' }, { status: 'queued' });
    expect(campaignRepoMock.decrement).toHaveBeenCalledWith({ id: 'c1' }, 'failedCount', 1);
    expect(queuesMock.addBulk).toHaveBeenCalledWith('EMAIL', [
      { name: 'send', data: { campaignId: 'c1', recipientId: 'r1', attemptId: 'attempt-2', channel: 'EMAIL' }, opts: { jobId: 'attempt-2' } },
    ]);
    // Il fallimento del tentativo precedente non richiede più azioni: fuori dai job falliti.
    expect(queuesMock.removeFailedJob).toHaveBeenCalledWith('attempt-1');
    expect(result).toEqual({ requeued: true, attemptId: 'attempt-2' });
  });

  it('retryRecipient riesce anche se la rimozione del job fallito precedente non va', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'EMAIL' });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED });
    attemptRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'attempt-1', attemptNumber: 1 });
    attemptRepoMock.createQueryBuilder.mockReturnValue({
      insert: () => ({ into: () => ({ values: () => ({ returning: () => ({ execute: jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] }) }) }) }) }),
    });
    recipientRepoMock.update.mockResolvedValue({ affected: 1 });
    queuesMock.removeFailedJob.mockRejectedValueOnce(new Error('Redis giù'));

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await expect(service.retryRecipient('c1', 'r1')).resolves.toEqual({ requeued: true, attemptId: 'attempt-2' });
  });

  it('retryRecipient SEND: stesso atto già notificato allo stesso CF da altra campagna → bloccato, nessun nuovo attempt', async () => {
    const tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'comunicapa-dup-retry-'));
    tmpDirRef.dir = tmpDir;
    // Altri test sopra lasciano un mockImplementation per id: torna al default.
    (getUploadsDir as jest.Mock).mockImplementation(() => tmpDirRef.dir);
    fs.writeFileSync(join(tmpDir, 'atto.pdf'), 'stesso atto');
    const config = { protocolla: true, attachments: [{ key: 'doc', label: 'Atto' }] };
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND', channelConfig: config });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({
      id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED, codiceFiscale: 'RSSMRA80A01H501U', extraData: { doc: 'atto.pdf' },
    });
    const query = jest.fn(async (sql: string, _params?: unknown[]) => (sql.includes('SELECT') ? [{
      id: 'old-r', codice_fiscale: 'RSSMRA80A01H501U', extra_data: { doc: 'atto.pdf' },
      campaign_id: 'c-new', campaign_name: 'Rifatta', channel_config: config, created_at: new Date('2026-12-01T09:00:00Z'),
    }] : []));
    (recipientRepoMock as Record<string, unknown>).query = query;

    try {
      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);
      await expect(service.retryRecipient('c1', 'r1')).rejects.toThrow('già inviato con «Rifatta»');
      expect(attemptRepoMock.createQueryBuilder).not.toHaveBeenCalled();
      expect(recipientRepoMock.update).not.toHaveBeenCalled();
      expect(query.mock.calls.find(([sql]) => sql.includes('SELECT'))![1]).toEqual([['RSSMRA80A01H501U'], 'c1', 30]);
    } finally {
      delete (recipientRepoMock as Record<string, unknown>).query;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('retryRecipient su campagna COMPLETED la riporta a QUEUED (destinatario tornato realmente in coda)', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'EMAIL', status: CampaignStatus.COMPLETED });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED });
    attemptRepoMock.findOne = jest.fn().mockResolvedValue({ attemptNumber: 1 });
    const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] });
    attemptRepoMock.createQueryBuilder.mockReturnValue({
      insert: () => ({ into: () => ({ values: () => ({ returning: () => ({ execute: insertExec }) }) }) }),
    });
    recipientRepoMock.update.mockResolvedValue({ affected: 1 });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await service.retryRecipient('c1', 'r1');

    expect(campaignRepoMock.update).toHaveBeenCalledWith({ id: 'c1' }, { status: CampaignStatus.QUEUED, completedAt: null });
  });

  it('resolvePecReview accoda SOLO il destinatario risolto, mai altri PENDING della stessa campagna (bug reale: update di stato non scoped)', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'PEC', channelConfig: {} });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({
      id: 'r1',
      campaignId: 'c1',
      status: RecipientStatus.PENDING_REVIEW,
      inadCheck: { found: true, diverted: true, originalChannel: 'PEC', originalAddress: 'originale@pec.it', foundAddress: 'trovata@pec.it', checkedAt: '2026-09-17T00:00:00.000Z' },
    });
    const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-1' }] });
    let insertedValues: any;
    attemptRepoMock.createQueryBuilder.mockReturnValue({
      insert: () => ({ into: () => ({ values: (v: any) => { insertedValues = v; return { returning: () => ({ execute: insertExec }) }; } }) }),
    });
    recipientRepoMock.update.mockResolvedValue({ affected: 1 });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await service.resolvePecReview('c1', 'r1', true);

    // Un solo attempt creato, per r1 soltanto (mai un altro destinatario
    // PENDING preesistente per motivi indipendenti finirebbe qui dentro).
    expect(insertedValues).toEqual([expect.objectContaining({ recipientId: 'r1', channelType: 'PEC' })]);
    expect(queuesMock.addBulk).toHaveBeenCalledWith('PEC', [
      expect.objectContaining({ data: expect.objectContaining({ recipientId: 'r1', attemptId: 'attempt-1' }) }),
    ]);
    // L'update finale di stato (PENDING->QUEUED) deve essere scoped a
    // { id: In(['r1']) }, mai a { campaignId: 'c1' } da solo — quel filtro
    // più largo flipperebbe QUALUNQUE altro destinatario PENDING della
    // campagna senza avergli mai creato un attempt/job.
    const statusUpdateCall = recipientRepoMock.update.mock.calls.find(
      (call: any[]) => call[1]?.status === RecipientStatus.QUEUED,
    );
    expect(statusUpdateCall).toBeDefined();
    expect(statusUpdateCall![0]).not.toEqual({ campaignId: 'c1', status: RecipientStatus.PENDING });
    expect(statusUpdateCall![0].id).toEqual(In(['r1']));
  });

  it('retryRecipient su campagna QUEUED/RUNNING non tocca campaign.status (già non terminale)', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'EMAIL', status: CampaignStatus.RUNNING });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED });
    attemptRepoMock.findOne = jest.fn().mockResolvedValue({ attemptNumber: 1 });
    const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] });
    attemptRepoMock.createQueryBuilder.mockReturnValue({
      insert: () => ({ into: () => ({ values: () => ({ returning: () => ({ execute: insertExec }) }) }) }),
    });
    recipientRepoMock.update.mockResolvedValue({ affected: 1 });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await service.retryRecipient('c1', 'r1');

    expect(campaignRepoMock.update).not.toHaveBeenCalled();
  });

  it('retryRecipient preserva il canale overridden da INAD (PEC) invece del canale di campagna (EMAIL)', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'EMAIL', channelConfig: {} });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED });
    attemptRepoMock.findOne = jest.fn().mockResolvedValue({ attemptNumber: 1, channelType: 'PEC' });
    const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] });
    let insertedValues: any;
    attemptRepoMock.createQueryBuilder.mockReturnValue({
      insert: () => ({ into: () => ({ values: (v: any) => { insertedValues = v; return { returning: () => ({ execute: insertExec }) }; } }) }),
    });
    recipientRepoMock.update.mockResolvedValue({ affected: 1 });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await service.retryRecipient('c1', 'r1');

    expect(insertedValues.channelType).toBe('PEC');
    expect(queuesMock.addBulk).toHaveBeenCalledWith('PEC', [
      { name: 'send', data: { campaignId: 'c1', recipientId: 'r1', attemptId: 'attempt-2', channel: 'PEC' }, opts: { jobId: 'attempt-2' } },
    ]);
  });

  it('retryRecipient NON riaccoda job sul motore canale per campagne SEND (accoda invece PROTOCOLLAZIONE)', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND' });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED });
    attemptRepoMock.findOne = jest.fn().mockResolvedValue({ attemptNumber: 1 });
    const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] });
    attemptRepoMock.createQueryBuilder.mockReturnValue({
      insert: () => ({ into: () => ({ values: () => ({ returning: () => ({ execute: insertExec }) }) }) }),
    });
    recipientRepoMock.update.mockResolvedValue({ affected: 1 });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const result = await service.retryRecipient('c1', 'r1');

    expect(queuesMock.addBulk).not.toHaveBeenCalledWith('SEND', expect.anything());
    expect(queuesMock.addBulk).toHaveBeenCalledWith('PROTOCOLLAZIONE', [
      { name: 'send', data: { campaignId: 'c1', recipientId: 'r1', attemptId: 'attempt-2', channel: 'SEND' }, opts: { jobId: 'attempt-2' } },
    ]);
    expect(result).toEqual({ requeued: true, attemptId: 'attempt-2' });
  });

  it('retryRecipient per SEND eredita protocolNumber/protocolYear/protocolledAt se l\'ultimo attempt era già protocollato', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND' });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED });
    const protocolledAt = new Date('2026-07-14T09:16:25.603Z');
    attemptRepoMock.findOne = jest.fn().mockResolvedValue({
      attemptNumber: 1,
      protocolNumber: 44919,
      protocolYear: 2026,
      protocolledAt,
    });
    const valuesFn = jest.fn().mockReturnThis();
    const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] });
    attemptRepoMock.createQueryBuilder.mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: valuesFn,
      returning: jest.fn().mockReturnThis(),
      execute: insertExec,
    });
    recipientRepoMock.update.mockResolvedValue({ affected: 1 });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await service.retryRecipient('c1', 'r1');

    expect(valuesFn).toHaveBeenCalledWith(expect.objectContaining({
      protocolNumber: 44919,
      protocolYear: 2026,
      protocolledAt,
    }));
    // Protocollo ereditato: nessun bisogno di riprotocollare, nessun job accodato.
    expect(queuesMock.addBulk).not.toHaveBeenCalled();
  });

  it('retryRecipient per SEND NON eredita protocollo se l\'ultimo attempt non era mai stato protocollato', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND' });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED });
    attemptRepoMock.findOne = jest.fn().mockResolvedValue({ attemptNumber: 1, protocolNumber: null, protocolYear: null, protocolledAt: null });
    const valuesFn = jest.fn().mockReturnThis();
    const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] });
    attemptRepoMock.createQueryBuilder.mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: valuesFn,
      returning: jest.fn().mockReturnThis(),
      execute: insertExec,
    });
    recipientRepoMock.update.mockResolvedValue({ affected: 1 });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await service.retryRecipient('c1', 'r1');

    const insertedValues = valuesFn.mock.calls[0][0];
    expect(insertedValues.protocolNumber).toBeUndefined();
    expect(insertedValues.protocolYear).toBeUndefined();
    expect(insertedValues.protocolledAt).toBeUndefined();
    // Nessun protocollo ereditato: va (ri)protocollato dal motore dedicato.
    expect(queuesMock.addBulk).toHaveBeenCalledWith('PROTOCOLLAZIONE', [
      { name: 'send', data: { campaignId: 'c1', recipientId: 'r1', attemptId: 'attempt-2', channel: 'SEND' }, opts: { jobId: 'attempt-2' } },
    ]);
  });

  it('retryRecipient per SEND eredita uploadedDocuments se l\'ultimo attempt aveva già caricato allegati', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND' });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED });
    const protocolledAt = new Date('2026-07-14T09:16:25.603Z');
    const uploadedDocuments = [{ docIdx: 0, key: 'key-old', versionToken: 'vt-old', sha256Base64: 'sha-old==' }];
    attemptRepoMock.findOne = jest.fn().mockResolvedValue({
      attemptNumber: 1,
      protocolNumber: 44919,
      protocolYear: 2026,
      protocolledAt,
      uploadedDocuments,
    });
    const valuesFn = jest.fn().mockReturnThis();
    const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] });
    attemptRepoMock.createQueryBuilder.mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: valuesFn,
      returning: jest.fn().mockReturnThis(),
      execute: insertExec,
    });
    recipientRepoMock.update.mockResolvedValue({ affected: 1 });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await service.retryRecipient('c1', 'r1');

    expect(valuesFn).toHaveBeenCalledWith(expect.objectContaining({ uploadedDocuments }));
  });

  it('retryRecipient per SEND NON eredita uploadedDocuments se l\'ultimo attempt non aveva caricato nulla', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND' });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED });
    attemptRepoMock.findOne = jest.fn().mockResolvedValue({
      attemptNumber: 1,
      protocolNumber: 44919,
      protocolYear: 2026,
      protocolledAt: new Date('2026-07-14T09:16:25.603Z'),
      uploadedDocuments: null,
    });
    const valuesFn = jest.fn().mockReturnThis();
    const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] });
    attemptRepoMock.createQueryBuilder.mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: valuesFn,
      returning: jest.fn().mockReturnThis(),
      execute: insertExec,
    });
    recipientRepoMock.update.mockResolvedValue({ affected: 1 });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await service.retryRecipient('c1', 'r1');

    const insertedValues = valuesFn.mock.calls[0][0];
    expect(insertedValues.uploadedDocuments).toBeUndefined();
  });

  it('retryRecipient lancia NotFoundException se il recipientId non esiste', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'EMAIL' });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue(null);

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await expect(service.retryRecipient('c1', 'no-exist')).rejects.toThrow(NotFoundException);
    expect(queuesMock.addBulk).not.toHaveBeenCalled();
    expect(campaignRepoMock.decrement).not.toHaveBeenCalled();
  });

  it('retryRecipient lancia NotFoundException se il recipient appartiene a un\'altra campagna', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'EMAIL' });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c2-altra-campagna', status: RecipientStatus.FAILED });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await expect(service.retryRecipient('c1', 'r1')).rejects.toThrow(NotFoundException);
    expect(queuesMock.addBulk).not.toHaveBeenCalled();
    expect(campaignRepoMock.decrement).not.toHaveBeenCalled();
  });

  it('retryRecipient lancia BadRequestException se il recipient non è in stato FAILED', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'EMAIL' });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.SENT });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await expect(service.retryRecipient('c1', 'r1')).rejects.toThrow(BadRequestException);
    expect(queuesMock.addBulk).not.toHaveBeenCalled();
    expect(campaignRepoMock.decrement).not.toHaveBeenCalled();
  });

  it('retryRecipient lancia BadRequestException se la campagna è CANCELLED', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'EMAIL', status: CampaignStatus.CANCELLED });
    recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED });

    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await expect(service.retryRecipient('c1', 'r1')).rejects.toThrow(
      'Non è possibile rimettere in coda destinatari di una campagna annullata',
    );
    expect(queuesMock.addBulk).not.toHaveBeenCalled();
    expect(campaignRepoMock.decrement).not.toHaveBeenCalled();
  });

  describe('updateRecipientAddressAndRetry', () => {
    it('scrive le colonne physicalAddressConfig esistenti su extraData e rimette in coda', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({
        id: 'c1',
        channelType: 'POSTAL',
        channelConfig: { physicalAddressConfig: { enabled: true, addressColumn: 'via', municipalityColumn: 'comune', zipColumn: 'cap', provinceColumn: 'prov', countryColumn: 'paese' } },
      });
      recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED, extraData: { via: 'Via Vecchia 1', comune: 'Roma' } });
      attemptRepoMock.findOne = jest.fn().mockResolvedValue({ attemptNumber: 1 });
      const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] });
      attemptRepoMock.createQueryBuilder.mockReturnValue({
        insert: () => ({ into: () => ({ values: () => ({ returning: () => ({ execute: insertExec }) }) }) }),
      });

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.updateRecipientAddressAndRetry('c1', 'r1', {
        address: 'Strada Vicinale Camerlengo 3',
        municipality: 'Montesilvano',
        zip: '65015',
        province: 'PE',
      });

      expect(recipientRepoMock.update).toHaveBeenCalledWith('r1', {
        extraData: { via: 'Strada Vicinale Camerlengo 3', comune: 'Montesilvano', cap: '65015', prov: 'PE', paese: '' },
      });
      expect(result).toEqual({ requeued: true, attemptId: 'attempt-2' });
    });

    it('persiste fullName sul recipient se fornito nel dto', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({
        id: 'c1',
        channelType: 'POSTAL',
        channelConfig: { physicalAddressConfig: { enabled: true, addressColumn: 'via', municipalityColumn: 'comune' } },
      });
      recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED, extraData: {} });
      attemptRepoMock.findOne = jest.fn().mockResolvedValue({ attemptNumber: 1 });
      const insertExec = jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] });
      attemptRepoMock.createQueryBuilder.mockReturnValue({
        insert: () => ({ into: () => ({ values: () => ({ returning: () => ({ execute: insertExec }) }) }) }),
      });

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      await service.updateRecipientAddressAndRetry('c1', 'r1', {
        address: 'Via Roma 1',
        municipality: 'Montesilvano',
        province: 'PE',
        fullName: "D'Angelo Davide",
      });

      expect(recipientRepoMock.update).toHaveBeenCalledWith('r1', expect.objectContaining({ fullName: "D'Angelo Davide" }));
    });

    it('crea un physicalAddressConfig self-bootstrap se la campagna non ne ha mai avuto uno', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'POSTAL', channelConfig: {} });
      recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED, extraData: {} });
      attemptRepoMock.findOne = jest.fn().mockResolvedValue({ attemptNumber: 1 });
      attemptRepoMock.createQueryBuilder.mockReturnValue({
        insert: () => ({ into: () => ({ values: () => ({ returning: () => ({ execute: jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] }) }) }) }) }),
      });

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      await service.updateRecipientAddressAndRetry('c1', 'r1', {
        address: 'Rue Dodonee 132', municipality: 'Uccle', country: 'Belgio',
      });

      expect(campaignRepoMock.save).toHaveBeenCalledWith(expect.objectContaining({
        channelConfig: expect.objectContaining({
          physicalAddressConfig: { enabled: true, addressColumn: '_editAddress', municipalityColumn: '_editMunicipality', zipColumn: '_editZip', provinceColumn: '_editProvince', countryColumn: '_editCountry' },
        }),
      }));
      expect(recipientRepoMock.update).toHaveBeenCalledWith('r1', {
        extraData: { _editAddress: 'Rue Dodonee 132', _editMunicipality: 'Uccle', _editZip: '', _editProvince: '', _editCountry: 'Belgio' },
      });
    });

    it('forza il recipient a FAILED prima del retry se è ancora SENT (errore di consegna POSTAL post-accettazione, es. CodiceErrore reale su attempt status=SUCCESS)', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({
        id: 'c1',
        channelType: 'POSTAL',
        channelConfig: { physicalAddressConfig: { enabled: true, addressColumn: 'via', municipalityColumn: 'comune' } },
      });
      // Prima lettura (updateRecipientAddressAndRetry): ancora SENT. Seconda
      // lettura (re-fetch fresco dentro retryRecipient): già FAILED, riflette
      // il recipientRepo.update({status: FAILED}) appena eseguito — un mock
      // singolo con mockResolvedValue (non Once) non lo simulerebbe.
      recipientRepoMock.findOne = jest.fn()
        .mockResolvedValueOnce({ id: 'r1', campaignId: 'c1', status: RecipientStatus.SENT, extraData: {} })
        .mockResolvedValueOnce({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED, extraData: {} });
      attemptRepoMock.findOne = jest.fn().mockResolvedValue({ attemptNumber: 1 });
      attemptRepoMock.createQueryBuilder.mockReturnValue({
        insert: () => ({ into: () => ({ values: () => ({ returning: () => ({ execute: jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] }) }) }) }) }),
      });

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.updateRecipientAddressAndRetry('c1', 'r1', { address: 'Strada Vicinale Camerlengo 3', municipality: 'Montesilvano', province: 'PE' });

      expect(recipientRepoMock.update).toHaveBeenCalledWith('r1', { status: RecipientStatus.FAILED });
      expect(campaignRepoMock.decrement).toHaveBeenCalledWith({ id: 'c1' }, 'sentCount', 1);
      expect(campaignRepoMock.increment).toHaveBeenCalledWith({ id: 'c1' }, 'failedCount', 1);
      expect(result).toEqual({ requeued: true, attemptId: 'attempt-2' });
    });

    it('non forza alcuna transizione se il recipient è già FAILED', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({
        id: 'c1',
        channelType: 'POSTAL',
        channelConfig: { physicalAddressConfig: { enabled: true, addressColumn: 'via', municipalityColumn: 'comune' } },
      });
      recipientRepoMock.findOne = jest.fn().mockResolvedValue({ id: 'r1', campaignId: 'c1', status: RecipientStatus.FAILED, extraData: {} });
      attemptRepoMock.findOne = jest.fn().mockResolvedValue({ attemptNumber: 1 });
      attemptRepoMock.createQueryBuilder.mockReturnValue({
        insert: () => ({ into: () => ({ values: () => ({ returning: () => ({ execute: jest.fn().mockResolvedValue({ raw: [{ id: 'attempt-2' }] }) }) }) }) }),
      });

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      await service.updateRecipientAddressAndRetry('c1', 'r1', { address: 'Via Roma 1', municipality: 'Roma', province: 'RM' });

      expect(campaignRepoMock.increment).not.toHaveBeenCalledWith({ id: 'c1' }, 'failedCount', 1);
      expect(campaignRepoMock.decrement).not.toHaveBeenCalledWith({ id: 'c1' }, 'sentCount', 1);
    });

    it('rifiuta canali diversi da POSTAL/SEND', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'EMAIL', channelConfig: {} });

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      await expect(service.updateRecipientAddressAndRetry('c1', 'r1', { address: 'Via Roma 1', municipality: 'Roma', province: 'RM' }))
        .rejects.toThrow('Correzione indirizzo disponibile solo per campagne POSTAL o SEND');
      expect(recipientRepoMock.update).not.toHaveBeenCalled();
    });
  });
});

describe('CampaignsService.getFailuresByReason', () => {
  it('raggruppa i destinatari falliti per errorMessage con conteggio decrescente', async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: {} },
        { provide: getRepositoryToken(Recipient), useValue: {} },
        { provide: getRepositoryToken(NotificationAttempt), useValue: {} },
        { provide: getRepositoryToken(DownloadEvent), useValue: {} },
        { provide: NotificationQueuesService, useValue: {} },
        { provide: AppSettingsService, useValue: { get: jest.fn(async () => null) } },
        { provide: ConfigService, useValue: { get: jest.fn(() => 'test-secret') } },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();
    const service = moduleRef.get(CampaignsService);

    jest.spyOn(service, 'getFailures').mockResolvedValue([
      { recipientId: 'r1', codiceFiscale: 'AAA1', fullName: 'A', errorMessage: 'timeout', attemptNumber: 1, lastAttemptAt: '2026-07-01T00:00:00.000Z' },
      { recipientId: 'r2', codiceFiscale: 'BBB2', fullName: 'B', errorMessage: 'timeout', attemptNumber: 1, lastAttemptAt: '2026-07-01T00:00:00.000Z' },
      { recipientId: 'r3', codiceFiscale: 'CCC3', fullName: 'C', errorMessage: 'CF non valido', attemptNumber: 1, lastAttemptAt: '2026-07-01T00:00:00.000Z' },
      { recipientId: 'r4', codiceFiscale: 'DDD4', fullName: 'D', errorMessage: null, attemptNumber: 0, lastAttemptAt: '2026-07-01T00:00:00.000Z' },
    ]);

    const result = await service.getFailuresByReason('c1');

    expect(result).toEqual([
      { errorMessage: 'timeout', count: 2, recipientIds: ['r1', 'r2'] },
      { errorMessage: 'CF non valido', count: 1, recipientIds: ['r3'] },
      { errorMessage: 'Errore sconosciuto', count: 1, recipientIds: ['r4'] },
    ]);

    // Stesso errore SEND con traceId/timestamp diversi → un solo gruppo;
    // getFailedRecipientIdsByReason usa la stessa chiave, null = tutti.
    const sendErr = (t: string) => `SEND API error: HTTP 400 — {"traceId":"${t}","timestamp":"2026-12-10T13:4${t}:00Z","errors":[{"code":"PN_GENERIC_INVALIDPARAMETER","detail":"PagoPA applyCostFlg must not be valorized for any payment"}]}`;
    jest.spyOn(service, 'getFailures').mockResolvedValue([
      { recipientId: 's1', codiceFiscale: 'AAA1', fullName: 'A', errorMessage: sendErr('1'), attemptNumber: 1, lastAttemptAt: '2026-07-01T00:00:00.000Z' },
      { recipientId: 's2', codiceFiscale: 'BBB2', fullName: 'B', errorMessage: sendErr('2'), attemptNumber: 1, lastAttemptAt: '2026-07-01T00:00:00.000Z' },
      { recipientId: 's3', codiceFiscale: 'CCC3', fullName: 'C', errorMessage: 'timeout', attemptNumber: 1, lastAttemptAt: '2026-07-01T00:00:00.000Z' },
    ]);
    const sendGroups = await service.getFailuresByReason('c1');
    const reason = 'SEND API error: HTTP 400 — PN_GENERIC_INVALIDPARAMETER: PagoPA applyCostFlg must not be valorized for any payment';
    expect(sendGroups[0]).toEqual({ errorMessage: reason, count: 2, recipientIds: ['s1', 's2'] });
    expect(await service.getFailedRecipientIdsByReason('c1', reason)).toEqual(['s1', 's2']);
    expect(await service.getFailedRecipientIdsByReason('c1', null)).toEqual(['s1', 's2', 's3']);
  });
});


describe('CampaignsService.getDownloadReportRows', () => {
  it('mappa i destinatari della campagna nel formato report', async () => {
    const recipientRepoMock = { find: jest.fn() };
    const eventsQb: any = {};
    ['innerJoin', 'select', 'addSelect', 'where', 'groupBy'].forEach((m) => { eventsQb[m] = jest.fn().mockReturnValue(eventsQb); });
    eventsQb.getRawMany = jest.fn().mockResolvedValue([]);
    const downloadEventRepoMock = { createQueryBuilder: jest.fn().mockReturnValue(eventsQb) };
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: { findOneBy: jest.fn().mockResolvedValue({ id: 'c1', channelConfig: {} }) } },
        { provide: getRepositoryToken(Recipient), useValue: recipientRepoMock },
        { provide: getRepositoryToken(NotificationAttempt), useValue: {} },
        { provide: getRepositoryToken(DownloadEvent), useValue: downloadEventRepoMock },
        { provide: NotificationQueuesService, useValue: {} },
        { provide: AppSettingsService, useValue: { get: jest.fn(async () => null) } },
        { provide: ConfigService, useValue: { get: jest.fn(() => 'test-secret') } },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();
    const service = moduleRef.get(CampaignsService);

    recipientRepoMock.find = jest.fn().mockResolvedValueOnce([
      {
        codiceFiscale: 'AAA1',
        fullName: 'Mario Rossi',
        email: 'mario@example.com',
        pec: null,
        status: RecipientStatus.SENT,
        downloadCount: 1,
        lastDownloadedAt: new Date('2026-07-01T10:00:00Z'),
        extraData: {},
      },
    ]);

    const result = await service.getDownloadReportRows('c1');

    expect(recipientRepoMock.find).toHaveBeenCalledWith({
      where: { campaignId: 'c1' },
      select: { id: true, codiceFiscale: true, fullName: true, email: true, pec: true, status: true, downloadCount: true, lastDownloadedAt: true, extraData: true },
      order: { createdAt: 'ASC' },
    });
    expect(result).toEqual({
      hasExternalId: false,
      rows: [
        {
          codiceFiscale: 'AAA1',
          fullName: 'Mario Rossi',
          email: 'mario@example.com',
          pec: null,
          status: 'sent',
          downloadCount: 1,
          lastDownloadedAt: '2026-07-01T10:00:00.000Z',
          externalId: null,
        },
      ],
    });
  });

  it('espone externalId risolto da resolveExternalId e imposta hasExternalId', async () => {
    const recipientRepoMock = { find: jest.fn() };
    const eventsQb: any = {};
    ['innerJoin', 'select', 'addSelect', 'where', 'groupBy'].forEach((m) => { eventsQb[m] = jest.fn().mockReturnValue(eventsQb); });
    eventsQb.getRawMany = jest.fn().mockResolvedValue([]);
    const downloadEventRepoMock = { createQueryBuilder: jest.fn().mockReturnValue(eventsQb) };
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: { findOneBy: jest.fn().mockResolvedValue({ id: 'c1', channelConfig: { csvMapping: { externalId: 'id_pratica' } } }) } },
        { provide: getRepositoryToken(Recipient), useValue: recipientRepoMock },
        { provide: getRepositoryToken(NotificationAttempt), useValue: {} },
        { provide: getRepositoryToken(DownloadEvent), useValue: downloadEventRepoMock },
        { provide: NotificationQueuesService, useValue: {} },
        { provide: AppSettingsService, useValue: { get: jest.fn(async () => null) } },
        { provide: ConfigService, useValue: { get: jest.fn(() => 'test-secret') } },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();
    const service = moduleRef.get(CampaignsService);

    recipientRepoMock.find.mockResolvedValueOnce([
      { codiceFiscale: 'AAA1', fullName: 'Mario Rossi', email: null, pec: null, status: RecipientStatus.SENT, downloadCount: 0, lastDownloadedAt: null, extraData: { id_pratica: 'X-1' } },
    ]);

    const result = await service.getDownloadReportRows('c1');

    expect(result.hasExternalId).toBe(true);
    expect(result.rows[0].externalId).toBe('X-1');
  });

  it('bug reale: conta anche i download da Portale/App IO (solo DownloadEvent) e ne usa la data più recente', async () => {
    const recipientRepoMock = { find: jest.fn() };
    const eventsQb: any = {};
    ['innerJoin', 'select', 'addSelect', 'where', 'groupBy'].forEach((m) => { eventsQb[m] = jest.fn().mockReturnValue(eventsQb); });
    eventsQb.getRawMany = jest.fn().mockResolvedValue([
      { recipientId: 'r-portale', count: '2', last: new Date('2026-09-10T08:00:00Z') },
      { recipientId: 'r-link', count: '1', last: new Date('2026-07-01T10:00:00Z') },
    ]);
    const downloadEventRepoMock = { createQueryBuilder: jest.fn().mockReturnValue(eventsQb) };
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: { findOneBy: jest.fn().mockResolvedValue({ id: 'c1', channelConfig: {} }) } },
        { provide: getRepositoryToken(Recipient), useValue: recipientRepoMock },
        { provide: getRepositoryToken(NotificationAttempt), useValue: {} },
        { provide: getRepositoryToken(DownloadEvent), useValue: downloadEventRepoMock },
        { provide: NotificationQueuesService, useValue: {} },
        { provide: AppSettingsService, useValue: { get: jest.fn(async () => null) } },
        { provide: ConfigService, useValue: { get: jest.fn(() => 'test-secret') } },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();
    const service = moduleRef.get(CampaignsService);

    recipientRepoMock.find.mockResolvedValueOnce([
      { id: 'r-portale', codiceFiscale: 'AAA1', fullName: 'Mario Rossi', email: null, pec: null, status: RecipientStatus.SENT, downloadCount: 0, lastDownloadedAt: null, extraData: {} },
      { id: 'r-link', codiceFiscale: 'BBB2', fullName: 'Luigi Verdi', email: null, pec: null, status: RecipientStatus.SENT, downloadCount: 3, lastDownloadedAt: new Date('2026-08-01T10:00:00Z'), extraData: {} },
    ]);

    const result = await service.getDownloadReportRows('c1');

    expect(result.rows.map((r) => [r.downloadCount, r.lastDownloadedAt])).toEqual([
      [2, '2026-09-10T08:00:00.000Z'],
      [3, '2026-08-01T10:00:00.000Z'],
    ]);
    expect(eventsQb.where).toHaveBeenCalledWith('r.campaignId = :campaignId', { campaignId: 'c1' });
  });
});

describe('CampaignsService.updateDraft', () => {
  const campaignRepoMock = { findOneBy: jest.fn(), save: jest.fn((x) => x) };

  const buildModule = () =>
    Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: campaignRepoMock },
        { provide: getRepositoryToken(Recipient), useValue: {} },
        { provide: getRepositoryToken(NotificationAttempt), useValue: {} },
        { provide: getRepositoryToken(DownloadEvent), useValue: {} },
        { provide: NotificationQueuesService, useValue: {} },
        { provide: AppSettingsService, useValue: { get: jest.fn(async () => null) } },
        { provide: ConfigService, useValue: { get: jest.fn(() => 'test-secret') } },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();

  it('aggiorna una campagna in stato draft', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', status: CampaignStatus.DRAFT, name: 'Vecchio nome', channelConfig: {} });
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const result = await service.updateDraft('c1', { name: 'Nuovo nome', channelConfig: { subject: 'X' } });

    expect(result.name).toBe('Nuovo nome');
    expect(result.channelConfig).toEqual({ subject: 'X' });
  });

  it('aggiorna isLegalValue quando passato nel dto', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', status: CampaignStatus.DRAFT, name: 'X', channelConfig: {}, isLegalValue: false });
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const result = await service.updateDraft('c1', { isLegalValue: true });

    expect(result.isLegalValue).toBe(true);
  });

  it('rifiuta l aggiornamento se la campagna non e in draft', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', status: CampaignStatus.RUNNING });
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await expect(service.updateDraft('c1', { name: 'X' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('CampaignsService.updateCampaignContent', () => {
  const campaignRepoMock = { findOneBy: jest.fn(), save: jest.fn((x) => x) };

  const buildModule = () =>
    Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: campaignRepoMock },
        { provide: getRepositoryToken(Recipient), useValue: {} },
        { provide: getRepositoryToken(NotificationAttempt), useValue: {} },
        { provide: getRepositoryToken(DownloadEvent), useValue: {} },
        { provide: NotificationQueuesService, useValue: {} },
        { provide: AppSettingsService, useValue: { get: jest.fn(async () => null) } },
        { provide: ConfigService, useValue: { get: jest.fn(() => 'test-secret') } },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();

  it('campagna non terminale → BadRequestException', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'camp-1', status: CampaignStatus.RUNNING, channelConfig: {} });
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await expect(service.updateCampaignContent('camp-1', { body: 'nuovo' }, 'op')).rejects.toThrow(BadRequestException);
  });

  it('né subject né body → BadRequestException', async () => {
    campaignRepoMock.findOneBy.mockResolvedValue({ id: 'camp-1', status: CampaignStatus.COMPLETED, channelConfig: {} });
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    await expect(service.updateCampaignContent('camp-1', {}, 'op')).rejects.toThrow(BadRequestException);
  });

  it('storicizza la versione precedente prima di sovrascrivere, merge senza toccare altre chiavi', async () => {
    const campaign = {
      id: 'camp-1', status: CampaignStatus.COMPLETED,
      channelConfig: { subject: 'Vecchio oggetto', body: '', postalServiceType: 'RaccomandataMarket4' },
    };
    campaignRepoMock.findOneBy.mockResolvedValue(campaign);
    campaignRepoMock.save.mockImplementation(async (c: any) => c);
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const saved = await service.updateCampaignContent('camp-1', { subject: 'Nuovo oggetto', body: 'Nuovo testo' }, 'admin1');

    expect(saved.channelConfig.subject).toBe('Nuovo oggetto');
    expect(saved.channelConfig.body).toBe('Nuovo testo');
    expect(saved.channelConfig.postalServiceType).toBe('RaccomandataMarket4'); // non toccato
    expect(saved.channelConfig.contentHistory).toEqual([
      expect.objectContaining({ subject: 'Vecchio oggetto', body: '', changedBy: 'admin1' }),
    ]);
  });

  it('seconda correzione: accoda in history senza perdere la prima voce', async () => {
    const campaign = {
      id: 'camp-1', status: CampaignStatus.COMPLETED,
      channelConfig: {
        subject: 'Secondo oggetto', body: 'Secondo testo',
        contentHistory: [{ subject: 'Primo oggetto', body: 'Primo testo', changedBy: 'admin1', changedAt: '2026-07-28T10:00:00.000Z' }],
      },
    };
    campaignRepoMock.findOneBy.mockResolvedValue(campaign);
    campaignRepoMock.save.mockImplementation(async (c: any) => c);
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const saved = await service.updateCampaignContent('camp-1', { body: 'Terzo testo' }, 'admin2');
    const savedContentHistory = (saved.channelConfig as any).contentHistory;

    expect(savedContentHistory).toHaveLength(2);
    expect(savedContentHistory[0].subject).toBe('Primo oggetto');
    expect(savedContentHistory[1]).toEqual(
      expect.objectContaining({ subject: 'Secondo oggetto', body: 'Secondo testo', changedBy: 'admin2' }),
    );
  });
});

describe('CampaignsService.previewMessage', () => {
  const mockSettings = {
    get: jest.fn(async (key: string) => {
      const values: Record<string, unknown> = {
        'brand.name': 'Comune di Montesilvano',
        'brand.logo': null,
        'system.publicUrl': 'http://localhost:8080',
        'system.citizenPublicUrl': 'http://localhost:3001',
        'retention.maxDays': 30,
      };
      return values[key];
    }),
  };
  const mockConfig = {
    get: jest.fn(() => 'test-secret'),
  };
  const campaignRepoMock = { findOneBy: jest.fn() };
  const recipientRepoMock = { find: jest.fn().mockResolvedValue([]), findOne: jest.fn() };
  const attemptRepoMock = { createQueryBuilder: jest.fn() };
  const queuesMock = { addBulk: jest.fn(), removeFailedJob: jest.fn().mockResolvedValue(1) };

  const buildModule = () =>
    Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: campaignRepoMock },
        { provide: getRepositoryToken(Recipient), useValue: recipientRepoMock },
        { provide: getRepositoryToken(NotificationAttempt), useValue: attemptRepoMock },
        { provide: getRepositoryToken(DownloadEvent), useValue: {} },
        { provide: NotificationQueuesService, useValue: queuesMock },
        { provide: AppSettingsService, useValue: mockSettings },
        { provide: ConfigService, useValue: mockConfig },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();

  it('renders subject and full HTML body with brand name and no fake links', async () => {
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const result = await service.previewMessage({
      channelType: 'EMAIL',
      subject: 'Avviso per %%nominativo%%',
      body: 'Gentile %%nominativo%%, scarica %%allegato1%%',
      attachments: [{ key: 'file', label: 'Avviso TARI' }],
      recipient: { codiceFiscale: 'RSSMRA80A01H501U', fullName: 'Mario Rossi' },
    }, ADMIN_REQUESTER);

    expect(result.subject).toBe('Avviso per Mario Rossi');
    expect(result.bodyHtml).toContain('Comune di Montesilvano');
    expect(result.bodyHtml).toContain('/public/download/');
    expect(result.bodyHtml).toContain('Questa è una comunicazione ufficiale');
    expect(result.bodyMarkdown).toBeUndefined();
  });

  it('renders markdown body when format is markdown, without HTML wrapper', async () => {
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    const result = await service.previewMessage({
      channelType: 'APP_IO',
      subject: 'Avviso',
      body: 'Elenco: %%elenco_allegati%%',
      attachments: [{ key: 'file', label: 'Avviso TARI' }],
      recipient: { codiceFiscale: 'RSSMRA80A01H501U' },
      format: 'markdown',
    }, ADMIN_REQUESTER);

    expect(result.bodyMarkdown).toContain('- **Avviso TARI**');
    expect(result.bodyHtml).toBeUndefined();
  });

  it('renderMessageForRecipient tags the download link with the real campaign channel (&ch=)', async () => {
    const moduleRef = await buildModule();
    const service = moduleRef.get(CampaignsService);

    (recipientRepoMock.findOne as jest.Mock).mockResolvedValue({
      id: 'recipient-1',
      codiceFiscale: 'RSSMRA80A01H501U',
      fullName: 'Mario Rossi',
      email: 'mario@example.com',
      pec: null,
      extraData: {},
      campaign: {
        channelType: 'EMAIL',
        channelConfig: {
          subject: 'Avviso per %%nominativo%%',
          body: 'Gentile %%nominativo%%, scarica %%allegato1%%',
          attachments: [{ key: 'file', label: 'Avviso TARI' }],
        },
      },
    });

    const result = await service.renderMessageForRecipient('recipient-1');

    expect(result.bodyHtml).toContain('/public/download/');
    expect(result.bodyHtml).toContain('&ch=EMAIL');
  });

  describe('previewMessage con campaignId + CF reale (riservatezza allegati)', () => {
    const OTHER = { username: 'luigi', role: 'user' as const };
    const CREATOR = { username: 'mario', role: 'user' as const };
    const dto = {
      channelType: 'EMAIL' as const,
      subject: 'Avviso',
      body: 'Scarica %%allegato1%%',
      attachments: [{ key: 'file', label: 'Avviso TARI' }],
      campaignId: 'camp-1',
      recipient: { codiceFiscale: 'RSSMRA80A01H501U' },
    };
    const realRecipient = {
      id: 'real-recipient-1',
      codiceFiscale: 'RSSMRA80A01H501U',
      campaign: { id: 'camp-1', status: 'completed', createdBy: 'mario', signerUsername: null, isTest: false },
    };

    it('bozza non visibile al requester → come destinatario inesistente (id casuale, niente segnaposto)', async () => {
      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);
      (recipientRepoMock.findOne as jest.Mock).mockResolvedValueOnce({ ...realRecipient, campaign: { ...realRecipient.campaign, status: 'draft' } });
      const spy = jest.spyOn(service as any, 'renderMessage');

      const result = await service.previewMessage(dto, OTHER);

      expect(spy.mock.calls[0]?.at(-1)).toBe(false);
      expect(result.bodyHtml).not.toContain('#allegato-riservato');
      expect(result.bodyHtml).not.toContain('real-recipient-1');
      expect(result.bodyHtml).toContain('/public/download/');
    });

    it('requester non ammesso → renderMessage con redactDownloadLinks=true, nessun link firmato', async () => {
      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);
      (recipientRepoMock.findOne as jest.Mock).mockResolvedValueOnce(realRecipient);
      const spy = jest.spyOn(service as any, 'renderMessage');

      const result = await service.previewMessage(dto, OTHER);

      expect(spy.mock.calls[0]?.at(-1)).toBe(true);
      expect(result.bodyHtml).toContain('#allegato-riservato');
      expect(result.bodyHtml).not.toContain('public/download');
      expect(result.bodyHtml).not.toContain('sig=');
    });

    it('creatore → link reale del destinatario come oggi', async () => {
      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);
      (recipientRepoMock.findOne as jest.Mock).mockResolvedValueOnce(realRecipient);
      const spy = jest.spyOn(service as any, 'renderMessage');

      const result = await service.previewMessage(dto, CREATOR);

      expect(spy.mock.calls[0]?.at(-1)).toBe(false);
      expect(result.bodyHtml).toContain('/public/download/real-recipient-1/0?exp=');
    });

    it('senza campaignId → invariato (link su id casuale, nessuna lettura destinatario)', async () => {
      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);
      (recipientRepoMock.findOne as jest.Mock).mockClear();
      const { campaignId: _omit, ...noCampaign } = dto;

      const result = await service.previewMessage(noCampaign, OTHER);

      expect(recipientRepoMock.findOne).not.toHaveBeenCalled();
      expect(result.bodyHtml).toContain('/public/download/');
    });
  });
});

describe('CampaignsService.getSendStatusBreakdown / getSendReportRows', () => {
  const campaignRepoMock = { findOneBy: jest.fn() };
  const recipientRepoMock = { find: jest.fn() };
  const attemptRepoMock = { find: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const buildModule = () =>
    Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: campaignRepoMock },
        { provide: getRepositoryToken(Recipient), useValue: recipientRepoMock },
        { provide: getRepositoryToken(NotificationAttempt), useValue: attemptRepoMock },
        { provide: getRepositoryToken(DownloadEvent), useValue: {} },
        { provide: NotificationQueuesService, useValue: {} },
        { provide: AppSettingsService, useValue: { get: jest.fn(async () => null) } },
        { provide: ConfigService, useValue: { get: jest.fn(() => 'test-secret') } },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();

  describe('getSendStatusBreakdown', () => {
    it('conta i destinatari per ultimo sendStatus rilevato, un solo conteggio per destinatario', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND' });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1' }, { id: 'r2' }]);
      attemptRepoMock.find.mockResolvedValue([
        { recipientId: 'r1', attemptNumber: 1, sendStatus: 'ACCEPTED' },
        { recipientId: 'r1', attemptNumber: 2, sendStatus: 'DELIVERED' },
        { recipientId: 'r2', attemptNumber: 1, sendStatus: 'DELIVERED' },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getSendStatusBreakdown('c1');

      expect(result).toEqual(expect.arrayContaining([{ status: 'DELIVERED', count: 2 }]));
      expect(result).toHaveLength(1);
    });

    it('conta un attempt FAILED (mai arrivato al provider, sendStatus null) come \'FAILED\', non null', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND' });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1' }]);
      attemptRepoMock.find.mockResolvedValue([
        { recipientId: 'r1', attemptNumber: 1, sendStatus: null, status: AttemptStatus.FAILED },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getSendStatusBreakdown('c1');

      expect(result).toEqual([{ status: 'FAILED', count: 1 }]);
    });

    it('lancia NotFoundException se la campagna non esiste', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue(null);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      await expect(service.getSendStatusBreakdown('missing')).rejects.toThrow('Campaign missing not found');
    });
  });

  describe('getSendReportRows', () => {
    it('proietta IUN, domicilio digitale e storico dall\'ultimo attempt per destinatario', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND', channelConfig: {} });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', fullName: 'Mario Rossi', extraData: {} }]);
      attemptRepoMock.find.mockResolvedValue([
        {
          recipientId: 'r1', attemptNumber: 1, iun: 'IUN-1', sendStatus: 'DELIVERED',
          sendStatusHistory: [{ status: 'ACCEPTED', activeFrom: '2026-01-10T10:00:00Z' }],
          sendDigitalDomicile: { type: 'PEC', address: 'x@pec.it', source: 'PLATFORM' },
          responsePayload: {},
        },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getSendReportRows('c1');

      expect(result.hasAppIoCoDelivery).toBe(false);
      expect(result.hasExternalId).toBe(false);
      expect(result.rows).toEqual([{
        codiceFiscale: 'RSSMRA80A01H501U',
        fullName: 'Mario Rossi',
        iun: 'IUN-1',
        digitalDomicileType: 'PEC',
        digitalDomicileAddress: 'x@pec.it',
        sendStatus: 'DELIVERED',
        sendStatusHistory: [{ status: 'ACCEPTED', activeFrom: '2026-01-10T10:00:00Z' }],
        address: '', municipality: '', foreignState: '',
        appIoOutcome: null,
        externalId: null,
        sendDeliveryKind: 'PEC',
        sendRegisteredLetterCode: null,
        protocol: null,
      }]);
    });

    it('espone externalId risolto da resolveExternalId e imposta hasExternalId', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND', channelConfig: { csvMapping: { externalId: 'id_pratica' } } });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', fullName: 'Mario Rossi', extraData: { id_pratica: 'X-1' } }]);
      attemptRepoMock.find.mockResolvedValue([]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getSendReportRows('c1');

      expect(result.hasExternalId).toBe(true);
      expect(result.rows[0].externalId).toBe('X-1');
    });

    it('include appIoOutcome solo se la campagna ha co-consegna App IO configurata', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND', channelConfig: { secondaryChannels: [{ channel: 'APP_IO', mode: 'parallel' }] } });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', fullName: 'Mario Rossi' }]);
      attemptRepoMock.find.mockResolvedValue([
        {
          recipientId: 'r1', attemptNumber: 1, iun: 'IUN-1', sendStatus: 'DELIVERED',
          sendStatusHistory: [], sendDigitalDomicile: null,
          responsePayload: { appIo: { success: true } },
        },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getSendReportRows('c1');

      expect(result.hasAppIoCoDelivery).toBe(true);
      expect(result.rows[0].appIoOutcome).toEqual({ success: true, error: null });
    });

    it('riporta sendStatus \'FAILED\' per un attempt FAILED senza sendStatus mai assegnato', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'SEND', channelConfig: {} });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', fullName: 'Mario Rossi' }]);
      attemptRepoMock.find.mockResolvedValue([
        {
          recipientId: 'r1', attemptNumber: 1, iun: null, sendStatus: null, status: AttemptStatus.FAILED,
          sendStatusHistory: [], sendDigitalDomicile: null, responsePayload: {},
        },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getSendReportRows('c1');

      expect(result.rows[0].sendStatus).toBe('FAILED');
    });
  });
});

describe('CampaignsService.getPostalStatusBreakdown / getPostalReportRows', () => {
  const campaignRepoMock = { findOneBy: jest.fn() };
  const recipientRepoMock = { find: jest.fn() };
  const attemptRepoMock = { find: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const buildModule = () =>
    Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: campaignRepoMock },
        { provide: getRepositoryToken(Recipient), useValue: recipientRepoMock },
        { provide: getRepositoryToken(NotificationAttempt), useValue: attemptRepoMock },
        { provide: getRepositoryToken(DownloadEvent), useValue: {} },
        { provide: NotificationQueuesService, useValue: {} },
        { provide: AppSettingsService, useValue: { get: jest.fn(async () => null) } },
        { provide: ConfigService, useValue: { get: jest.fn(() => 'test-secret') } },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();

  describe('getPostalStatusBreakdown', () => {
    it('conta i destinatari per ultimo postalStatus rilevato, un solo conteggio per destinatario', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'POSTAL' });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1' }, { id: 'r2' }]);
      attemptRepoMock.find.mockResolvedValue([
        { recipientId: 'r1', attemptNumber: 1, postalStatus: 'Accettato' },
        { recipientId: 'r1', attemptNumber: 2, postalStatus: 'Consegnato' },
        { recipientId: 'r2', attemptNumber: 1, postalStatus: 'Consegnato' },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getPostalStatusBreakdown('c1');

      expect(result).toEqual(expect.arrayContaining([{ status: 'Consegnato', count: 2 }]));
      expect(result).toHaveLength(1);
    });

    it('conta un attempt FAILED (mai arrivato al provider, postalStatus null) come \'FAILED\', non null', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'POSTAL' });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1' }]);
      attemptRepoMock.find.mockResolvedValue([
        { recipientId: 'r1', attemptNumber: 1, postalStatus: null, status: AttemptStatus.FAILED },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getPostalStatusBreakdown('c1');

      expect(result).toEqual([{ status: 'FAILED', count: 1 }]);
    });

    it('bucket dedicato "DirottatoAPec" per i destinatari dirottati INAD, mai esclusi dal totale; stato null per i destinatari POSTAL senza attempt o con postalStatus null', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'POSTAL' });
      recipientRepoMock.find.mockResolvedValue([
        { id: 'r-postal-1' },
        { id: 'r-postal-2' },
        { id: 'r-inad-diverted', inadCheck: { diverted: true } },
      ]);
      attemptRepoMock.find.mockResolvedValue([
        { recipientId: 'r-postal-1', attemptNumber: 1, postalStatus: 'Consegnato', status: AttemptStatus.SUCCESS },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getPostalStatusBreakdown('c1');

      expect(result).toEqual(expect.arrayContaining([
        { status: 'Consegnato', count: 1 },
        { status: null, count: 1 },
        { status: 'DirottatoAPec', count: 1 },
      ]));
      expect(result).toHaveLength(3);
    });

    it('lancia NotFoundException se la campagna non esiste', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue(null);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      await expect(service.getPostalStatusBreakdown('missing')).rejects.toThrow('Campaign missing not found');
    });
  });

  describe('getPostalDeliveryStatusBreakdown', () => {
    it('bucket separato "AppIoSostituito" per un attempt SUCCESS con postalStatus=AppIoSostituito, mai in "In corso" (null)', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'POSTAL' });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r-sostituito' }, { id: 'r-consegnato' }]);
      attemptRepoMock.find.mockResolvedValue([
        { recipientId: 'r-sostituito', attemptNumber: 1, status: AttemptStatus.SUCCESS, postalStatus: 'AppIoSostituito', postalDeliveryStatus: null },
        { recipientId: 'r-consegnato', attemptNumber: 1, status: AttemptStatus.SUCCESS, postalStatus: 'Consegnato', postalDeliveryStatus: 'Consegnato' },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getPostalDeliveryStatusBreakdown('c1');

      expect(result).toEqual(expect.arrayContaining([
        { status: 'AppIoSostituito', count: 1 },
        { status: 'Consegnato', count: 1 },
      ]));
      expect(result).toHaveLength(2);
    });

    it('bucket "NonTracciato" per campagna Ordinaria (nessuna AR): mai "In corso" (null) per sempre', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'POSTAL', channelConfig: { postalServiceType: 'Lettera' } });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1' }]);
      attemptRepoMock.find.mockResolvedValue([
        { recipientId: 'r1', attemptNumber: 1, status: AttemptStatus.SUCCESS, postalStatus: 'Confermato', postalDeliveryStatus: null },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getPostalDeliveryStatusBreakdown('c1');

      expect(result).toEqual([{ status: 'NonTracciato', count: 1 }]);
    });

    it('AR presente (Agol): resta "In corso" (null) in attesa del tracciamento reale, mai NonTracciato', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'POSTAL', channelConfig: { postalServiceType: 'AgolMarket' } });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1' }]);
      attemptRepoMock.find.mockResolvedValue([
        { recipientId: 'r1', attemptNumber: 1, status: AttemptStatus.SUCCESS, postalStatus: 'Confermato', postalDeliveryStatus: null },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getPostalDeliveryStatusBreakdown('c1');

      expect(result).toEqual([{ status: null, count: 1 }]);
    });
  });

  describe('getPostalReportRows', () => {
    it('proietta IDPRO, storico ed errore dall\'ultimo attempt per destinatario', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'POSTAL', channelConfig: {} });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', fullName: 'Mario Rossi', extraData: {} }]);
      attemptRepoMock.find.mockResolvedValue([
        {
          recipientId: 'r1', attemptNumber: 1, postalTrackingId: 'IDPRO1', postalStatus: 'Consegnato',
          postalStatusHistory: [{ stato: 'Accettato', rilevatoIl: '2026-01-10T10:00:00.000Z' }],
          responsePayload: { codiceErrore: '', descrizione: '' },
        },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getPostalReportRows('c1');

      expect(result.hasAppIoCoDelivery).toBe(false);
      expect(result.hasExternalId).toBe(false);
      expect(result.rows).toEqual([{
        codiceFiscale: 'RSSMRA80A01H501U',
        fullName: 'Mario Rossi',
        postalTrackingId: 'IDPRO1',
        postalStatus: 'Consegnato',
        postalDeliveryStatus: null,
        postalDeliveryCode: null,
        postalDeliveryDate: null,
        postalAcceptanceId: null,
        sentAt: null,
        protocol: null,
        postalStatusHistory: [{ stato: 'Accettato', rilevatoIl: '2026-01-10T10:00:00.000Z' }],
        address: '', municipality: '', foreignState: '',
        codiceErrore: '',
        descrizioneErrore: '',
        appIoOutcome: null,
        externalId: null,
        posteVerification: null,
        posteDiscrepancy: false,
        // channelConfig senza AR: nessun esito legale di consegna possibile.
        legalOutcome: 'no_ar',
        legalOutcomeReason: null,
        legalOutcomeAt: null,
      }]);
    });

    it('espone externalId risolto da resolveExternalId e imposta hasExternalId', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'POSTAL', channelConfig: { csvMapping: { externalId: 'id_pratica' } } });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', fullName: 'Mario Rossi', extraData: { id_pratica: 'X-1' } }]);
      attemptRepoMock.find.mockResolvedValue([]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getPostalReportRows('c1');

      expect(result.hasExternalId).toBe(true);
      expect(result.rows[0].externalId).toBe('X-1');
    });

    it('include appIoOutcome solo se la campagna ha co-consegna App IO configurata', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'POSTAL', channelConfig: { secondaryChannels: [{ channel: 'APP_IO', mode: 'parallel' }] } });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', fullName: 'Mario Rossi' }]);
      attemptRepoMock.find.mockResolvedValue([
        {
          recipientId: 'r1', attemptNumber: 1, postalTrackingId: 'IDPRO1', postalStatus: 'Consegnato',
          postalStatusHistory: [], responsePayload: { appIo: { success: true } },
        },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getPostalReportRows('c1');

      expect(result.hasAppIoCoDelivery).toBe(true);
      expect(result.rows[0].appIoOutcome).toEqual({ success: true, error: null });
    });

    it('riporta postalStatus \'FAILED\' per un attempt FAILED senza postalStatus mai assegnato', async () => {
      campaignRepoMock.findOneBy.mockResolvedValue({ id: 'c1', channelType: 'POSTAL', channelConfig: {} });
      recipientRepoMock.find.mockResolvedValue([{ id: 'r1', codiceFiscale: 'RSSMRA80A01H501U', fullName: 'Mario Rossi' }]);
      attemptRepoMock.find.mockResolvedValue([
        {
          recipientId: 'r1', attemptNumber: 1, postalTrackingId: null, postalStatus: null, status: AttemptStatus.FAILED,
          postalStatusHistory: [], responsePayload: {},
        },
      ]);

      const moduleRef = await buildModule();
      const service = moduleRef.get(CampaignsService);

      const result = await service.getPostalReportRows('c1');

      expect(result.rows[0].postalStatus).toBe('FAILED');
    });
  });
});

describe('isSingleRecipientFlow', () => {
  it('vero per wizard singolo e per campagne API esterna, falso per massive', () => {
    expect(isSingleRecipientFlow({ channelConfig: { wizSingleMode: true } })).toBe(true);
    expect(isSingleRecipientFlow({ channelConfig: { source: 'external' } })).toBe(true);
    expect(isSingleRecipientFlow({ channelConfig: {} })).toBe(false);
  });
});

describe('CampaignsService.addSingleRecipient', () => {
  const recipientRepoMock = { create: jest.fn((x: unknown) => x), save: jest.fn(async (x: unknown) => x) };

  it('salva fullName esplicito, senza leggerlo da extraData', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: SignatureVerificationBulkService, useValue: mockSignatureVerificationBulkService },
        { provide: SignatureVerificationService, useValue: mockSignatureVerificationService },
        { provide: PostalAuthorizedUsersService, useValue: mockPostalAuthorizedUsersService },
        { provide: getRepositoryToken(Campaign), useValue: {} },
        { provide: getRepositoryToken(Recipient), useValue: recipientRepoMock },
        { provide: getRepositoryToken(NotificationAttempt), useValue: {} },
        { provide: getRepositoryToken(DownloadEvent), useValue: {} },
        { provide: NotificationQueuesService, useValue: {} },
        { provide: AppSettingsService, useValue: { get: jest.fn(async () => null) } },
        { provide: ConfigService, useValue: { get: jest.fn(() => 'test-secret') } },
        { provide: InadService, useValue: { extractDigitalAddress: jest.fn(), startBulkExtraction: jest.fn() } },
        { provide: PostalStatusSyncService, useValue: { refreshOne: jest.fn() } },
        { provide: RegistroImpreseService, useValue: { dettaglioImpresa: jest.fn() } },
        { provide: RegistroImpreseVerifyQueueService, useValue: { enqueueCampaignVerify: jest.fn(), isCampaignJobDone: jest.fn() } },
      ],
    }).compile();
    const service = moduleRef.get(CampaignsService);

    await service.addSingleRecipient('c1', {
      codiceFiscale: 'RSSMRA80A01H501U',
      fullName: 'ROSSI MARIO',
      extraData: { _extStreet: 'Via Roma 1', full_name: 'ALTRO NOME' },
    });

    expect(recipientRepoMock.create).toHaveBeenCalledWith(
      expect.objectContaining({ fullName: 'ROSSI MARIO', extraData: { _extStreet: 'Via Roma 1', full_name: 'ALTRO NOME' } }),
    );
  });
});
