/**
 * Stima del costo di una campagna prima del lancio, dallo storico degli
 * attempt costati (riepilogo del wizard). Conteggi e percentili per gruppo li
 * calcola il DB (percentile_cont, CampaignsService.getCostEstimate); qui solo
 * la scelta del gruppo e la somma delle fasce. `percentile` resta come
 * riferimento JS (interpolazione lineare, come percentile_cont).
 *
 * Importi in centesimi, al NETTO IVA come cost-analytics.util.ts.
 * Mai una stima da meno di COST_ESTIMATE_MIN_SAMPLES campioni per gruppo:
 * meglio "Stima non disponibile" che una fascia inventata.
 */

export const COST_ESTIMATE_MIN_SAMPLES = 20;

export interface CostRange {
  minCents: number;
  /** null = solo il minimo (SEND con storico solo digitale): la UI mostra "da X €". */
  maxCents: number | null;
  /** Attempt costati su cui si basa la fascia. */
  samples: number;
  /** POSTAL: 'product' se le opzioni scelte (AR, colori, fronte/retro) avevano pochi invii e la stima usa tutto il prodotto. */
  basis?: 'product';
}

export interface CostEstimateResponse {
  estimate: CostRange | null;
  reason?: 'few-samples';
}

/** Conteggio e percentili di un gruppo di campioni. */
export interface GroupStats {
  count: number;
  p10: number;
  p50: number;
  p90: number;
}

/** Riga del DB con count/percentili (pg restituisce bigint/numeric come stringhe). */
export interface GroupStatsRow {
  count: number | string | null;
  p10: number | string | null;
  p50: number | string | null;
  p90: number | string | null;
}

export function groupStatsOf(row: GroupStatsRow | undefined): GroupStats | null {
  const count = Number(row?.count ?? 0);
  if (!row || !count) return null;
  return { count, p10: Number(row.p10), p50: Number(row.p50), p90: Number(row.p90) };
}

/** Ricevuta di ritorno effettiva, stessa regola di postal.strategy.ts. */
export function postalArOf(product: string, returnReceipt: boolean): boolean {
  return product.startsWith('Agol') || (product.startsWith('Raccomandata') && returnReceipt);
}

/** Percentile p ∈ [0,1] di un array GIÀ ordinato crescente, interpolazione lineare. */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) throw new Error('percentile di un insieme vuoto');
  const pos = (sorted.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const enough = (s: GroupStats | null): s is GroupStats => !!s && s.count >= COST_ESTIMATE_MIN_SAMPLES;

export interface ZoneStats {
  domestic: GroupStats | null;
  foreign: GroupStats | null;
}

/**
 * POSTAL: destinatari Italia × [P10, P90] Italia + destinatari estero ×
 * [P10, P90] estero. Per ogni zona il gruppo esatto (prodotto + AR, colori,
 * fronte/retro); se ha pochi campioni, il solo prodotto (basis 'product').
 * Ogni zona con destinatari deve avere abbastanza campioni, altrimenti null
 * (una stima parziale non si mostra come totale). Senza destinatari: fascia a
 * zero, ma solo se lo storico Italia basta.
 */
export function estimatePostal(
  stats: { exact: ZoneStats; product: ZoneStats },
  counts: { domestic: number; foreign: number },
): CostRange | null {
  const zones = (['domestic', 'foreign'] as const).filter((z) => counts[z] > 0);
  const used = zones.length > 0 ? zones : (['domestic'] as const);

  let min = 0;
  let max = 0;
  let samples = 0;
  let fallback = false;
  for (const z of used) {
    const exact = stats.exact[z];
    const g = enough(exact) ? exact : stats.product[z];
    if (!enough(g)) return null;
    if (g !== exact) fallback = true;
    min += counts[z] * g.p10;
    max += counts[z] * g.p90;
    samples += g.count;
  }
  const range: CostRange = { minCents: Math.round(min), maxCents: Math.round(max), samples };
  return fallback ? { ...range, basis: 'product' } : range;
}

/**
 * SEND: minimo = tutti recapitati in digitale (mediana quota PA), massimo =
 * tutti su carta (P90 del costo totale cartaceo del prodotto). Con poche
 * spedizioni cartacee del prodotto ma abbastanza quote PA: solo il minimo
 * (maxCents null). samples = il gruppo più piccolo tra quelli usati.
 */
export function estimateSend(paFee: GroupStats | null, analog: GroupStats | null, count: number): CostRange | null {
  if (!enough(paFee)) return null;
  const minCents = Math.round(count * paFee.p50);
  if (!enough(analog)) return { minCents, maxCents: null, samples: paFee.count };
  return {
    minCents,
    maxCents: Math.round(count * analog.p90),
    samples: Math.min(paFee.count, analog.count),
  };
}
