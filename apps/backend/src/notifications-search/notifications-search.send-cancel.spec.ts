import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { NotificationsSearchService, sendCancelState } from './notifications-search.service.js';
import { Recipient } from '../entities/recipient.entity.js';
import { NotificationAttempt } from '../entities/notification-attempt.entity.js';
import { DownloadEvent } from '../entities/download-event.entity.js';
import { CampaignsService } from '../campaigns/campaigns.service.js';
import { SendLegalFactsService } from '../channels/send/send-legal-facts.service.js';
import { AttachmentService } from '../attachments/attachment.service.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { CampaignStatus } from '../entities/campaign.entity.js';

const ADMIN = { username: 'admin', role: 'admin' as const };
const OWNER = { username: 'op1', role: 'user' as const };
const OTHER = { username: 'op2', role: 'user' as const };

describe('sendCancelState', () => {
  const send = { channelType: 'SEND', createdBy: 'op1' };
  const attempt = { iun: 'ABCD-EFGH-IJKL-202612-A-1', sendStatus: 'ACCEPTED', responsePayload: null, sendTimeline: null };

  it('null fuori da SEND o senza IUN', () => {
    expect(sendCancelState({ channelType: 'PEC', createdBy: 'op1' }, attempt, ADMIN)).toBeNull();
    expect(sendCancelState(send, { ...attempt, iun: null }, ADMIN)).toBeNull();
    expect(sendCancelState(send, null, ADMIN)).toBeNull();
  });

  it('consentito ad admin e creatore, non ad altri operatori', () => {
    expect(sendCancelState(send, attempt, ADMIN)).toEqual({ allowed: true, requestedAt: null, blockedReason: null });
    expect(sendCancelState(send, attempt, OWNER)!.allowed).toBe(true);
    expect(sendCancelState(send, attempt, OTHER)!.allowed).toBe(false);
  });

  it('già annullata → non consentito; richiesta già inviata → requestedAt', () => {
    expect(sendCancelState(send, { ...attempt, sendStatus: 'CANCELLED' }, ADMIN)!.allowed).toBe(false);
    expect(sendCancelState(send, { ...attempt, responsePayload: { cancellationRequestedAt: '2026-12-01T10:00:00.000Z' } }, ADMIN))
      .toEqual({ allowed: true, requestedAt: '2026-12-01T10:00:00.000Z', blockedReason: null });
  });

  it('raccomandata partita o notifica aperta (timeline salvata) → non consentito, col motivo', () => {
    const viewed = sendCancelState(send, { ...attempt, sendTimeline: [{ category: 'NOTIFICATION_VIEWED', at: '2026-12-01T10:00:00Z' }] }, ADMIN)!;
    expect(viewed.allowed).toBe(false);
    expect(viewed.blockedReason).toContain('ha già aperto la notifica');
    const analog = sendCancelState(send, { ...attempt, sendStatus: 'DELIVERING', sendTimeline: [{ category: 'SEND_ANALOG_DOMICILE', at: '2026-12-01T10:00:00Z' }] }, OWNER)!;
    expect(analog).toMatchObject({ allowed: false, blockedReason: expect.stringContaining('raccomandata') });
  });
});

describe('NotificationsSearchService.cancelSendNotification', () => {
  const campaign = { id: 'c1', name: 'Ordinanza', channelType: 'SEND', createdBy: 'op1', status: CampaignStatus.COMPLETED, isTest: false };
  const recipientRepo = { findOne: jest.fn() };
  const attemptRepo = { findOne: jest.fn(), query: jest.fn() };
  const sendLegalFacts = { cancelNotification: jest.fn() };
  const auditLogs = { log: jest.fn() };
  let service: NotificationsSearchService;

  beforeEach(async () => {
    jest.clearAllMocks();
    recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaign });
    attemptRepo.findOne.mockResolvedValue({ id: 'a1', iun: 'ABCD-EFGH-IJKL-202612-A-1', sendStatus: 'ACCEPTED' });
    attemptRepo.query.mockResolvedValue([]);
    sendLegalFacts.cancelNotification.mockResolvedValue({ status: 'OK', details: [{ code: 'NOTIFICATION_CANCELLATION_ACCEPTED' }] });
    const moduleRef = await Test.createTestingModule({
      providers: [
        NotificationsSearchService,
        { provide: getRepositoryToken(Recipient), useValue: recipientRepo },
        { provide: getRepositoryToken(NotificationAttempt), useValue: attemptRepo },
        { provide: getRepositoryToken(DownloadEvent), useValue: { find: jest.fn() } },
        { provide: CampaignsService, useValue: {} },
        { provide: SendLegalFactsService, useValue: sendLegalFacts },
        { provide: AttachmentService, useValue: {} },
        { provide: AuditLogsService, useValue: auditLogs },
      ],
    }).compile();
    service = moduleRef.get(NotificationsSearchService);
  });

  it('creatore: chiama PN, registra la richiesta sull\'attempt e in audit', async () => {
    const result = await service.cancelSendNotification('r1', OWNER);
    expect(sendLegalFacts.cancelNotification).toHaveBeenCalledWith('ABCD-EFGH-IJKL-202612-A-1');
    expect(result).toMatchObject({ iun: 'ABCD-EFGH-IJKL-202612-A-1', status: 'OK' });
    const [sql, params] = attemptRepo.query.mock.calls[0];
    expect(sql).toContain("jsonb_build_object('cancellationRequestedAt'");
    expect(params).toEqual(['a1', result.requestedAt, 'op1']);
    expect(auditLogs.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'SEND_NOTIFICATION_CANCEL', operator: 'op1', campaignId: 'c1' }));
  });

  it('admin ammesso anche se non creatore', async () => {
    await expect(service.cancelSendNotification('r1', ADMIN)).resolves.toMatchObject({ status: 'OK' });
  });

  it('altro operatore → Forbidden, PN mai chiamato', async () => {
    await expect(service.cancelSendNotification('r1', OTHER)).rejects.toThrow(ForbiddenException);
    expect(sendLegalFacts.cancelNotification).not.toHaveBeenCalled();
  });

  it('destinatario inesistente → NotFound', async () => {
    recipientRepo.findOne.mockResolvedValue(null);
    await expect(service.cancelSendNotification('r1', ADMIN)).rejects.toThrow(NotFoundException);
  });

  it('senza IUN o già annullata → BadRequest, PN mai chiamato', async () => {
    attemptRepo.findOne.mockResolvedValueOnce({ id: 'a1', iun: null });
    await expect(service.cancelSendNotification('r1', ADMIN)).rejects.toThrow(BadRequestException);
    attemptRepo.findOne.mockResolvedValueOnce({ id: 'a1', iun: 'ABCD-EFGH-IJKL-202612-A-1', sendStatus: 'CANCELLED' });
    await expect(service.cancelSendNotification('r1', ADMIN)).rejects.toThrow('già annullata');
    expect(sendLegalFacts.cancelNotification).not.toHaveBeenCalled();
  });

  it('PN rifiuta → errore propagato, nulla registrato', async () => {
    sendLegalFacts.cancelNotification.mockRejectedValue(new BadRequestException('SEND ha rifiutato l\'annullamento (HTTP 400)'));
    await expect(service.cancelSendNotification('r1', ADMIN)).rejects.toThrow('SEND ha rifiutato');
    expect(attemptRepo.query).not.toHaveBeenCalled();
    expect(auditLogs.log).not.toHaveBeenCalled();
  });
});
