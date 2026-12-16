import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { JwtOperatorPayload } from '@comunicapa/shared-types';
import { Roles } from '../auth/decorators/roles.decorator.js';
import type { CampaignRequester } from '../campaigns/campaigns.service.js';
import { ResendScanService } from './resend-scan.service.js';
import { StartResendScanDto } from './dto/start-resend-scan.dto.js';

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
  constructor(private readonly service: ResendScanService) {}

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
}
