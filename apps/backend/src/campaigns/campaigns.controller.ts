import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { basename, extname, join } from 'path';
import * as fs from 'fs';
import type { Request, Response } from 'express';
import type { JwtOperatorPayload } from '@comunicapa/shared-types';
import type { Campaign } from '../entities/campaign.entity.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CampaignsService } from './campaigns.service.js';
import { buildMaggioliMancateTxt, buildMaggioliNotificheTxt } from './maggioli-export.util.js';
import { canReadCampaignAttachments } from './campaign-access.util.js';
import { CampaignContentCorrectionService } from './campaign-content-correction.service.js';
import { CampaignBulkRetryService } from './campaign-bulk-retry.service.js';
import type { ChannelOutcome } from './channel-outcome.util.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { OperatorDirectoryService } from '../operator-directory/operator-directory.service.js';
import { CreateCampaignDto } from './dto/create-campaign.dto.js';
import { UpdateCampaignDto } from './dto/update-campaign.dto.js';
import { PreviewMessageDto } from './dto/preview-message.dto.js';
import { TestSendDto } from './dto/test-send.dto.js';
import { SetSignerDto } from './dto/set-signer.dto.js';
import { LaunchCampaignDto } from './dto/launch-campaign.dto.js';
import { UpdateRecipientAddressDto } from './dto/update-recipient-address.dto.js';
import { ImportMaggioliOcrDto } from './dto/import-maggioli-ocr.dto.js';
import { SetRecipientExternalIdDto } from './dto/set-recipient-external-id.dto.js';
import { AttachPostalTrackingIdDto } from './dto/attach-postal-tracking-id.dto.js';
import { UpdateCampaignContentDto } from './dto/update-campaign-content.dto.js';
import { getUploadsDir, safeGetUploadsDir } from '../attachments/attachment-paths.js';
import { buildNeverDownloadedCsv } from './never-downloaded-csv.util.js';
import { buildDownloadReportCsv } from './download-report-csv.util.js';
import { buildSendReportAttualeCsv, buildSendReportStoricoCsv } from './send-report-csv.util.js';
import { buildPostalReportAttualeCsv, buildPostalReportStoricoCsv } from './postal-report-csv.util.js';
import {
  assembleChunkedUpload,
  assertChunkedUploadAccess,
  cleanupChunkedUpload,
  initChunkedUpload,
  operatorChunkUploadOptions,
  operatorUploadOwner,
} from './chunked-upload.util.js';
import { errorMessage } from '../common/error-message.js';
import { parseTaxonomyFilter } from './global-stats.util.js';

type CampaignWithOwnerDisplay = Campaign & {
  createdByDisplayName?: string;
  attachmentExpiresAt?: string | null;
  canReadAttachments?: boolean;
  signerDisplayName?: string | null;
};

/** Tetto del CSV salvato con la bozza (stesso limite dell'upload multer storico). */
export const MAX_DRAFT_CSV_BYTES = 50 * 1024 * 1024;

const DRAFT_CSV_FILENAME = 'draft_recipients.csv';

function isCsvFilename(name: string): boolean {
  return name.toLowerCase().endsWith('.csv');
}

@Controller('admin/campaigns')
@Roles('user', 'admin')
export class CampaignsController {
  constructor(
    private readonly campaignsService: CampaignsService,
    private readonly auditLogsService: AuditLogsService,
    private readonly operatorDirectory: OperatorDirectoryService,
    private readonly contentCorrectionService: CampaignContentCorrectionService,
    private readonly bulkRetryService: CampaignBulkRetryService,
  ) {}

  @Get()
  async findAll(@Req() req: Request & { user: JwtOperatorPayload }): Promise<CampaignWithOwnerDisplay[]> {
    const campaigns = await this.campaignsService.findAll(req.user);
    const displayNames = await this.operatorDirectory.resolveMany(campaigns.map((c) => c.createdBy));
    return campaigns.map((c) => ({ ...c, createdByDisplayName: displayNames[c.createdBy] }));
  }

  @Get('pec-review-alerts')
  getPecReviewAlerts(@Req() req: Request & { user: JwtOperatorPayload }) {
    return this.campaignsService.getPecReviewAlerts(req.user);
  }

  @Get('recent-activity')
  getRecentActivity(@Req() req: Request & { user: JwtOperatorPayload }) {
    return this.campaignsService.getRecentActivity(req.user);
  }

  @Get(':id')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<CampaignWithOwnerDisplay> {
    const campaign = await this.campaignsService.findOne(id);
    const displayNames = await this.operatorDirectory.resolveMany(
      campaign.signerUsername ? [campaign.createdBy, campaign.signerUsername] : [campaign.createdBy],
    );
    const { earliestExpiryAt } = await this.campaignsService.getAttachmentRetentionInfo(id);
    return {
      ...campaign,
      createdByDisplayName: displayNames[campaign.createdBy],
      signerDisplayName: campaign.signerUsername ? (displayNames[campaign.signerUsername] ?? null) : null,
      canReadAttachments: canReadCampaignAttachments(campaign, { username: req.user.username, role: req.user.role }),
      attachmentExpiresAt: earliestExpiryAt,
    };
  }

