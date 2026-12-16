export const RESEND_SCAN_QUEUE = 'resend-scan';
export const RESEND_CHECK_JOB = 'check';
export const RESEND_DRAFT_JOB = 'create-draft';

export interface ResendCheckJobData {
  scanJobId: string;
  itemId: string;
}

export interface ResendDraftJobData {
  scanJobId: string;
  requestedBy: string;
}

/** Mai ":" nei jobId custom: bullmq li rifiuta (vedi RegistroImpreseVerifyQueueService). */
export const resendCheckJobId = (scanJobId: string, recipientId: string): string => `${scanJobId}__${recipientId}`;
export const resendDraftJobId = (scanJobId: string, n: number): string => `${scanJobId}__draft__${n}`;

export const RESEND_CHECK_ATTEMPTS = 3;
export const RESEND_ANPR_NOT_CONFIGURED =
  'Verifica ANPR C002 non configurata: impossibile verificare le persone fisiche (Impostazioni → ANPR).';
