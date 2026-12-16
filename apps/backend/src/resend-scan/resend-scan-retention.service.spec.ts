import { describe, expect, it, vi } from 'vitest';
import { ResendScanRetentionService } from './resend-scan-retention.service.js';

describe('ResendScanRetentionService.cleanup', () => {
  it('elimina i job oltre retention non in corso, con soglia da retentionDays', async () => {
    const qb: any = {
      delete: () => qb, from: () => qb,
      where: vi.fn(() => qb), andWhere: vi.fn(() => qb),
      execute: vi.fn(async () => ({ affected: 2 })),
    };
    const jobRepo = { createQueryBuilder: vi.fn(() => qb) };
    const settings = { get: vi.fn(async () => 30) };
    const svc = new ResendScanRetentionService(jobRepo as never, settings as never);

    const before = Date.now();
    await expect(svc.cleanup()).resolves.toBe(2);
    const after = Date.now();

    expect(settings.get).toHaveBeenCalledWith('resendScan.retentionDays');
    const [sql, params] = qb.where.mock.calls[0];
    expect(sql).toBe('created_at < :cutoff');
    const cutoff = (params.cutoff as Date).getTime();
    const thirty = 30 * 24 * 3600 * 1000;
    expect(cutoff).toBeGreaterThanOrEqual(before - thirty);
    expect(cutoff).toBeLessThanOrEqual(after - thirty);
    expect(qb.andWhere).toHaveBeenCalledWith("status != 'processing'");
    // mai a metà della creazione di una bozza
    expect(qb.andWhere).toHaveBeenCalledWith("conversion_status != 'processing'");
  });

  it('retentionDays non valido → nessuna eliminazione', async () => {
    const jobRepo = { createQueryBuilder: vi.fn() };
    const svc = new ResendScanRetentionService(jobRepo as never, { get: vi.fn(async () => 0) } as never);
    await expect(svc.cleanup()).resolves.toBe(0);
    expect(jobRepo.createQueryBuilder).not.toHaveBeenCalled();
  });
});