  @Post()
  async create(
    @Body() dto: CreateCampaignDto,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<Campaign> {
    const campaign = await this.campaignsService.create(dto, req.user.username);
    await this.auditLogsService.log({
      campaignId: campaign.id,
      campaignName: campaign.name,
      operator: req.user.username,
      action: 'CREATE',
      details: { name: campaign.name, channelType: campaign.channelType },
    });
    return campaign;
  }
  @Patch(':id')
  async updateDraft(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCampaignDto,
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    const campaign = await this.campaignsService.updateDraft(id, dto);
    await this.auditLogsService.log({
      campaignId: campaign.id,
      campaignName: campaign.name,
      operator: req.user.username,
      action: 'UPDATE_DRAFT',
      details: { name: campaign.name, channelType: campaign.channelType },
    });
    return campaign;
  }
  @Patch(':id/content')
  @Roles('admin')
  async updateCampaignContent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCampaignContentDto,
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    const campaign = await this.campaignsService.updateCampaignContent(id, dto, req.user.username);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign.name,
      operator: req.user.username,
      action: 'CONTENT_CORRECTION',
      details: { subjectChanged: dto.subject !== undefined, bodyChanged: dto.body !== undefined },
    });
    return campaign;
  }

  @Post(':id/resend-content')
  @Roles('admin')
  resendContent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('recipientIds') recipientIds: string[],
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    if (!Array.isArray(recipientIds) || recipientIds.length === 0) {
      throw new BadRequestException('recipientIds deve essere un array non vuoto');
    }
    return this.contentCorrectionService.resendSafeBulk(id, recipientIds).then(async (results) => {
      const campaign = await this.campaignsService.findOne(id).catch(() => null);
      await this.auditLogsService.log({
        campaignId: id,
        campaignName: campaign ? campaign.name : null,
        operator: req.user.username,
        action: 'RESEND_CONTENT',
        details: { count: recipientIds.length },
      });
      return results;
    });
  }

  @Post('preview')
  previewMessage(@Body() dto: PreviewMessageDto, @Req() req: Request & { user: JwtOperatorPayload }) {
    return this.campaignsService.previewMessage(dto, req.user);
  }

  @Post(':id/recipients/upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: '/tmp/comunicapa-uploads',
        filename: (_req, file, cb) => {
          cb(null, `${Date.now()}${extname(file.originalname)}`);
        },
      }),
      fileFilter: (_req, file, cb) => {
        const ok = file.mimetype === 'text/csv' || file.originalname.endsWith('.csv');
        cb(null, ok);
      },
      limits: { fileSize: 50 * 1024 * 1024 },
    }),
  )
  async uploadCsv(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<{ imported: number; campaignId: string; blocked?: boolean; message?: string }> {
    if (!file) {
      throw new BadRequestException('File CSV richiesto (Content-Type: text/csv)');
    }
    const result = await this.campaignsService.uploadCsv(id, file.path);
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'UPLOAD_RECIPIENTS',
      details: { imported: result.imported, filename: file.originalname },
    });
    return result;
  }

  @Post(':id/recipients/draft-csv')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (req, _file, cb) => {
          // safeGetUploadsDir() mai un throw: dentro un callback diskStorage
          // sincrono un throw grezzo sfugge come uncaughtException e abbatte
          // l'intero processo Node (stesso principio già applicato a
          // safeChunkUploadDir() — vedi chunked-upload.util.ts). `req.params['id']`
          // raggiunge questo callback PRIMA di ParseUUIDPipe sull'handler.
          const dir = safeGetUploadsDir(req.params['id']);
          if (!dir) {
            cb(new BadRequestException('id campagna non valido'), '');
            return;
          }
          fs.mkdirSync(dir, { recursive: true });
          cb(null, dir);
        },
        filename: (_req, _file, cb) => {
          cb(null, DRAFT_CSV_FILENAME);
        },
      }),
      fileFilter: (_req, file, cb) => {
        const ok = file.mimetype === 'text/csv' || isCsvFilename(file.originalname);
        cb(null, ok);
      },
      limits: { fileSize: MAX_DRAFT_CSV_BYTES },
    }),
  )
  async uploadDraftCsv(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('File CSV richiesto');
    }
    await this.campaignsService.assertDraftForAttachments(id);
    return { ok: true };
  }

  @Get(':id/recipients/draft-csv')
  async getDraftCsv(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const filePath = join(getUploadsDir(id), DRAFT_CSV_FILENAME);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Nessun file CSV salvato per questa bozza' });
      return;
    }
    res.setHeader('Content-Type', 'text/csv');
    res.sendFile(filePath);
  }

  // ── CSV della bozza (passo 2 del wizard) a chunk ────────────────────────
  // Il POST singolo qui sopra porta il file intero in una richiesta: dietro il
  // reverse proxy di produzione (limite body ~1 MB) un tracciato di qualche
  // migliaio di righe veniva rifiutato con una pagina HTML. Il POST singolo
  // resta per compatibilità (API/E2E); il wizard usa questi endpoint.

  @Post(':id/recipients/draft-csv/upload/init')
  initDraftCsvChunkedUpload(
    @Body() body: { filename?: string; totalChunks?: number },
    @Req() req: Request & { user: JwtOperatorPayload },
  ): { uploadId: string } {
    const filename = body.filename?.trim();
    const totalChunks = Number(body.totalChunks);
    if (!filename || !Number.isInteger(totalChunks) || totalChunks < 1) {
      throw new BadRequestException('filename e totalChunks (intero >= 1) richiesti');
    }
    if (!isCsvFilename(filename)) {
      throw new BadRequestException('Il file deve essere un CSV (.csv)');
    }
    return { uploadId: initChunkedUpload(filename, totalChunks, operatorUploadOwner(req.user)) };
  }

  @Post(':id/recipients/draft-csv/upload/chunk/:uploadId/:index')
  @UseInterceptors(
    FileInterceptor('chunk', operatorChunkUploadOptions()),
  )
  uploadDraftCsvChunk(): { ok: true } {
    return { ok: true };
  }

  @Post(':id/recipients/draft-csv/upload/complete/:uploadId')
  async completeDraftCsvChunkedUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('uploadId') uploadId: string,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<{ ok: boolean; blocked?: boolean; message?: string }> {
    // 400/404 prima del try: una sessione altrui non va mai rimossa.
    assertChunkedUploadAccess(uploadId, operatorUploadOwner(req.user));
    try {
      // Errori previsti = 200 + blocked: il proxy sostituisce il body dei non-2xx.
      await this.campaignsService.assertDraftForAttachments(id);
      const { path, filename } = await assembleChunkedUpload(uploadId);
      if (!isCsvFilename(filename)) {
        return { ok: false, blocked: true, message: 'Il file deve essere un CSV (.csv)' };
      }
      if (fs.statSync(path).size > MAX_DRAFT_CSV_BYTES) {
        return { ok: false, blocked: true, message: 'Il file CSV supera il limite di 50 MB' };
      }
      const dir = safeGetUploadsDir(id);
      if (!dir) {
        return { ok: false, blocked: true, message: 'id campagna non valido' };
      }
      fs.mkdirSync(dir, { recursive: true });
      const target = join(dir, DRAFT_CSV_FILENAME);
      try {
        fs.renameSync(path, target);
      } catch (renameErr) {
        // Chunk (/tmp) e uploads (volume allegati) su filesystem diversi.
        if ((renameErr as NodeJS.ErrnoException).code !== 'EXDEV') throw renameErr;
        fs.copyFileSync(path, target);
        fs.unlinkSync(path);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, blocked: true, message: errorMessage(err, 'Errore durante il salvataggio del file CSV in bozza') };
    } finally {
      cleanupChunkedUpload(uploadId);
    }
  }

  // ── Upload CSV destinatari a chunk ──────────────────────────────────────
  // Un reverse proxy esterno davanti al backend in produzione ha un limite di
  // dimensione del body che spezza l'upload in un'unica richiesta per CSV di
  // migliaia di destinatari. Il browser spezza il file in chunk più piccoli,
  // caricati uno alla volta e riassemblati qui prima di riusare uploadCsv.

  @Post(':id/recipients/upload/init')
  initRecipientsChunkedUpload(
    @Body() body: { filename?: string; totalChunks?: number },
    @Req() req: Request & { user: JwtOperatorPayload },
  ): { uploadId: string } {
    const filename = body.filename?.trim();
    const totalChunks = Number(body.totalChunks);
    if (!filename || !Number.isInteger(totalChunks) || totalChunks < 1) {
      throw new BadRequestException('filename e totalChunks (intero >= 1) richiesti');
    }
    return { uploadId: initChunkedUpload(filename, totalChunks, operatorUploadOwner(req.user)) };
  }

  @Post(':id/recipients/upload/chunk/:uploadId/:index')
  @UseInterceptors(
    FileInterceptor('chunk', operatorChunkUploadOptions()),
  )
  uploadRecipientsChunk(): { ok: true } {
    return { ok: true };
  }

  @Post(':id/recipients/upload/complete/:uploadId')
  async completeRecipientsChunkedUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('uploadId') uploadId: string,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<{ imported: number; campaignId: string; blocked?: boolean; message?: string }> {
    // 400/404 prima del try: una sessione altrui non va mai rimossa.
    assertChunkedUploadAccess(uploadId, operatorUploadOwner(req.user));
    try {
      const { path } = await assembleChunkedUpload(uploadId);
      const result = await this.campaignsService.uploadCsv(id, path);
      const campaign = await this.campaignsService.findOne(id).catch(() => null);
      await this.auditLogsService.log({
        campaignId: id,
        campaignName: campaign ? campaign.name : null,
        operator: req.user.username,
        action: 'UPLOAD_RECIPIENTS',
        details: { imported: result.imported, filename: 'chunked_upload.csv' },
      });
      return result;
    } catch (err) {
      return { imported: 0, campaignId: id, blocked: true, message: errorMessage(err, 'Errore durante il riassemblaggio dei chunk') };
    } finally {
      cleanupChunkedUpload(uploadId);
    }
  }

  @Post(':id/attachments')
  @UseInterceptors(
    FilesInterceptor('files', 1000, {
      storage: diskStorage({
        destination: (req, _file, cb) => {
          // Stesso motivo di :id/recipients/draft-csv sopra — safeGetUploadsDir()
          // mai un throw dentro un callback diskStorage sincrono.
          const dir = safeGetUploadsDir(req.params['id']);
          if (!dir) {
            cb(new BadRequestException('id campagna non valido'), '');
            return;
          }
          fs.mkdirSync(dir, { recursive: true });
          cb(null, dir);
        },
        filename: (_req, file, cb) => {
          // basename() neutralizza path traversal sul nome file caricato dal
          // client (input non fidato) — stesso idioma già in uso in
          // initChunkedUpload() (chunked-upload.util.ts) e branding.controller.ts:
          // un originalname tipo "../../../../app/dist/main.js" senza
          // sanitizzazione risolverebbe fuori dalla cartella di upload.
          cb(null, basename(file.originalname));
        },
      }),
      fileFilter: (_req, file, cb) => {
        const name = file.originalname.toLowerCase();
        const ok =
          file.mimetype === 'application/pdf' || name.endsWith('.pdf') ||
          file.mimetype === 'application/zip' || file.mimetype === 'application/x-zip-compressed' || name.endsWith('.zip');
        cb(null, ok);
      },
    }),
  )
  async uploadAttachments(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: Express.Multer.File[],
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    // FilesInterceptor + diskStorage scrivono i file su disco PRIMA che questo handler venga
    // eseguito. Se la campagna non è in DRAFT il file (potenzialmente sovrascritto) è già a
    // terra: eliminiamo gli upload appena scritti prima di rilanciare, così una richiesta
    // rifiutata non lascia file orfani/mutati (garanzia di immutabilità post-launch).
    try {
      await this.campaignsService.assertDraftForAttachments(id);
    } catch (err) {
      await Promise.all(
        (files ?? []).map((file) => fs.promises.unlink(file.path).catch(() => undefined)),
      );
      throw err;
    }
    const result = await this.campaignsService.finalizeAttachments(id, files ?? []);
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'UPLOAD_ATTACHMENTS',
      details: { uploaded: result.uploaded, discarded: result.discarded, fileCount: (files ?? []).length, blocked: result.blocked ?? false },
    });
    return {
      uploaded: result.uploaded,
      discarded: result.discarded,
      attachmentsExpected: result.attachmentsExpected,
      attachmentsPresent: result.attachmentsPresent,
      filenames: result.filenames,
      blocked: result.blocked,
      message: result.message,
      campaignId: id,
    };
  }

  // ── Upload allegati (ZIP/PDF) a chunk ───────────────────────────────────
  // Stesso motivo dei chunk per il CSV destinatari: uno ZIP con migliaia di
  // PDF personalizzati supera facilmente il limite del reverse proxy esterno
  // in un'unica richiesta.

  @Post(':id/attachments/upload/init')
  initAttachmentsChunkedUpload(
    @Body() body: { filename?: string; totalChunks?: number },
    @Req() req: Request & { user: JwtOperatorPayload },
  ): { uploadId: string } {
    const filename = body.filename?.trim();
    const totalChunks = Number(body.totalChunks);
    if (!filename || !Number.isInteger(totalChunks) || totalChunks < 1) {
      throw new BadRequestException('filename e totalChunks (intero >= 1) richiesti');
    }
    return { uploadId: initChunkedUpload(filename, totalChunks, operatorUploadOwner(req.user)) };
  }

  @Post(':id/attachments/upload/chunk/:uploadId/:index')
  @UseInterceptors(
    FileInterceptor('chunk', operatorChunkUploadOptions()),
  )
  uploadAttachmentsChunk(): { ok: true } {
    return { ok: true };
  }

  @Post(':id/attachments/upload/complete/:uploadId')
  async completeAttachmentsChunkedUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('uploadId') uploadId: string,
    @Req() req: Request & { user: JwtOperatorPayload },
    @Body() body?: { final?: boolean },
  ): Promise<{ uploaded: number; discarded: number; attachmentsExpected: number; attachmentsPresent: number; filenames: string[]; campaignId: string; blocked?: boolean; message?: string }> {
    // `final: false` = file intermedio di un upload multi-file: la validazione
    // (blocco + pulizia) va fatta solo sull'ultimo, quando ci sono tutti.
    // Assente = true (client che caricano un solo file/ZIP).
    const validate = body?.final !== false;
    // 400/404 prima del try: una sessione altrui non va mai rimossa.
    assertChunkedUploadAccess(uploadId, operatorUploadOwner(req.user));
    try {
      await this.campaignsService.assertDraftForAttachments(id);
      const { path, filename } = await assembleChunkedUpload(uploadId);

      let result: { uploaded: number; discarded: number; attachmentsExpected: number; attachmentsPresent: number; filenames: string[]; blocked?: boolean; message?: string };
      if (filename.toLowerCase().endsWith('.zip')) {
        const fakeFile = { path, originalname: filename } as Express.Multer.File;
        result = await this.campaignsService.finalizeAttachments(id, [fakeFile], { validate });
      } else {
        const dir = getUploadsDir(id);
        fs.mkdirSync(dir, { recursive: true });
        try {
          fs.renameSync(path, join(dir, filename));
        } catch (renameErr) {
          if ((renameErr as NodeJS.ErrnoException).code === 'EXDEV') {
            fs.copyFileSync(path, join(dir, filename));
            fs.unlinkSync(path);
          } else {
            throw renameErr;
          }
        }
        result = await this.campaignsService.finalizeAttachments(id, [], { validate });
      }
      const campaign = await this.campaignsService.findOne(id).catch(() => null);
      await this.auditLogsService.log({
        campaignId: id,
        campaignName: campaign ? campaign.name : null,
        operator: req.user.username,
        action: 'UPLOAD_ATTACHMENTS',
        details: { uploaded: result.uploaded, discarded: result.discarded, filename, blocked: result.blocked ?? false },
      });
      return {
        uploaded: result.uploaded,
        discarded: result.discarded,
        attachmentsExpected: result.attachmentsExpected,
        attachmentsPresent: result.attachmentsPresent,
        filenames: result.filenames,
        blocked: result.blocked,
        message: result.message,
        campaignId: id,
      };
    } catch (err) {
      return {
        uploaded: 0,
        discarded: 0,
        attachmentsExpected: 0,
        attachmentsPresent: 0,
        filenames: [],
        campaignId: id,
        blocked: true,
        message: errorMessage(err, 'Errore durante la finalizzazione degli allegati'),
      };
    } finally {
      cleanupChunkedUpload(uploadId);
    }
  }

  @Post(':id/launch')
  async launch(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LaunchCampaignDto,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<{ launched: number; campaignId: string }> {
    const result = await this.campaignsService.launch(
      id,
      { username: req.user.username, role: req.user.role },
      { forceUnsignedAttachments: dto?.forceUnsignedAttachments === true },
    );
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'LAUNCH',
      details: {
        launched: result.launched,
        // Traccia chi ha lanciato SEND con allegati non firmati validamente
        // (forzatura confermata dall'operatore) e su quanti file.
        ...(result.forcedUnsignedAttachments ? { forcedUnsignedAttachments: result.forcedUnsignedAttachments } : {}),
      },
    });
    return result;
  }

  @Post(':id/test-send')
  async testSend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TestSendDto,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<{ attemptId: string; testCampaignId: string; blocked?: boolean; message?: string }> {
    const result = await this.campaignsService.launchTestSend(id, dto, { username: req.user.username, role: req.user.role });
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'TEST_SEND',
      details: { testCampaignId: result.testCampaignId, codiceFiscale: dto.codiceFiscale },
    });
    return result;
  }

  @Patch(':id/signer')
  async setSigner(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetSignerDto,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<{ previous: string | null; signerUsername: string | null }> {
    const result = await this.campaignsService.setSigner(id, dto.signerUsername ?? null, { username: req.user.username, role: req.user.role });
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'CAMPAIGN_SIGNER_SET',
      details: { previous: result.previous, signerUsername: result.signerUsername },
    });
    return result;
  }

  @Post(':id/cancel')
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<{ cancelled: number; campaignId: string }> {
    const result = await this.campaignsService.cancel(id, { username: req.user.username, role: req.user.role });
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'CANCEL',
      details: { cancelled: result.cancelled },
    });
    return result;
  }

  @Get(':id/inad-check/status')
  async getInadCheckStatus(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getInadCheckStatus(id);
  }

  @Post(':id/inad-check/retry')
  async retryInadCheck(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<{ ok: true }> {
    await this.campaignsService.finalizeInadCheck(id);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: (await this.campaignsService.findOne(id).catch(() => null))?.name ?? null,
      operator: req.user.username,
      action: 'INAD_CHECK_RETRY',
      details: {},
    });
    return { ok: true };
  }

  @Post(':id/inad-check/skip')
  async skipInadCheck(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<{ launched: number; campaignId: string }> {
    const result = await this.campaignsService.skipInadCheck(id);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: (await this.campaignsService.findOne(id).catch(() => null))?.name ?? null,
      operator: req.user.username,
      action: 'INAD_CHECK_SKIP',
      details: { launched: result.launched },
    });
    return result;
  }

  @Get(':id/duplicate-source')
  getDuplicateSource(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getDuplicateSource(id);
  }

  @Get(':id/stats')
  getStats(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getStats(id);
  }

  @Get(':id/attachments/progress')
  async getAttachmentsProgress(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getAttachmentsProgress(id);
  }

  @Get(':id/attachments/preview-file')
  async previewAttachmentFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('filename') filename: string,
    @Req() req: Request & { user: JwtOperatorPayload },
    @Res() res: Response,
  ): Promise<void> {
    const { path, contentType } = await this.campaignsService.resolveAttachmentPreviewFilePath(id, filename, {
      username: req.user.username,
      role: req.user.role,
    });
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', 'inline');
    res.sendFile(path);
  }

  @Get(':id/channel-stats')
  getChannelBreakdown(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getChannelBreakdown(id).then((breakdown) => ({ campaignId: id, breakdown }));
  }

  @Get(':id/recipients-by-channel-outcome')
  getRecipientIdsByChannelOutcome(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('outcome') outcome: string,
  ) {
    const valid: ChannelOutcome[] = ['primaryOnly', 'both', 'appIoOnly', 'appIoDespitePrimaryFail', 'neither'];
    if (!valid.includes(outcome as ChannelOutcome)) {
      throw new BadRequestException(`outcome deve essere uno tra: ${valid.join(', ')}`);
    }
    return this.campaignsService
      .getRecipientIdsByChannelOutcome(id, outcome as ChannelOutcome)
      .then((recipientIds) => ({ recipientIds }));
  }

  @Get(':id/effective-channel-stats')
  getEffectiveChannelBreakdown(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getEffectiveChannelBreakdown(id).then((breakdown) => ({ campaignId: id, breakdown }));
  }

  @Get(':id/download-combination-stats')
  async getDownloadCombinationStats(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getDownloadCombinationStats(id);
  }

  @Get(':id/send-stage-counts')
  getSendStageCounts(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getSendStageCounts(id);
  }

  @Get('stats/global')
  getGlobalStats(
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('taxonomyCode') taxonomyCode?: string,
  ) {
    return this.campaignsService.getGlobalStats(dateFrom, dateTo, requireTaxonomyFilter(taxonomyCode));
  }

  @Get('stats/costs')
  getCostAnalytics(
    @Req() req: Request & { user: JwtOperatorPayload },
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('taxonomyCode') taxonomyCode?: string,
  ) {
    return this.campaignsService.getCostAnalytics(req.user, dateFrom, dateTo, requireTaxonomyFilter(taxonomyCode));
  }

  /**
   * Stima costo prima del lancio (riepilogo wizard). Due segmenti: uno solo
   * sarebbe catturato da @Get(':id').
   */
  @Get('estimates/cost')
  getCostEstimate(
    @Req() req: Request & { user: JwtOperatorPayload },
    @Query('channel') channel?: string,
    @Query('product') product?: string,
    @Query('domestic') domestic?: string,
    @Query('foreign') foreign?: string,
    @Query('ar') ar?: string,
    @Query('color') color?: string,
    @Query('duplex') duplex?: string,
  ) {
    if (channel !== 'POSTAL' && channel !== 'SEND') throw new BadRequestException('channel deve essere POSTAL o SEND');
    if (typeof product !== 'string' || product.length === 0 || product.length > 64) {
      throw new BadRequestException('product obbligatorio (max 64 caratteri)');
    }
    const counts = {
      domestic: parseRecipientCount(domestic, 'domestic'),
      foreign: parseRecipientCount(foreign, 'foreign'),
    };
    if (channel === 'SEND') return this.campaignsService.getCostEstimate(req.user, { channel, product, ...counts });
    // Opzioni di stampa POSTAL: assenti = default di postal.strategy.ts.
    return this.campaignsService.getCostEstimate(req.user, {
      channel,
      product,
      ...counts,
      postal: {
        returnReceipt: parseFlag(ar, 'ar', false),
        color: parseFlag(color, 'color', false),
        duplex: parseFlag(duplex, 'duplex', true),
      },
    });
  }

  @Get('stats/send-taxonomy')
  getSendTaxonomyStats(
    @Req() req: Request & { user: JwtOperatorPayload },
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.campaignsService.getSendTaxonomyStats(req.user, dateFrom, dateTo);
  }

  @Get('stats/global/never-downloaded.csv')
  async exportNeverDownloadedCsv(
    @Req() req: Request & { user: JwtOperatorPayload },
    @Query('dateFrom') dateFrom: string | undefined,
    @Query('dateTo') dateTo: string | undefined,
    @Query('taxonomyCode') taxonomyCode: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const rows = await this.campaignsService.getNeverDownloadedRecipients(req.user, dateFrom, dateTo, requireTaxonomyFilter(taxonomyCode));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="mai_scaricato.csv"');
    res.send(buildNeverDownloadedCsv(rows));
  }

  @Get(':id/failures')
  getFailures(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getFailures(id);
  }

  @Get(':id/failures/by-reason')
  getFailuresByReason(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getFailuresByReason(id);
  }

  @Post(':id/recipients/:recipientId/retry')
  async retryRecipient(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('recipientId', ParseUUIDPipe) recipientId: string,
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    const result = await this.campaignsService.retryRecipient(id, recipientId);
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'RETRY',
      details: { recipientId },
    });
    return result;
  }

  @Get(':id/pending-pec-review')
  getPendingPecReview(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getPendingPecReview(id).then((recipients) => ({ recipients }));
  }

  @Post(':id/recipients/:recipientId/resolve-pec-review')
  async resolvePecReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('recipientId', ParseUUIDPipe) recipientId: string,
    @Body() body: { useFoundAddress?: boolean },
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    const result = await this.campaignsService.resolvePecReview(id, recipientId, body.useFoundAddress === true);
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'RETRY',
      details: { recipientId, pecReviewResolved: true, useFoundAddress: body.useFoundAddress === true },
    });
    return result;
  }

  @Patch(':id/recipients/:recipientId/address')
  async updateRecipientAddress(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('recipientId', ParseUUIDPipe) recipientId: string,
    @Body() dto: UpdateRecipientAddressDto,
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    const result = await this.campaignsService.updateRecipientAddressAndRetry(id, recipientId, dto);
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'RETRY',
      details: { recipientId, addressCorrected: true },
    });
    return result;
  }

  @Patch(':id/recipients/:recipientId/external-id')
  async setRecipientExternalId(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('recipientId', ParseUUIDPipe) recipientId: string,
    @Body() dto: SetRecipientExternalIdDto,
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    const result = await this.campaignsService.setRecipientExternalId(id, recipientId, dto.externalId);
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'SET_EXTERNAL_ID',
      details: { recipientId, externalId: result.externalId },
    });
    return result;
  }

  @Post(':id/recipients/:recipientId/postal/refresh-status')
  async refreshPostalStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('recipientId', ParseUUIDPipe) recipientId: string,
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    const result = await this.campaignsService.refreshPostalStatus(id, recipientId);
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'RETRY',
      details: { recipientId, postalStatusRefresh: true, newStatus: result.postalStatus },
    });
    return result;
  }

  @Patch(':id/recipients/:recipientId/postal/attempts/:attemptNumber/tracking-id')
  async attachPostalTrackingId(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('recipientId', ParseUUIDPipe) recipientId: string,
    @Param('attemptNumber') attemptNumber: string,
    @Body() dto: AttachPostalTrackingIdDto,
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    const result = await this.campaignsService.attachPostalTrackingId(id, recipientId, Number(attemptNumber), dto.idPro);
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'RETRY',
      details: { recipientId, attemptNumber: Number(attemptNumber), postalTrackingIdAttached: dto.idPro },
    });
    return result;
  }

  @Post(':id/postal/reset-errors-for-recheck')
  async resetPostalErrorsForRecheck(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    const result = await this.campaignsService.resetPostalErrorsForRecheck(id);
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'RETRY',
      details: { postalErrorsResetForRecheck: true, resetCount: result.resetCount },
    });
    return result;
  }

  // Async, e l'elenco recipientId non arriva mai dal browser: il body porta
  // solo l'errorMessage del gruppo, l'elenco è risolto server-side da
  // CampaignBulkRetryService (getFailedRecipientIdsByReason) — niente più
  // array di migliaia di UUID nella richiesta (bug reale:
  // "PayloadTooLargeError" sopra il limite 100kb del body-parser Express su
  // un batch TARI da 20100 destinatari, ben sotto il limite ~1MB del proxy
  // esterno — indipendente da quel limite, non lo si aggira alzandolo).
  @Post(':id/recipients/retry-bulk')
  async retryRecipientsBulk(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('errorMessage') errorMessage: unknown,
    @Body('all') all: unknown,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<{ jobId: string; totalCount: number }> {
    // all=true: tutti i FAILED della campagna, qualunque sia il motivo.
    const retryAll = all === true;
    if (!retryAll && (!errorMessage || typeof errorMessage !== 'string')) {
      throw new BadRequestException('errorMessage deve essere una stringa non vuota (oppure all: true)');
    }
    const reason = retryAll ? null : (errorMessage as string);
    const result = await this.bulkRetryService.createJob(id, reason, req.user.username);
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : null,
      operator: req.user.username,
      action: 'RETRY',
      details: { count: result.totalCount, errorMessage: reason ?? 'tutti i motivi', jobId: result.jobId },
    });
    return result;
  }

  @Get(':id/recipients/retry-bulk/:jobId')
  getRetryBulkStatus(@Param('jobId', ParseUUIDPipe) jobId: string) {
    return this.bulkRetryService.getStatus(jobId);
  }

  @Get(':id/stats/recipients')
  getRecipientStats(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('deliveryStatus') deliveryStatus?: string,
    @Query('tags') tags?: string,
    @Query('hasDownload') hasDownload?: string,
    @Query('postalDeliveryStatus') postalDeliveryStatus?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortDir') sortDir?: string,
    @Query('downloadChannels') downloadChannels?: string,
    @Query('resent') resent?: string,
  ) {
    const parsedPage = parseInt(page ?? '1', 10);
    const parsedPageSize = parseInt(pageSize ?? '50', 10);

    if (!Number.isInteger(parsedPage) || parsedPage < 1) {
      throw new BadRequestException('Il parametro page deve essere un numero intero maggiore o uguale a 1');
    }
    if (!Number.isInteger(parsedPageSize) || parsedPageSize < 1) {
      throw new BadRequestException('Il parametro pageSize deve essere un numero intero maggiore o uguale a 1');
    }

    const parsedTags = tags ? tags.split(',').map((t) => t.trim()).filter(Boolean) : undefined;
    return this.campaignsService.getRecipientStats(id, parsedPage, parsedPageSize, search, status, deliveryStatus, parsedTags, hasDownload, postalDeliveryStatus, sortBy, sortDir, downloadChannels, resent);
  }

  @Get(':id/stats/recipients/filter-options')
  getRecipientFilterOptions(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getRecipientFilterOptions(id);
  }

  @Get(':id/export-download-report.csv')
  async exportDownloadReportCsv(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const rows = await this.campaignsService.getDownloadReportRows(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="report_download_campagna_${id.slice(0, 8)}.csv"`);
    res.send(buildDownloadReportCsv(rows));
  }

  @Get(':id/send-status-breakdown')
  getSendStatusBreakdown(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getSendStatusBreakdown(id);
  }

  @Get(':id/export-send-report-attuale.csv')
  async exportSendReportAttuale(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const report = await this.campaignsService.getSendReportRows(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="report_send_attuale_campagna_${id.slice(0, 8)}.csv"`);
    res.send(buildSendReportAttualeCsv(report));
  }

  @Get(':id/export-send-report-storico.csv')
  async exportSendReportStorico(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const report = await this.campaignsService.getSendReportRows(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="report_send_storico_campagna_${id.slice(0, 8)}.csv"`);
    res.send(buildSendReportStoricoCsv(report));
  }

  @Get(':id/postal-status-breakdown')
  getPostalStatusBreakdown(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getPostalStatusBreakdown(id);
  }

  @Get(':id/postal-delivery-status-breakdown')
  getPostalDeliveryStatusBreakdown(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getPostalDeliveryStatusBreakdown(id);
  }

  @Get(':id/cost')
  getCampaignCost(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getCampaignCost(id);
  }

  @Get(':id/cost-savings')
  getCampaignCostSavings(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getCampaignCostSavings(id);
  }

  @Get(':id/payment-total')
  getCampaignPaymentTotal(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaignsService.getCampaignPaymentTotal(id);
  }

  @Get(':id/maggioli-export-summary')
  async getMaggioliExportSummary(@Param('id', ParseUUIDPipe) id: string) {
    const exp = await this.campaignsService.getMaggioliExport(id);
    return { notifiche: exp.notifiche.length, mancate: exp.mancate.length, senzaOcr: exp.senzaOcr, ocrMancanti: exp.ocrMancanti, nonEsportabili: exp.nonEsportabili };
  }

  @Post(':id/maggioli-ocr-import')
  @HttpCode(200)
  async importMaggioliOcr(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ImportMaggioliOcrDto,
    @Req() req: Request & { user: JwtOperatorPayload },
  ) {
    const dryRun = dto.dryRun ?? false;
    const overwrite = dto.overwrite ?? false;
    const summary = await this.campaignsService.importMaggioliOcr(id, dto.pairs, dryRun, overwrite);
    if (!dryRun && summary.daScrivere > 0) {
      const campaign = await this.campaignsService.findOne(id).catch(() => null);
      await this.auditLogsService.log({
        campaignId: id,
        campaignName: campaign ? campaign.name : null,
        operator: req.user.username,
        action: 'MAGGIOLI_OCR_IMPORT',
        details: { ...summary, overwrite },
      });
    }
    return summary;
  }

  @Get(':id/export-maggioli-notifiche.txt')
  async exportMaggioliNotifiche(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const exp = await this.campaignsService.getMaggioliExport(id);
    res.setHeader('Content-Type', 'text/plain; charset=us-ascii');
    res.setHeader('Content-Disposition', `attachment; filename="maggioli_notifiche_${id.slice(0, 8)}.txt"`);
    res.send(buildMaggioliNotificheTxt(exp.notifiche));
  }

  @Get(':id/export-maggioli-mancate.txt')
  async exportMaggioliMancate(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const exp = await this.campaignsService.getMaggioliExport(id);
    res.setHeader('Content-Type', 'text/plain; charset=us-ascii');
    res.setHeader('Content-Disposition', `attachment; filename="maggioli_mancate_notifiche_${id.slice(0, 8)}.txt"`);
    res.send(buildMaggioliMancateTxt(exp.mancate));
  }

  @Get(':id/export-postal-report-attuale.csv')
  async exportPostalReportAttuale(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const report = await this.campaignsService.getPostalReportRows(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="report_postal_attuale_campagna_${id.slice(0, 8)}.csv"`);
    res.send(buildPostalReportAttualeCsv(report));
  }

  @Get(':id/export-postal-report-storico.csv')
  async exportPostalReportStorico(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const report = await this.campaignsService.getPostalReportRows(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="report_postal_storico_campagna_${id.slice(0, 8)}.csv"`);
    res.send(buildPostalReportStoricoCsv(report));
  }

  @Delete(':id')
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request & { user: JwtOperatorPayload },
  ): Promise<{ deleted: true }> {
    const campaign = await this.campaignsService.findOne(id).catch(() => null);
    const result = await this.campaignsService.remove(id, { username: req.user.username, role: req.user.role });
    await this.auditLogsService.log({
      campaignId: id,
      campaignName: campaign ? campaign.name : 'Campagna Eliminata',
      operator: req.user.username,
      action: 'DELETE',
      details: {},
    });
    return result;
  }
}

/** Conteggio destinatari della stima: intero ≥ 0 (assente = 0). Array (?x=1&x=2) → 400. */
function parseRecipientCount(raw: string | undefined, name: string): number {
  if (raw === undefined || raw === '') return 0;
  if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw)) throw new BadRequestException(`${name} deve essere un intero ≥ 0`);
  return Number(raw);
}

/** Flag da query string: 1/true, 0/false; assente o vuoto → default; altro → 400. */
function parseFlag(raw: string | undefined, name: string, fallback: boolean): boolean {
  if (raw === undefined || raw === '') return fallback;
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  throw new BadRequestException(`${name} deve essere 1/0 o true/false`);
}

/** `taxonomyCode` da query string: assente → nessun filtro, formato errato → 400. */
function requireTaxonomyFilter(raw?: string): string | undefined {
  const code = parseTaxonomyFilter(raw);
  if (code === null) throw new BadRequestException('taxonomyCode non valido (6 cifre + P/N)');
  return code;
}
