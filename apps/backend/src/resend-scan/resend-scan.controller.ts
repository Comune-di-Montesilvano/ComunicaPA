import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { JwtOperatorPayload } from '@comunicapa/shared-types';
import { Roles } from '../auth/decorators/roles.decorator.js';
import type { CampaignRequester } from '../campaigns/campaigns.service.js';
import { ResendScanService } from './resend-scan.service.js';
import { ResendDraftService } from './resend-draft.service.js';
import { StartResendScanDto } from './dto/start-resend-scan.dto.js';
import { RenameResendScanDto, SetResendDecisionDto, SetResendOutcomeDecisionDto } from './dto/resend-decision.dto.js';
import type { ResendOutcome } from './resend-outcome.util.js';

type OperatorRequest = Request & { user: JwtOperatorPayload };
const requesterOf = (req: OperatorRequest): CampaignRequester => ({ username: req.user.username, role: req.user.role });

/**
 * Verifica reinvio. L'avvio sta sotto admin/campaigns/:id/… così passa anche
 * dal CampaignAccessInterceptor globale; le route per job id caricano la
 * campagna d'origine e ricontrollano visibilità + lettura allegati.
 */
@Controller('admin')
@Roles('user', 'admin')
export class ResendScanController {
  constructor(
    private readonly service: ResendScanService,
    private readonly draft: ResendDraftService,
  ) {}

  @Post('campaigns/:id/resend-scan')
  @HttpCode(HttpStatus.CREATED)
  start(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StartResendScanDto, @Req() req: OperatorRequest) {
    const { expectedTotal, ...filters } = dto;
    return this.service.startScan(id, filters, expectedTotal, requesterOf(req));
  }

  @Get('resend-scan/campaigns/:campaignId/jobs')
  listForCampaign(@Param('campaignId', ParseUUIDPipe) campaignId: string, @Req() req: OperatorRequest) {
    return this.service.listJobsForCampaign(campaignId, requesterOf(req));
  }

  @Get('resend-scan/jobs/:jobId')
  getJob(@Param('jobId', ParseUUIDPipe) jobId: string, @Req() req: OperatorRequest) {
    return this.service.getJob(jobId, requesterOf(req));
  }

  @Post('resend-scan/jobs/:jobId/cancel')
  @HttpCode(HttpStatus.NO_CONTENT)
  async cancel(@Param('jobId', ParseUUIDPipe) jobId: string, @Req() req: OperatorRequest): Promise<void> {
    await this.service.cancel(jobId, requesterOf(req));
  }

  @Get('resend-scan/jobs/:jobId/items')
  listItems(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @Req() req: OperatorRequest,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('outcome') outcome?: string,
  ) {
    return this.service.listItems(
      jobId,
      { page: parseInt(page ?? '1', 10), pageSize: parseInt(pageSize ?? '50', 10), outcome: (outcome || undefined) as ResendOutcome | undefined },
      requesterOf(req),
    );
  }

  @Patch('resend-scan/jobs/:jobId/items/:itemId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async setDecision(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: SetResendDecisionDto,
    @Req() req: OperatorRequest,
  ): Promise<void> {
    await this.service.setDecision(jobId, itemId, dto.decision, requesterOf(req));
  }

  @Patch('resend-scan/jobs/:jobId/decisions')
  setDecisionForOutcome(@Param('jobId', ParseUUIDPipe) jobId: string, @Body() dto: SetResendOutcomeDecisionDto, @Req() req: OperatorRequest) {
    return this.service.setDecisionForOutcome(jobId, dto.outcome, dto.decision, requesterOf(req));
  }

  @Patch('resend-scan/jobs/:jobId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async rename(@Param('jobId', ParseUUIDPipe) jobId: string, @Body() dto: RenameResendScanDto, @Req() req: OperatorRequest): Promise<void> {
    await this.service.rename(jobId, dto.newCampaignName, requesterOf(req));
  }

  @Post('resend-scan/jobs/:jobId/create-draft')
  @HttpCode(HttpStatus.ACCEPTED)
  createDraft(@Param('jobId', ParseUUIDPipe) jobId: string, @Req() req: OperatorRequest) {
    return this.draft.requestDraft(jobId, requesterOf(req));
  }

  @Post('resend-scan/jobs/:jobId/conversion/reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resetConversion(@Param('jobId', ParseUUIDPipe) jobId: string, @Req() req: OperatorRequest): Promise<void> {
    await this.draft.resetStuckConversion(jobId, requesterOf(req));
  }
}
