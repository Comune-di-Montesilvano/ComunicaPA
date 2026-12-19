/**
 * Stima del costo di una campagna prima del lancio, dallo storico degli
 * attempt costati (riepilogo del wizard). Funzioni pure: la query vive in
 * CampaignsService.getCostEstimate, qui solo campioni e percentili.
 *
 * Importi in centesimi, al NETTO IVA come cost-analytics.util.ts.
 * Mai una stima da meno di COST_ESTIMATE_MIN_SAMPLES campioni per gruppo:
 * meglio "Stima non disponibile" che una fascia inventata.
 */
import { sendShipCentsOf } from './cost-analytics.util.js';

export const COST_ESTIMATE_MIN_SAMPLES = 20;

export interface CostRange {
  minCents: number;
  maxCents: number;
  /** Attempt costati su cui si basa la fascia. */
  samples: number;
}

export interface CostEstimateResponse {
  estimate: CostRange | null;
  reason?: 'few-samples';
}

/** Riga caricata dal DB per la stima: costo dell'attempt + prodotto della campagna. */
export interface CostEstimateRow {
  costCents: number | null;
  costBreakdown: Record<string, unknown> | null;
  postalStatus: string | null;
  /** POSTAL: postalServiceType; SEND: physicalCommunicationType (default già applicati in SQL). */
  product: string;
}

/** Percentile p ∈ [0,1] di un array GIÀ ordinato crescente, interpolazione lineare. */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) throw new Error('percentile di un insieme vuoto');
  const pos = (sorted.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const ascending = (xs: number[]): number[] => [...xs].sort((a, b) => a - b);

/** Costo reale: null e 0 (placeholder GlobalCom "in lavorazione") = non ancora costato. */
function costedCents(row: CostEstimateRow): number | null {
  return row.costCents !== null && row.costCents > 0 ? row.costCents : null;
}

/**
 * Costi unitari POSTAL divisi Italia/estero (cost_breakdown.nazionale; null =
 * Italia, stessa regola di buildCostAnalytics). Esclusi i non costati e i
 * sostituiti da App IO esclusiva (mai spediti).
 */
export function postalSamplesOf(rows: CostEstimateRow[]): { domestic: number[]; foreign: number[] } {
  const domestic: number[] = [];
  const foreign: number[] = [];
  for (const row of rows) {
    if (row.postalStatus === 'AppIoSostituito') continue;
    const cost = costedCents(row);
    if (cost === null) continue;
    (row.costBreakdown?.['nazionale'] === false ? foreign : domestic).push(cost);
  }
  return { domestic, foreign };
}

/**
 * Campioni SEND: quota PA di ogni attempt costato (baseFeeCents, altrimenti
 * costo meno la parte cartacea), qualunque prodotto — la quota non dipende
 * dalla carta; costo totale degli attempt andati su carta SOLO del prodotto
 * richiesto (AR / 890).
 */
export function sendSamplesOf(rows: CostEstimateRow[], product: string): { paFees: number[]; analogTotals: number[] } {
  const paFees: number[] = [];
  const analogTotals: number[] = [];
  for (const row of rows) {
    const cost = costedCents(row);
    if (cost === null) continue;
    const ship = sendShipCentsOf(row);
    const baseFee = row.costBreakdown?.['baseFeeCents'];
    paFees.push(typeof baseFee === 'number' && Number.isFinite(baseFee) ? baseFee : cost - ship);
    if (ship > 0 && row.product === product) analogTotals.push(cost);
  }
  return { paFees, analogTotals };
}

/**
 * POSTAL: destinatari Italia × [P10, P90] Italia + destinatari estero ×
 * [P10, P90] estero. Ogni gruppo con destinatari deve avere abbastanza
 * campioni, altrimenti null (una stima parziale non si mostra come totale).
 * Senza destinatari: fascia a zero, ma solo se lo storico Italia basta.
 */
export function estimatePostal(
  unitCosts: { domestic: number[]; foreign: number[] },
  counts: { domestic: number; foreign: number },
): CostRange | null {
  const groups = [
    { costs: unitCosts.domestic, count: counts.domestic },
    { costs: unitCosts.foreign, count: counts.foreign },
  ].filter((g) => g.count > 0);
  const used = groups.length > 0 ? groups : [{ costs: unitCosts.domestic, count: 0 }];
  if (used.some((g) => g.costs.length < COST_ESTIMATE_MIN_SAMPLES)) return null;

  let min = 0;
  let max = 0;
  let samples = 0;
  for (const g of used) {
    const s = ascending(g.costs);
    min += g.count * percentile(s, 0.1);
    max += g.count * percentile(s, 0.9);
    samples += s.length;
  }
  return { minCents: Math.round(min), maxCents: Math.round(max), samples };
}

/**
 * SEND: minimo = tutti recapitati in digitale (mediana quota PA), massimo =
 * tutti su carta (P90 del costo totale cartaceo del prodotto). Servono
 * abbastanza campioni per entrambi; samples = il gruppo più piccolo.
 */
export function estimateSend(paFees: number[], analogTotals: number[], count: number): CostRange | null {
  if (paFees.length < COST_ESTIMATE_MIN_SAMPLES || analogTotals.length < COST_ESTIMATE_MIN_SAMPLES) return null;
  return {
    minCents: Math.round(count * percentile(ascending(paFees), 0.5)),
    maxCents: Math.round(count * percentile(ascending(analogTotals), 0.9)),
    samples: Math.min(paFees.length, analogTotals.length),
  };
}
