import { matchCountry } from '@comunicapa/shared-types';
import type { Recipient } from '../entities/recipient.entity.js';

export interface ResolvedPaymentData {
  noticeCode: string | null;
  amountCents: number | null;
  creditorTaxId: string | null;
  dueDateIso: string | null;
}

export interface ResolvedPhysicalAddress {
  address: string;
  municipality: string;
  zip?: string;
  province?: string;
  /** Denominazione paese estero (PN: NotificationPhysicalAddress.foreignState). Assente = indirizzo domestico. */
  foreignState?: string;
}

export function getColumnValue(recipient: Recipient, columnName?: string): string {
  if (!columnName) return '';
  const col = columnName.toLowerCase().trim();
  if (col === 'codice_fiscale' || col === 'cf') return recipient.codiceFiscale;
  if (col === 'full_name' || col === 'nome' || col === 'nominativo') return recipient.fullName || '';
  if (col === 'email') return recipient.email || '';
  if (col === 'pec') return recipient.pec || '';

  if (recipient.extraData) {
    for (const [key, val] of Object.entries(recipient.extraData)) {
      if (key.toLowerCase().trim() === col) {
        return String(val ?? '');
      }
    }
  }
  return '';
}

export function parseDateToIso(dateStr?: string): string | null {
  if (!dateStr) return null;

  let match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return `${match[1]}-${match[2]}-${match[3]}T23:59:59.000Z`;
  }

  match = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (match) {
    const day = match[1].padStart(2, '0');
    const month = match[2].padStart(2, '0');
    const year = match[3];
    return `${year}-${month}-${day}T23:59:59.000Z`;
  }

  try {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return d.toISOString();
    }
  } catch {
    // data non parsabile: fallback a null gestito sotto
  }

  return null;
}

/** `channelConfig.paymentConfig` della campagna (colonne CSV dei dati pagoPA). */
export interface PaymentConfig {
  enabled?: boolean;
  amountColumn?: string;
  amountType?: string;
  noticeNumberColumn?: string;
  dueDateColumn?: string;
  payeeFiscalCodeType?: string;
  payeeFiscalCodeStatic?: string;
  payeeFiscalCodeColumn?: string;
}

/** `channelConfig.physicalAddressConfig` (indirizzo fisico di fallback per SEND). */
export interface PhysicalAddressConfig {
  enabled?: boolean;
  addressColumn?: string;
  municipalityColumn?: string;
  zipColumn?: string;
  provinceColumn?: string;
  countryColumn?: string;
}

/** Risolve i dati di pagamento pagoPA per un destinatario, o null se non applicabile. */
export function resolvePaymentData(
  recipient: Recipient,
  paymentConfig: PaymentConfig | undefined,
): ResolvedPaymentData | null {
  if (!paymentConfig || !paymentConfig.enabled) return null;

  const rawAmount = getColumnValue(recipient, paymentConfig.amountColumn);
  const noticeCode = getColumnValue(recipient, paymentConfig.noticeNumberColumn).replace(/\s+/g, '');

  let amountCents: number;
  if (paymentConfig.amountType === 'cents') {
    amountCents = parseInt(rawAmount, 10) || 0;
  } else {
    const cleaned = (rawAmount || '').replace(',', '.');
    const parsed = parseFloat(cleaned) || 0;
    amountCents = Math.round(parsed * 100);
  }

  const hasValidPayment = !!noticeCode && amountCents > 0;

  // Il due_date è indipendente dalla validità di notice/amount: valorizzato
  // ogni volta che dueDateColumn è configurata, anche se il resto non risolve.
  let dueDateIso: string | null = null;
  if (paymentConfig.dueDateColumn) {
    dueDateIso = parseDateToIso(getColumnValue(recipient, paymentConfig.dueDateColumn));
  }

  if (!hasValidPayment && !dueDateIso) return null;

  if (!hasValidPayment) {
    return { noticeCode: null, amountCents: null, creditorTaxId: null, dueDateIso };
  }

  let creditorTaxId = '';
  if (paymentConfig.payeeFiscalCodeType === 'static') {
    creditorTaxId = paymentConfig.payeeFiscalCodeStatic || '';
  } else if (paymentConfig.payeeFiscalCodeType === 'column') {
    creditorTaxId = getColumnValue(recipient, paymentConfig.payeeFiscalCodeColumn);
  }
  creditorTaxId = creditorTaxId.toUpperCase().trim();

  return { noticeCode, amountCents, creditorTaxId, dueDateIso };
}

