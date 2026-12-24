// apps/backend/src/legal-attention/legal-attention.controller.spec.ts
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { Test } from '@nestjs/testing';
import { LegalAttentionController } from './legal-attention.controller.js';
import { LegalAttentionService } from './legal-attention.service.js';

describe('LegalAttentionController', () => {
  let controller: LegalAttentionController;
  const svc = { getSummary: vi.fn(), getCampaignItems: vi.fn(), applyReviews: vi.fn(), countSendReminders: vi.fn(), exportSendReminders: vi.fn() };
  const req = { user: { sub: 'x', username: 'mrossi', role: 'user', type: 'operator' } } as any;

  beforeEach(async () => {
    Object.values(svc).forEach((f) => f.mockReset());
    const module = await Test.createTestingModule({
      controllers: [LegalAttentionController],
      providers: [{ provide: LegalAttentionService, useValue: svc }],
    }).compile();
    controller = module.get(LegalAttentionController);
  });

  it('summary delega con utente; refresh=1 scavalca la cache', async () => {
    svc.getSummary.mockResolvedValue({ items: [] });
    await expect(controller.getSummary(undefined, req)).resolves.toEqual({ items: [] });
    expect(svc.getSummary).toHaveBeenCalledWith({ username: 'mrossi', role: 'user' }, { refresh: false });
    await controller.getSummary('1', req);
    expect(svc.getSummary).toHaveBeenLastCalledWith({ username: 'mrossi', role: 'user' }, { refresh: true });
  });

  it('campaign items: page/pageSize numerici con default', async () => {
    svc.getCampaignItems.mockResolvedValueOnce({ items: [], total: 0 });
    await controller.getCampaignItems('c1', undefined, undefined, req);
    expect(svc.getCampaignItems).toHaveBeenCalledWith('c1', { username: 'mrossi', role: 'user' }, 1, 50);
    await controller.getCampaignItems('c1', '3', '20', req);
    expect(svc.getCampaignItems).toHaveBeenLastCalledWith('c1', { username: 'mrossi', role: 'user' }, 3, 20);
  });

  it('solleciti SEND: giorni normalizzati, conteggio e CSV con BOM', async () => {
    svc.countSendReminders.mockResolvedValueOnce({ count: 3, days: 30 });
    await expect(controller.getSendReminders('30', req)).resolves.toEqual({ count: 3, days: 30 });
    expect(svc.countSendReminders).toHaveBeenCalledWith(30, { username: 'mrossi', role: 'user' });
    svc.exportSendReminders.mockResolvedValueOnce('"IUN"');
    const res = { setHeader: vi.fn(), send: vi.fn() } as any;
    await controller.exportSendReminders('abc', req, res);
    expect(svc.exportSendReminders).toHaveBeenCalledWith(15, { username: 'mrossi', role: 'user' });
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv; charset=utf-8');
    expect(res.send).toHaveBeenCalledWith('\uFEFF"IUN"');
  });

  it('reviews delega il body', async () => {
    svc.applyReviews.mockResolvedValueOnce({ applied: 1, skipped: [] });
    const dto = { recipientIds: ['r1'], action: 'ack' as const };
    await expect(controller.applyReviews(dto, req)).resolves.toEqual({ applied: 1, skipped: [] });
    expect(svc.applyReviews).toHaveBeenCalledWith(dto, { username: 'mrossi', role: 'user' });
  });
});
