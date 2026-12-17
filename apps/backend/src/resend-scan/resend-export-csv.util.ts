import { escapeCsvField } from '../campaigns/csv.util.js';
import type { ResendAddress } from './resend-address.util.js';
import type { ResendDecision, ResendOutcome } from './resend-outcome.util.js';
import type { ResendScanItemView } from './resend-scan.service.js';

/** Stesse etichette della vista admin (`RESEND_OUTCOME_META` / `RESEND_DECISION_LABELS`). */
const OUTCOME_LABELS: Record<ResendOutcome, string> = {
  changed: 'Indirizzo cambiato',
  same: 'Stesso indirizzo',
  not_found: 'Non trovato',
  deceased: 'Deceduto',
  ceased: 'Impresa cessata',
  missing_document: 'Documento mancante',
  not_checked: 'Non verificato',
  error: 'Errore verifica',
};

const DECISION_LABELS: Record<ResendDecision, string> = {
  new: 'Nuovo indirizzo',
  old: 'Indirizzo attuale',
  exclude: 'Escludi',
};

const HEADER = [
  'Codice fiscale / P.IVA', 'Nominativo', 'Tipo', 'Indirizzo usato', 'Indirizzo verificato',
  'PEC trovata', 'Esito', 'Dettaglio', 'Nella nuova campagna',
];

/** Indirizzo su una riga: "c/o X, VIA ROMA 1, 65015 MONTESILVANO (PE)" / estero con lo stato. */
function formatAddress(a: ResendAddress | null): string {
  if (!a) return '';
  const place = [a.zip, a.municipality].map((s) => (s ?? '').trim()).filter(Boolean).join(' ');
  const province = a.province?.trim() ? ` (${a.province.trim()})` : '';
  return [a.presso?.trim() ? `c/o ${a.presso.trim()}` : '', a.address?.trim() ?? '', place + province, a.country?.trim() ?? '']
    .filter(Boolean)
    .join(', ');
}

export function buildResendExportCsv(items: ResendScanItemView[]): string {
  const lines = items.map((it) =>
    [
      it.codiceFiscale,
      it.fullName ?? '',
      it.subjectKind === 'PG' ? 'Impresa' : 'Persona',
      formatAddress(it.oldAddress),
      formatAddress(it.newAddress),
      it.newPec ?? '',
      it.outcome ? OUTCOME_LABELS[it.outcome] : 'Da verificare',
      it.outcomeDetail ?? '',
      // Già in un altro reinvio: fuori dalla bozza qualunque sia la scelta (vista admin uguale).
      it.resendCampaign
        ? `${it.resendCampaign.sent ? 'Già rimandato' : it.resendCampaign.failed ? 'Reinvio fallito' : 'Già in reinvio'}: ${it.resendCampaign.name}`
        : it.decision ? DECISION_LABELS[it.decision] : '',
    ]
      .map(escapeCsvField)
      .join(';'),
  );
  return [HEADER.map(escapeCsvField).join(';'), ...lines].join('\n');
}
