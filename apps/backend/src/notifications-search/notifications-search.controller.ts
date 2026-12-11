import { BadRequestException, Controller, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { JwtOperatorPayload } from '@comunicapa/shared-types';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { NotificationsSearchService, POSTE_VERIFICATION_FILTERS, type PosteVerificationFilter, type SearchFilters } from './notifications-search.service.js';
import { parseTaxonomyFilter } from '../campaigns/global-stats.util.js';

// Solo stringhe: un parametro ripetuto (?status=a&status=b) arriva come array, scartato.
function str(v: unknown): string | undefined {
  return typeof v === 'string' && v ? v : undefined;
}

function searchFiltersOf(q: Record<string, unknown>): Omit<SearchFilters, 'page' | 'pageSize'> {
  const taxonomy = parseTaxonomyFilter(str(q['taxonomyCode']));
  if (taxonomy === null) throw new BadRequestException('taxonomyCode non valido (6 cifre + P/N)');
  const posteVerification = str(q['posteVerification']);
  return {
    query: str(q['query']),
    codiceFiscale: str(q['codiceFiscale']),
    campaignId: str(q['campaignId']),
    channelType: str(q['channelType']),
    taxonomyCode: taxonomy,
    createdBy: str(q['createdBy']),
    status: str(q['status']),
    sendStatus: str(q['sendStatus']),
    dateFrom: str(q['dateFrom']),
    dateTo: str(q['dateTo']),
    posteVerification: POSTE_VERIFICATION_FILTERS.includes(posteVerification as PosteVerificationFilter) ? (posteVerification as PosteVerificationFilter) : undefined,
  };
}

@Controller('admin/notifications-search')
@Roles('user', 'admin')
export class NotificationsSearchController {
  constructor(private readonly svc: NotificationsSearchService) {}

  @Get()
  search(
    @Req() req: Request & { user: JwtOperatorPayload },
    @Query('query') query?: string,
    @Query('codiceFiscale') codiceFiscale?: string,
    @Query('campaignId') campaignId?: string,
    @Query('channelType') channelType?: string,
    @Query('status') status?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('posteVerification') posteVerification?: string,
    @Query('createdBy') createdBy?: string,
    @Query('taxonomyCode') taxonomyCode?: string,
    @Query('sendStatus') sendStatus?: string,
  ) {
    return this.svc.search({
      ...searchFiltersOf({ query, codiceFiscale, campaignId, channelType, status, dateFrom, dateTo, posteVerification, createdBy, taxonomyCode, sendStatus }),
      page: Math.max(1, parseInt(page, 10) || 1),
      pageSize: Math.min(200, Math.max(1, parseInt(pageSize, 10) || 20)),
    }, req.user);
  }

  /** Valori presenti e conteggi per Canale/Stato/Stato SEND/Tassonomia, sugli altri filtri attivi. */
  @Get('filter-options')
  filterOptions(
    @Req() req: Request & { user: JwtOperatorPayload },
    @Query() q: Record<string, string | undefined>,
  ) {
    return this.svc.filterOptions(searchFiltersOf(q), req.user);
  }

  @Get(':recipientId')
  getDetail(@Param('recipientId', ParseUUIDPipe) recipientId: string, @Req() req: Request & { user: JwtOperatorPayload }) {
    return this.svc.getDetail(recipientId, req.user);
  }

  @Post(':recipientId/send-cancel')
  @HttpCode(200)
  cancelSendNotification(@Param('recipientId', ParseUUIDPipe) recipientId: string, @Req() req: Request & { user: JwtOperatorPayload }) {
    return this.svc.cancelSendNotification(recipientId, req.user);
  }

  @Get(':recipientId/send-legal-facts')
  getSendLegalFacts(@Param('recipientId', ParseUUIDPipe) recipientId: string, @Req() req: Request & { user: JwtOperatorPayload }) {
    return this.svc.getSendLegalFacts(recipientId, req.user);
  }

  // legalFactId in query string, mai come path param: contiene "/" (es.
  // "safestorage://PN_LEGAL_FACTS-...") — anche URL-encoded (%2F), il
  // reverse proxy esterno di produzione rigetta gli slash codificati nel
  // path con un 404 proprio, mai raggiungendo questo controller (routing
  // Express/Nest locale gestisce %2F correttamente, verificato — non è un
  // bug qui). Stesso pattern già in uso in citizen.controller.ts
  // downloadSendDocument per lo stesso identico download.
  @Get(':recipientId/send-legal-facts/download')
  async downloadSendLegalFact(
    @Param('recipientId', ParseUUIDPipe) recipientId: string,
    @Query('legalFactId') legalFactId: string,
    @Req() req: Request & { user: JwtOperatorPayload },
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.svc.downloadSendLegalFact(recipientId, legalFactId, req.user);
    if (!result.ready) {
      res.status(200).json({ ready: false, retryAfterSeconds: result.retryAfterSeconds, error: result.error });
      return;
    }
    const isPdf = result.filename.toLowerCase().endsWith('.pdf');
    const contentType = isPdf ? 'application/pdf' : 'application/octet-stream';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename.replace(/"/g, '')}"`);
    res.end(result.buffer);
  }

  @Get(':recipientId/attachment/:index')
  async downloadAttachment(
    @Param('recipientId', ParseUUIDPipe) recipientId: string,
    @Param('index', ParseIntPipe) index: number,
    @Req() req: Request & { user: JwtOperatorPayload },
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } = await this.svc.downloadAttachment(recipientId, index, req.user);
    const isPdf = filename.toLowerCase().endsWith('.pdf');
    const contentType = isPdf ? 'application/pdf' : 'application/octet-stream';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/"/g, '')}"`);
    res.end(buffer);
  }
}
