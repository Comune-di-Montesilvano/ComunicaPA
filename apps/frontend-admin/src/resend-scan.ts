// Reinvio destinatari filtrati: tipi e logica pura condivisi da bottone,
// avviso nel dettaglio campagna e vista "Esito verifica reinvio".
// Regole delle scelte uguali a apps/backend/src/resend-scan/resend-outcome.util.ts.

export type ResendOutcome = 'changed' | 'same' | 'not_found' | 'deceased' | 'ceased' | 'missing_document' | 'not_checked' | 'error';
export type ResendDecision = 'new' | 'old' | 'exclude';

export const RESEND_OUTCOMES: readonly ResendOutcome[] = ['changed', 'same', 'not_found', 'deceased', 'ceased', 'missing_document', 'not_checked', 'error'];

export interface ResendAddress {
  address: string;
  zip: string;
  municipality: string;
  province: string;
  country: string;
  presso?: string;
}

export interface RecipientListFilters {
  search?: string;
  status?: string;
  deliveryStatus?: string;
  tags?: string[];
  hasDownload?: string;
  postalDeliveryStatus?: string;
  downloadChannels?: string;
  /** 'yes' = solo rimandati (reinvio partito), 'no' = esclusi i rimandati. */
  resent?: string;
}

export interface ResendScanJobView {
  id: string;
  sourceCampaignId: string;
  sourceCampaignName: string;
  status: 'processing' | 'done' | 'failed' | 'cancelled';
  total: number;
  done: number;
  counts: Record<ResendOutcome, number>;
  /** Inclusi nella prossima bozza (esclusi quelli già in un altro reinvio). */
  included: number;
  /** Righe già in un'altra campagna di reinvio (bozza o partita): fuori dalla bozza. */
  inResend: number;
  newCampaignName: string;
  conversionStatus: 'idle' | 'processing' | 'done' | 'failed';
  conversionMessage: string | null;
  conversionStartedAt: string | null;
  createdCampaignIds: string[];
  errorMessage: string | null;
  createdAt: string;
}

export interface ResendScanItemView {
  id: string;
  recipientId: string;
  fullName: string | null;
  codiceFiscale: string;
  subjectKind: 'PF' | 'PG';
  oldAddress: ResendAddress | null;
  newAddress: ResendAddress | null;
  newPec: string | null;
  outcome: ResendOutcome | null;
  outcomeDetail: string | null;
  decision: ResendDecision | null;
  /** Campagna di reinvio che contiene già il destinatario (sent = partito), o null. */
  resendCampaign: { id: string; name: string; status: string; sent: boolean; failed: boolean } | null;
}

/** Etichetta, tono (classi Bootstrap) e spiegazione breve per esito. */
export const RESEND_OUTCOME_META: Record<ResendOutcome, { label: string; tone: 'success' | 'secondary' | 'warning' | 'danger' | 'dark' | 'info'; hint: string }> = {
  changed: { label: 'Indirizzo cambiato', tone: 'success', hint: 'ANPR o Registro Imprese riportano un indirizzo diverso da quello usato.' },
  same: { label: 'Stesso indirizzo', tone: 'secondary', hint: 'L\'indirizzo risulta invariato.' },
  not_found: { label: 'Non trovato', tone: 'warning', hint: 'Il soggetto non risulta in ANPR o nel Registro Imprese.' },
  deceased: { label: 'Deceduto', tone: 'dark', hint: 'ANPR segnala la persona come non più in vita.' },
  ceased: { label: 'Impresa cessata', tone: 'dark', hint: 'Il Registro Imprese segnala l\'impresa come cessata o cancellata.' },
  missing_document: { label: 'Documento mancante', tone: 'danger', hint: 'Il documento della notifica non è più disponibile: la riga non può essere reinviata.' },
  not_checked: { label: 'Non verificato', tone: 'info', hint: 'Servizio di verifica non configurato.' },
  error: { label: 'Errore verifica', tone: 'danger', hint: 'La verifica non è riuscita dopo più tentativi.' },
};

