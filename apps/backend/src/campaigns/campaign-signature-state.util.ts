/**
 * Stato firma di una bozza SEND, mostrato in elenco campagne al posto di
 * "Bozza". Derivato (nessuna colonna, nessun valore nuovo di
 * CampaignStatus): la campagna resta DRAFT e il lancio continua a usare
 * `SignatureVerificationBulkService.getLatestStatus`.
 *
 * - `awaiting`: firma remota in corso, oppure ultima verifica conclusa con
 *   allegati non firmati validamente.
 * - `signed`: ultima verifica conclusa, tutti gli allegati firmati.
 * - `null`: verifica mai eseguita, in corso, fallita o superata da un nuovo
 *   sync del wizard (destinatari pending senza signatureCheck, stesso
 *   criterio di getLatestStatus) — resta "Bozza".
 */
export type CampaignSignatureState = 'awaiting' | 'signed';

export interface SignatureStateInput {
  remoteSignActive: boolean;
  latestJob: {
    status: string;
    totalRows: number;
    invalidCount: number;
    /** Destinatari pending con signatureCheck NULL: verifica da rifare. */
    unchecked: boolean;
  } | null;
}

export function campaignSignatureState(input: SignatureStateInput): CampaignSignatureState | null {
  if (input.remoteSignActive) return 'awaiting';
  const job = input.latestJob;
  if (!job || job.status !== 'done' || job.unchecked || job.totalRows <= 0) return null;
  return job.invalidCount > 0 ? 'awaiting' : 'signed';
}