/**
 * Indirizzo per gli export storico SEND/POSTAL: valori grezzi delle colonne
 * mappate in physicalAddressConfig, senza le regole di invio di
 * resolvePhysicalAddress (lì un indirizzo incompleto diventa null; qui si
 * mostra comunque quel che c'è). Stato estero vuoto per l'Italia; un valore
 * non riconosciuto resta com'è nel tracciato.
 */
export function reportPhysicalAddress(
  recipient: Recipient,
  physicalAddressConfig: PhysicalAddressConfig | undefined,
): { address: string; municipality: string; foreignState: string } {
  if (!physicalAddressConfig) return { address: '', municipality: '', foreignState: '' };
  const rawCountry = getColumnValue(recipient, physicalAddressConfig.countryColumn).trim();
  const country = rawCountry ? (matchCountry(rawCountry) ?? rawCountry) : '';
  return {
    address: getColumnValue(recipient, physicalAddressConfig.addressColumn).trim(),
    municipality: getColumnValue(recipient, physicalAddressConfig.municipalityColumn).trim(),
    foreignState: country === 'Italia' ? '' : country,
  };
}

/**
 * Risolve l'indirizzo fisico di fallback per SEND (PN richiede physicalAddress
 * quando non riesce a risolvere un domicilio digitale legale per il
 * destinatario, es. via ANPR/INAD): address e municipality sono obbligatori
 * nello schema PN, ritorna null se anche solo uno dei due non risolve.
 */
export function resolvePhysicalAddress(
  recipient: Recipient,
  physicalAddressConfig: PhysicalAddressConfig | undefined,
  opts: { forSend?: boolean } = {},
): ResolvedPhysicalAddress | null {
  if (!physicalAddressConfig || !physicalAddressConfig.enabled) return null;

  const address = getColumnValue(recipient, physicalAddressConfig.addressColumn).trim();
  const municipality = getColumnValue(recipient, physicalAddressConfig.municipalityColumn).trim();
  if (!address || !municipality) return null;

  const zip = getColumnValue(recipient, physicalAddressConfig.zipColumn).trim();
  const province = getColumnValue(recipient, physicalAddressConfig.provinceColumn).trim();

  const rawCountry = getColumnValue(recipient, physicalAddressConfig.countryColumn).trim();
  const foreignState = rawCountry ? matchCountry(rawCountry) : null;
  // "Italia" è il valore domestico di default: non viene mai inviato come
  // foreignState, anche se matcha esplicitamente in COUNTRIES.
  const isForeign = !!foreignState && foreignState !== 'Italia';

  // Per gli indirizzi italiani (!isForeign), la provincia a 2 lettere è OBBLIGATORIA.
  if (!isForeign && !province) return null;

  // SEND segue la spec PN (NotificationPhysicalAddress, pn-delivery
  // schemas-pn-notification.yaml): zip (max 15, `^(\w|\ |\-)*$`, "in caso di
  // invio estero diventa facoltativo") e province (testo libero) valgono
  // anche per l'estero — scartarli lascia al normalizzatore PN solo
  // via+città e l'indirizzo viene rifiutato come "non-mailable" (caso reale
  // Venezuela). Il filtro sotto resta per GlobalCom (POSTAL) e le altre viste.
  if (opts.forSend) {
    return {
      address,
      municipality,
      ...(zip ? { zip } : {}),
      ...(province ? { province } : {}),
      ...(isForeign ? { foreignState } : {}),
    };
  }

  return {
    address,
    municipality,
    // CAP non forwardato per un indirizzo estero: GlobalCom valida
    // InfoIndirizzoExt.CAP come "se presente, numero di 5 cifre" (formato
    // italiano) — un CAP estero (es. belga "1180", 4 cifre) fa rigettare
    // l'invio con un errore reale GlobalCom ("Errore nei dati del
    // destinatario... Il CAP, se presente, deve essere un numero di cinque
    // cifre"), anche col contratto Estero abilitato. Stesso principio già
    // applicato a Provincia sotto.
    ...(zip && !isForeign ? { zip } : {}),
    // Provincia non significativa per un indirizzo estero (design doc
    // 2026-07-28-indirizzo-estero): GlobalCom si aspetta un codice
    // provincia italiano a 2 lettere, mai forwardato per righe estere anche
    // se il CSV valorizza comunque la colonna mappata (dato residuo/template).
    ...(province && !isForeign ? { province } : {}),
    ...(isForeign ? { foreignState } : {}),
  };
}