/** Classi del badge esito: su fondo scuro il testo va bianco (bg-dark non lo imposta), su giallo/azzurro scuro. */
export function resendOutcomeBadgeClass(outcome: ResendOutcome): string {
  const tone = RESEND_OUTCOME_META[outcome].tone;
  const text = tone === 'dark' ? ' text-white' : tone === 'warning' || tone === 'info' ? ' text-dark' : '';
  return `badge bg-${tone}${text}`;
}

/** Export CSV con lo stesso filtro esito della vista (tutte le pagine). */
export function resendExportCsvPath(jobId: string, outcome: ResendOutcome | '', inResend = false): string {
  const qs = new URLSearchParams();
  if (outcome) qs.set('outcome', outcome);
  if (inResend) qs.set('inResend', 'yes');
  const q = qs.toString();
  return `/resend-scan/jobs/${jobId}/items.csv${q ? `?${q}` : ''}`;
}

export const RESEND_DECISION_LABELS: Record<ResendDecision, string> = {
  new: 'Nuovo indirizzo',
  old: 'Indirizzo attuale',
  exclude: 'Escludi',
};

export function buildResendFilters(s: {
  search: string;
  status: string;
  deliveryStatus: string;
  postalDeliveryStatus: string;
  tags: string[];
  hasDownload: string;
  downloadChannels: string;
  resent: string;
}): RecipientListFilters {
  const out: RecipientListFilters = {};
  if (s.search.trim()) out.search = s.search.trim();
  if (s.status) out.status = s.status;
  if (s.deliveryStatus) out.deliveryStatus = s.deliveryStatus;
  if (s.postalDeliveryStatus) out.postalDeliveryStatus = s.postalDeliveryStatus;
  const tags = s.tags.filter(Boolean);
  if (tags.length > 0) out.tags = tags;
  if (s.hasDownload) out.hasDownload = s.hasDownload;
  if (s.downloadChannels) out.downloadChannels = s.downloadChannels;
  if (s.resent) out.resent = s.resent;
  return out;
}

const NO_NEW_ADDRESS: readonly ResendOutcome[] = ['not_found', 'error', 'not_checked', 'missing_document'];

export function isResendDecisionAllowed(o: ResendOutcome | null, d: ResendDecision): boolean {
  if (!o) return false;
  if (o === 'missing_document') return d === 'exclude';
  if (d === 'new') return !NO_NEW_ADDRESS.includes(o);
  return true;
}

export function formatResendAddress(a: ResendAddress | null): string {
  if (!a) return '';
  const place = [a.zip, a.municipality].filter(Boolean).join(' ') + (a.province ? ` (${a.province})` : '');
  return [a.presso ? `c/o ${a.presso}` : '', a.address, place.trim(), a.country].filter(Boolean).join(', ');
}

/** Righe consultabili: a verifica conclusa, e anche annullata o fallita (righe già verificate). */
export function resendItemsVisible(status: ResendScanJobView['status']): boolean {
  return status !== 'processing';
}

/** Scelte e creazione bozza solo a verifica conclusa. */
export function resendDecisionsEditable(status: ResendScanJobView['status']): boolean {
  return status === 'done';
}

/** Numera le richieste: la risposta conta solo se è dell'ultima partita (paginazione rapida). */
export function createLatestGate(): { next: () => number; isLatest: (n: number) => boolean } {
  let last = 0;
  return { next: () => ++last, isLatest: (n) => n === last };
}

/**
 * Verifiche di una campagna (più recente prima): l'avviso mostra l'ultima non
 * annullata, lo storico tutte le altre, così restano raggiungibili anche le
 * verifiche precedenti con le loro bozze.
 */
export function splitResendJobs(jobs: ResendScanJobView[]): { banner: ResendScanJobView | null; history: ResendScanJobView[] } {
  const banner = jobs.find((j) => j.status !== 'cancelled') ?? null;
  return { banner, history: jobs.filter((j) => j !== banner) };
}

export const RESEND_JOB_STATUS_LABELS: Record<ResendScanJobView['status'], string> = {
  processing: 'in corso',
  done: 'conclusa',
  failed: 'non riuscita',
  cancelled: 'annullata',
};
