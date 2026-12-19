import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from '../entities/audit-log.entity.js';
import { containsPattern, foldedLikeSql } from '../common/text-search.js';

export interface AuditLogQueryDto {
  page?: number;
  pageSize?: number;
  search?: string;
  /** Se impostato, restringe il risultato alle sole righe di questo operatore — usato per i ruoli 'user' (vedono solo la propria attività, mai il registro completo). */
  operatorFilter?: string;
}

@Injectable()
export class AuditLogsService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepo: Repository<AuditLog>,
  ) {}

  async log(data: {
    campaignId?: string | null;
    campaignName?: string | null;
    operator: string;
    action: string;
    details?: Record<string, unknown> | null;
  }): Promise<AuditLog> {
    const logEntry = this.auditLogRepo.create({
      campaignId: data.campaignId || null,
      campaignName: data.campaignName || null,
      operator: data.operator,
      action: data.action,
      details: data.details || null,
    });
    return this.auditLogRepo.save(logEntry);
  }

  async findAll(query: AuditLogQueryDto): Promise<{
    data: AuditLog[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const page = Math.max(Number(query.page || 1), 1);
    const pageSize = Math.max(Number(query.pageSize || 50), 1);
    const search = (query.search || '').trim();

    const skip = (page - 1) * pageSize;

    const qb = this.auditLogRepo
      .createQueryBuilder('log')
      .orderBy('log.createdAt', 'DESC')
      .skip(skip)
      .take(pageSize);
    if (search) {
      // Accenti e maiuscole non contano; % e _ letterali.
      qb.andWhere(
        `(${foldedLikeSql('log.operator', 'search')} OR ${foldedLikeSql('log.campaignName', 'search')} OR ${foldedLikeSql('log.action', 'search')})`,
        { search: containsPattern(search) },
      );
    }

    // Un 'user' vede solo la propria attività, mai il registro completo:
    // il filtro operatore vale in AND con la ricerca.
    if (query.operatorFilter) {
      qb.andWhere('log.operator = :operatorFilter', { operatorFilter: query.operatorFilter });
    }

    const [data, total] = await qb.getManyAndCount();

    return {
      data,
      total,
      page,
      pageSize,
    };
  }
}
