import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CampaignCompletionService } from './campaign-completion.service.js';
import { Campaign, CampaignStatus } from '../entities/campaign.entity.js';
import { Recipient, RecipientStatus } from '../entities/recipient.entity.js';
import { NotificationAttempt } from '../entities/notification-attempt.entity.js';

describe('CampaignCompletionService', () => {
  let service: CampaignCompletionService;
  const mockQb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const mockCampaignRepo = {
    createQueryBuilder: jest.fn(() => mockQb),
    findOneBy: jest.fn(),
    delete: jest.fn(),
  };
  const mockRecipientRepo = { count: jest.fn(), find: jest.fn(), delete: jest.fn() };
  const mockAttemptRepo = { delete: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockCampaignRepo.createQueryBuilder.mockReturnValue(mockQb);
    mockCampaignRepo.findOneBy.mockResolvedValue(null);
    mockRecipientRepo.find.mockResolvedValue([]);
    const module = await Test.createTestingModule({
      providers: [
        CampaignCompletionService,
        { provide: getRepositoryToken(Campaign), useValue: mockCampaignRepo },
        { provide: getRepositoryToken(Recipient), useValue: mockRecipientRepo },
        { provide: getRepositoryToken(NotificationAttempt), useValue: mockAttemptRepo },
      ],
    }).compile();
    service = module.get(CampaignCompletionService);
  });

  it('marca la campagna COMPLETED quando non restano destinatari PENDING/QUEUED e almeno un SENT', async () => {
    mockRecipientRepo.count
      .mockResolvedValueOnce(0) // PENDING/QUEUED residui
      .mockResolvedValueOnce(2) // SENT
      .mockResolvedValueOnce(0); // FAILED

    await service.checkAndComplete('camp-1');

    expect(mockRecipientRepo.count).toHaveBeenCalledWith({
      where: { campaignId: 'camp-1', status: expect.anything() },
    });
    expect(mockCampaignRepo.createQueryBuilder).toHaveBeenCalled();
    expect(mockQb.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: CampaignStatus.COMPLETED, completedAt: expect.any(Date) }),
    );
  });

  it('PENDING_REVIEW tiene aperta la campagna — bug reale: 5 PEC da verificare su campagna "Completata"', async () => {
    mockRecipientRepo.count.mockResolvedValueOnce(5); // 5 destinatari PENDING_REVIEW residui

    await service.checkAndComplete('camp-1');

    const where = mockRecipientRepo.count.mock.calls[0][0].where;
    expect(where.status.value).toEqual(
      expect.arrayContaining([RecipientStatus.PENDING, RecipientStatus.QUEUED, RecipientStatus.PENDING_REVIEW]),
    );
    expect(mockQb.set).not.toHaveBeenCalled();
  });

  it('marca la campagna FAILED quando nessun destinatario è arrivato a SENT (tutti FAILED) — bug reale: invio singolo in errore mostrato "Completata"', async () => {
    mockRecipientRepo.count
      .mockResolvedValueOnce(0) // PENDING/QUEUED residui
      .mockResolvedValueOnce(0) // SENT
      .mockResolvedValueOnce(1); // FAILED

    await service.checkAndComplete('camp-1');

    expect(mockQb.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: CampaignStatus.FAILED, completedAt: expect.any(Date) }),
    );
  });

  it('resta COMPLETED nel caso misto (alcuni SENT, alcuni FAILED)', async () => {
    mockRecipientRepo.count
      .mockResolvedValueOnce(0) // PENDING/QUEUED residui
      .mockResolvedValueOnce(1) // SENT
      .mockResolvedValueOnce(1); // FAILED

    await service.checkAndComplete('camp-1');

    expect(mockQb.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: CampaignStatus.COMPLETED, completedAt: expect.any(Date) }),
    );
  });

  it('la query di UPDATE esclude sempre le campagne test (is_test = false), anche a zero destinatari residui', async () => {
    mockRecipientRepo.count.mockResolvedValueOnce(0);

    await service.checkAndComplete('camp-test-1');

    expect(mockQb.where).toHaveBeenCalledWith(
      expect.stringContaining('is_test'),
      expect.objectContaining({ id: 'camp-test-1', queued: CampaignStatus.QUEUED, isTest: false }),
    );
  });

  it('NON marca la campagna se restano destinatari da processare', async () => {
    mockRecipientRepo.count.mockResolvedValueOnce(3);

    await service.checkAndComplete('camp-1');

    expect(mockCampaignRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('cancella a cascata la campagna test collegata quando la madre completa', async () => {
    mockRecipientRepo.count.mockResolvedValue(0); // nessun PENDING/QUEUED residuo
    const updateExec = jest.fn().mockResolvedValue({ affected: 1 });
    mockCampaignRepo.createQueryBuilder.mockReturnValue({
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: updateExec,
    });
    const testChild = { id: 'child-1', parentCampaignId: 'parent-1', isTest: true };
    mockCampaignRepo.findOneBy.mockResolvedValueOnce(testChild); // lookup child by parentCampaignId
    mockAttemptRepo.delete.mockResolvedValue(undefined);
    mockRecipientRepo.delete.mockResolvedValue(undefined);
    mockCampaignRepo.delete.mockResolvedValue(undefined);

    await service.checkAndComplete('parent-1');

    expect(mockCampaignRepo.findOneBy).toHaveBeenCalledWith({ parentCampaignId: 'parent-1', isTest: true });
    expect(mockCampaignRepo.delete).toHaveBeenCalledWith('child-1');
  });

  it('non fa nulla se non esiste campagna test collegata', async () => {
    mockRecipientRepo.count.mockResolvedValue(0);
    const updateExec = jest.fn().mockResolvedValue({ affected: 1 });
    mockCampaignRepo.createQueryBuilder.mockReturnValue({
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: updateExec,
    });
    mockCampaignRepo.findOneBy.mockResolvedValueOnce(null);

    await service.checkAndComplete('parent-1');

    expect(mockCampaignRepo.delete).not.toHaveBeenCalled();
    expect(mockAttemptRepo.delete).not.toHaveBeenCalled();
    expect(mockRecipientRepo.delete).not.toHaveBeenCalled();
  });

  it('NON cancella la cascata se lo UPDATE non ha modificato righe (campagna già COMPLETED/altro stato)', async () => {
    mockRecipientRepo.count.mockResolvedValue(0); // nessun PENDING/QUEUED residuo, si supera il primo guard
    const updateExec = jest.fn().mockResolvedValue({ affected: 0 }); // WHERE status = QUEUED non ha matchato nulla
    mockCampaignRepo.createQueryBuilder.mockReturnValue({
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: updateExec,
    });

    await service.checkAndComplete('parent-1');

    expect(mockCampaignRepo.findOneBy).not.toHaveBeenCalled();
    expect(mockAttemptRepo.delete).not.toHaveBeenCalled();
    expect(mockRecipientRepo.delete).not.toHaveBeenCalled();
    expect(mockCampaignRepo.delete).not.toHaveBeenCalled();
  });

  describe('refreshAfterLateFailure (esito negativo arrivato dopo la chiusura, es. rifiuto PN)', () => {
    beforeEach(() => {
      // I test sopra lasciano un mockResolvedValue persistente: sequenza pulita.
      mockRecipientRepo.count.mockReset();
      mockQb.execute.mockReset().mockResolvedValue({ affected: 1 });
    });

    it('porta a FAILED una campagna già COMPLETED se nessun destinatario resta SENT', async () => {
      mockRecipientRepo.count
        .mockResolvedValueOnce(0) // checkAndComplete: PENDING/QUEUED residui
        .mockResolvedValueOnce(0) // checkAndComplete: SENT
        .mockResolvedValueOnce(1) // checkAndComplete: FAILED
        .mockResolvedValueOnce(0) // refresh: PENDING/QUEUED residui
        .mockResolvedValueOnce(0) // refresh: SENT
        .mockResolvedValueOnce(1); // refresh: FAILED
      mockQb.execute.mockResolvedValueOnce({ affected: 0 }); // checkAndComplete: campagna non più QUEUED

      await service.refreshAfterLateFailure('camp-1');

      expect(mockQb.set).toHaveBeenLastCalledWith({ status: CampaignStatus.FAILED });
      expect(mockQb.where).toHaveBeenLastCalledWith(
        expect.stringContaining('is_test'),
        expect.objectContaining({ id: 'camp-1', completed: CampaignStatus.COMPLETED, isTest: false }),
      );
    });

    it('lascia COMPLETED se resta almeno un destinatario SENT', async () => {
      mockRecipientRepo.count
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(0) // refresh: PENDING/QUEUED residui
        .mockResolvedValueOnce(1) // refresh: SENT
        .mockResolvedValueOnce(1); // refresh: FAILED
      mockQb.execute.mockResolvedValueOnce({ affected: 0 });

      await service.refreshAfterLateFailure('camp-1');

      expect(mockQb.set).not.toHaveBeenCalledWith({ status: CampaignStatus.FAILED });
    });

    it('non tocca nulla se restano destinatari da processare', async () => {
      mockRecipientRepo.count.mockResolvedValue(2);

      await service.refreshAfterLateFailure('camp-1');

      expect(mockCampaignRepo.createQueryBuilder).not.toHaveBeenCalled();
    });
  });
});
