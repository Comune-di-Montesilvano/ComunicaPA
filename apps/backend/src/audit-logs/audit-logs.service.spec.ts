import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuditLog } from '../entities/audit-log.entity.js';
import { AuditLogsService } from './audit-logs.service.js';

const mockAuditLogRepo = {
  create: jest.fn(),
  save: jest.fn(),
  createQueryBuilder: jest.fn(),
};

const FOLDED_SEARCH_SQL =
  '(unaccent(lower(log.operator)) LIKE unaccent(lower(:search)) OR unaccent(lower(log.campaignName)) LIKE unaccent(lower(:search)) OR unaccent(lower(log.action)) LIKE unaccent(lower(:search)))';

function mockQueryBuilder(result: [unknown[], number]) {
  const qb: any = {};
  ['orderBy', 'skip', 'take', 'andWhere'].forEach((m) => {
    qb[m] = jest.fn().mockReturnValue(qb);
  });
  qb.getManyAndCount = jest.fn().mockResolvedValue(result);
  return qb;
}

describe('AuditLogsService', () => {
  let service: AuditLogsService;
  let repo: jest.Mocked<any>;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        AuditLogsService,
        {
          provide: getRepositoryToken(AuditLog),
          useValue: mockAuditLogRepo,
        },
      ],
    }).compile();

    service = module.get<AuditLogsService>(AuditLogsService);
    repo = module.get(getRepositoryToken(AuditLog));
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('log', () => {
    it('should create and save a new audit log entry', async () => {
      const input = {
        campaignId: '9da0865f-43e6-4b0f-ae50-a665f71884bd',
        campaignName: 'Test Campaign',
        operator: 'albina.disalvo',
        action: 'LAUNCH',
        details: { launched: 5 },
      };

      const mockSaved = { id: 'some-uuid', ...input, createdAt: new Date() };
      repo.create.mockReturnValue(input);
      repo.save.mockResolvedValue(mockSaved);

      const result = await service.log(input);

      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({
        campaignId: input.campaignId,
        campaignName: input.campaignName,
        operator: input.operator,
        action: input.action,
        details: input.details,
      }));
      expect(repo.save).toHaveBeenCalledWith(input);
      expect(result).toEqual(mockSaved);
    });
  });

  describe('findAll', () => {
    it('ricerca senza accenti né maiuscole su operatore, campagna e azione, paginata', async () => {
      const mockLogs = [
        { id: '1', operator: 'operator', action: 'CREATE', campaignName: 'Camp1', createdAt: new Date() },
        { id: '2', operator: 'admin', action: 'LAUNCH', campaignName: 'Camp2', createdAt: new Date() },
      ];
      const qb = mockQueryBuilder([mockLogs, 2]);
      repo.createQueryBuilder.mockReturnValue(qb);

      const result = await service.findAll({ page: 2, pageSize: 10, search: ' Città ' });

      expect(repo.createQueryBuilder).toHaveBeenCalledWith('log');
      expect(qb.orderBy).toHaveBeenCalledWith('log.createdAt', 'DESC');
      expect(qb.skip).toHaveBeenCalledWith(10);
      expect(qb.take).toHaveBeenCalledWith(10);
      expect(qb.andWhere).toHaveBeenCalledTimes(1);
      expect(qb.andWhere).toHaveBeenCalledWith(FOLDED_SEARCH_SQL, { search: '%Città%' });
      expect(result).toEqual({ data: mockLogs, total: 2, page: 2, pageSize: 10 });
    });

    it('% e _ della ricerca restano letterali', async () => {
      const qb = mockQueryBuilder([[], 0]);
      repo.createQueryBuilder.mockReturnValue(qb);

      await service.findAll({ search: "100%_d'a" });

      expect(qb.andWhere).toHaveBeenCalledWith(FOLDED_SEARCH_SQL, { search: "%100\\%\\_d'a%" });
    });

    it('should fall back to defaults when no parameters are provided', async () => {
      const qb = mockQueryBuilder([[], 0]);
      repo.createQueryBuilder.mockReturnValue(qb);

      await service.findAll({});

      expect(qb.skip).toHaveBeenCalledWith(0);
      expect(qb.take).toHaveBeenCalledWith(50);
      expect(qb.andWhere).not.toHaveBeenCalled();
    });

    it('operatorFilter senza search: restringe a un solo operatore (registro completo NON accessibile a user)', async () => {
      const qb = mockQueryBuilder([[], 0]);
      repo.createQueryBuilder.mockReturnValue(qb);

      await service.findAll({ operatorFilter: 'mario.rossi' });

      expect(qb.andWhere).toHaveBeenCalledTimes(1);
      expect(qb.andWhere).toHaveBeenCalledWith('log.operator = :operatorFilter', { operatorFilter: 'mario.rossi' });
    });

    it('operatorFilter con search: la ricerca vale solo sulle righe di quell\'operatore', async () => {
      const qb = mockQueryBuilder([[], 0]);
      repo.createQueryBuilder.mockReturnValue(qb);

      await service.findAll({ search: 'Camp', operatorFilter: 'mario.rossi' });

      expect(qb.andWhere).toHaveBeenCalledWith(FOLDED_SEARCH_SQL, { search: '%Camp%' });
      expect(qb.andWhere).toHaveBeenCalledWith('log.operator = :operatorFilter', { operatorFilter: 'mario.rossi' });
    });
  });
});
