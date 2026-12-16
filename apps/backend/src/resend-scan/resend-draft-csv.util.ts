import type { PhysicalAddressConfig } from '../channels/payment-config.util.js';
import { buildEnrichedCsv, type EnrichedRow } from '../enrichment/enriched-csv.util.js';
import type { ResendAddress } from './resend-address.util.js';
import { RESEND_REF_KEY } from '../campaigns/recipient-resent.util.js';

export interface ResendDraftInputRow {
  /** Destinatario originale: va nella colonna rif_reinvio (stato «Rimandato» all'invio). */
  sourceRecipientId: string;
  codiceFiscale: string;
  fullName: string | null;
  email: string | null;
  pec: string | null;
  newPec: string | null;
  /**
   * Impresa verificata sul Registro Imprese: la PEC trovata (o la sua assenza)
   * sostituisce quella d'origine, che il Registro non dà più come utilizzabile.
   */
  pecFromCheck?: boolean;
  extraData: Record<string, unknown>;
  decision: 'new' | 'old';
  newAddress: ResendAddress | null;
}

const STANDARD = ['codice_fiscale', 'full_name', 'email', 'pec'] as const;
/** Colonne indirizzo aggiunte quando la campagna d'origine non ne mappa (es. PEC). */
const STANDARD_ADDRESS: PhysicalAddressConfig = {
  enabled: true,
  addressColumn: 'indirizzo',
  zipColumn: 'cap',
  municipalityColumn: 'comune',
  provinceColumn: 'provincia',
  countryColumn: 'nazione',
};

/**
 * Mappatura indirizzo della bozza: quella d'origine (o le colonne standard se
 * non ne aveva). Se l'origine non mappa la nazione ma qualche riga passa a un
 * indirizzo estero (residenza ANPR all'estero), si aggiunge la colonna
 * `nazione`: senza, l'indirizzo verrebbe trattato come italiano.
 */
export function resendAddressConfig(sourceAddress: PhysicalAddressConfig | undefined, rows: ResendDraftInputRow[]): PhysicalAddressConfig {
  if (!sourceAddress?.addressColumn) return STANDARD_ADDRESS;
  const foreign = rows.some((r) => r.decision === 'new' && !!r.newAddress?.country?.trim());
  return foreign && !sourceAddress.countryColumn ? { ...sourceAddress, countryColumn: 'nazione' } : sourceAddress;
}

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

/**
 * CSV della bozza di reinvio (formato di buildEnrichedCsv: `;`, tutto tra
 * virgolette). Le colonne mappate dalla campagna d'origine restano con il
 * loro nome, così attachments/physicalAddressConfig/paymentConfig copiati
 * puntano ancora alle colonne giuste.
 */
export function buildResendDraftCsv(rows: ResendDraftInputRow[], addressCfg: PhysicalAddressConfig | undefined): { headers: string[]; csv: string } {
  const cfg = resendAddressConfig(addressCfg, rows);
  const reserved = new Set<string>(STANDARD);
  const headers: string[] = [...STANDARD];
  reserved.add(RESEND_REF_KEY);
  for (const r of rows) {
    for (const k of Object.keys(r.extraData ?? {})) {
      if (!reserved.has(k)) {
        reserved.add(k);
        headers.push(k);
      }
    }
  }
  const addressCols = [cfg.addressColumn, cfg.zipColumn, cfg.municipalityColumn, cfg.provinceColumn, cfg.countryColumn].filter((c): c is string => !!c);
  const withPresso = rows.some((r) => r.decision === 'new' && r.newAddress?.presso);
  for (const c of [...addressCols, ...(withPresso ? ['presso'] : [])]) {
    if (!reserved.has(c)) {
      reserved.add(c);
      headers.push(c);
    }
  }
  headers.push(RESEND_REF_KEY);

  const out: EnrichedRow[] = rows.map((r) => {
    const row: EnrichedRow = {};
    for (const [k, v] of Object.entries(r.extraData ?? {})) row[k] = str(v);
    row['codice_fiscale'] = r.codiceFiscale;
    row['full_name'] = r.fullName ?? '';
    row['email'] = r.email ?? '';
    row['pec'] = r.pecFromCheck ? (r.newPec ?? '') : (r.newPec ?? r.pec ?? '');
    // Sovrascrive un rif_reinvio ereditato: si punta sempre alla campagna da cui si reinvia.
    row[RESEND_REF_KEY] = r.sourceRecipientId;
    if (r.decision === 'new' && r.newAddress) {
      const a = r.newAddress;
      if (cfg.addressColumn) row[cfg.addressColumn] = a.address;
      if (cfg.zipColumn) row[cfg.zipColumn] = a.zip;
      if (cfg.municipalityColumn) row[cfg.municipalityColumn] = a.municipality;
      if (cfg.provinceColumn) row[cfg.provinceColumn] = a.province;
      if (cfg.countryColumn) row[cfg.countryColumn] = a.country;
      if (a.presso) row['presso'] = a.presso;
    }
    return row;
  });
  return { headers, csv: buildEnrichedCsv(headers, out) };
}

/**
 * channelConfig della bozza: solo le mappature di colonne (allegati,
 * indirizzo, pagamento) — niente template né impostazioni di canale, la
 * bozza non ha un canale fisso e l'operatore la configura nel wizard.
 */
export function buildResendDraftChannelConfig(
  sourceCfg: Record<string, unknown>,
  sourceCampaignId: string,
  rows: ResendDraftInputRow[] = [],
): Record<string, unknown> {
  const sourceAddress = sourceCfg['physicalAddressConfig'] as PhysicalAddressConfig | undefined;
  const out: Record<string, unknown> = {};
  if (sourceCfg['attachments'] !== undefined) out['attachments'] = sourceCfg['attachments'];
  // Campagne vecchie: allegato unico mappato con allegatoKey.
  if (sourceCfg['allegatoKey'] !== undefined) out['allegatoKey'] = sourceCfg['allegatoKey'];
  out['physicalAddressConfig'] = resendAddressConfig(sourceAddress, rows);
  if (sourceCfg['paymentConfig'] !== undefined) out['paymentConfig'] = sourceCfg['paymentConfig'];
  out['csvMapping'] = { codice_fiscale: 'codice_fiscale', full_name: 'full_name', email: 'email', pec: 'pec' };
  out['wizStep'] = 1;
  out['wizCsvFilename'] = 'reinvio.csv';
  out['wizCsvHasHeaders'] = true;
  out['resendOfCampaignId'] = sourceCampaignId;
  return out;
}
