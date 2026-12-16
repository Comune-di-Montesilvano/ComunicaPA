import { Injectable } from '@nestjs/common';
import type { ResendDraftJobData } from './resend-scan-job.types.js';

/** Creazione bozza dal job di verifica reinvio (Task 7). */
@Injectable()
export class ResendDraftService {
  async processDraft(_data: ResendDraftJobData): Promise<void> {
    throw new Error('Creazione bozza non ancora disponibile');
  }
}
