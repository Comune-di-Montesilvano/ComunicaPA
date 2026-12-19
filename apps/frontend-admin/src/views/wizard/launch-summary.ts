// Logica pura del riepilogo "Cosa succede al lancio" (wizard, passo 6):
// conteggi Italia/estero dal CSV già validato e formattazione della stima.

import { matchCountry } from '@comunicapa/shared-types';

export interface RecipientSplit { total: number; domestic: number; foreign: number }

/** Risposta di GET admin/campaigns/estimates/cost (non in shared-types). */
export interface CostEstimateResponse {
  estimate: {
    minCents: number;
    /** null = solo il minimo (SEND con storico solo digitale). */
    maxCents: number | null;
    samples: number;
    /** POSTAL: opzioni di stampa con pochi invii, stima su tutto il prodotto. */
    basis?: 'product';
  } | null;
  reason?: 'few-samples';
}

/**
 * Italia/estero sulle righe GIÀ valide: un paese non riconosciuto ha già
 * escluso la riga in validazione, quindi qui non compare. Paese vuoto (o
 * nessuna colonna paese mappata) = Italia, come all'invio.
 */
export function splitRecipients(
  rows: Record<string, string>[],
  countryColumn: string | null,
  isForeign: (raw: string) => boolean,
): RecipientSplit {
  let foreign = 0;
  if (countryColumn) {
    for (const row of rows) {
      const raw = row[countryColumn]?.trim() || '';
      if (raw && isForeign(raw)) foreign++;
    }
  }
  return { total: rows.length, domestic: rows.length - foreign, foreign };
}

function formatEuro(cents: number, withDecimals: boolean): string {
  // useGrouping esplicito: vedi formatEuroCents (format.ts), senza il
  // separatore delle migliaia non compare su alcune implementazioni Intl.
  const value = withDecimals ? cents / 100 : Math.round(cents / 100);
  const digits = withDecimals ? 2 : 0;
  return `${value.toLocaleString('it-IT', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: true })} €`;
}

/**
 * "4.910 € – 5.580 €"; con 2 decimali se la fascia resta sotto i 100 €.
 * Senza massimo (storico SEND solo digitale): "da 4.910 €".
 */
export function formatEuroRange(r: { minCents: number; maxCents: number | null }): string {
  if (r.maxCents === null) return `da ${formatEuro(r.minCents, r.minCents < 10000)}`;
  const withDecimals = r.maxCents < 10000;
  return `${formatEuro(r.minCents, withDecimals)} – ${formatEuro(r.maxCents, withDecimals)}`;
}

/** Nota sotto la stima, solo se il backend ha ripiegato su tutto il prodotto. */
export function estimateBasisNote(e: { basis?: 'product' }, productLabel: string): string | null {
  return e.basis === 'product' ? `stima su tutte le spedizioni ${productLabel}, con qualunque opzione di stampa` : null;
}

/**
 * Query di GET admin/campaigns/estimates/cost: SEND conta tutti i destinatari
 * insieme; POSTAL divide Italia/estero e passa le opzioni di stampa scelte.
 * null = nessuna stima da chiedere (canale senza costo o nessun destinatario).
 */
export function estimateQuery(
  channel: string,
  product: string | null,
  split: RecipientSplit,
  postal: { returnReceipt: boolean; color: boolean; duplex: boolean },
): string | null {
  if (!product || split.total === 0) return null;
  const p = new URLSearchParams({
    channel,
    product,
    domestic: String(channel === 'SEND' ? split.total : split.domestic),
    foreign: String(channel === 'SEND' ? 0 : split.foreign),
  });
  if (channel === 'POSTAL') {
    p.set('ar', postal.returnReceipt ? '1' : '0');
    p.set('color', postal.color ? '1' : '0');
    p.set('duplex', postal.duplex ? '1' : '0');
  }
  return p.toString();
}

/**
 * Prodotto inviato alla stima: lo stesso che userà davvero l'invio.
 * POSTAL: tipo scelto, altrimenti il fallback di postal.strategy.ts
 * (primo tipo abilitato del fornitore attivo, poi 'Raccomandata').
 * SEND: tipo di invio fisico. Altri canali: nessuna stima.
 */
export function resolveEstimateProduct(
  channel: string,
  opts: {
    postalServiceType: string;
    physicalCommunicationType: string;
    postalProviders: Array<{ active: boolean; enabledServiceTypes: string[] }>;
  },
): string | null {
  if (channel === 'POSTAL') {
    return opts.postalServiceType
      || opts.postalProviders.find((p) => p.active)?.enabledServiceTypes[0]
      || 'Raccomandata';
  }
  if (channel === 'SEND') return opts.physicalCommunicationType || 'AR_REGISTERED_LETTER';
  return null;
}

/** Stessa regola della validazione CSV: estero = paese riconosciuto diverso da Italia. */
export function isForeignCountry(raw: string): boolean {
  const matched = raw.trim() ? matchCountry(raw.trim()) : null;
  return !!matched && matched !== 'Italia';
}

/** Oltre questo tempo la stima si dà per non disponibile (il lancio non aspetta mai). */
export const ESTIMATE_TIMEOUT_MS = 10_000;

/**
 * Cosa mostrare quando la richiesta di stima fallisce: annullata da
 * smontaggio o cambio parametri → niente (la card non c'è più o una
 * richiesta nuova è già partita); scaduta per lentezza
 * (ESTIMATE_TIMEOUT_MS) o qualunque altro errore → "Stima non disponibile".
 * Dal solo `signal.aborted` scadenza e smontaggio sono indistinguibili:
 * per questo l'annullamento ha un flag proprio.
 */
export function estimateFailureOutcome(f: { cancelled: boolean }): 'error' | 'silent' {
  return f.cancelled ? 'silent' : 'error';
}
