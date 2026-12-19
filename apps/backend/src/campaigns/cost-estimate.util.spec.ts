import {
  COST_ESTIMATE_MIN_SAMPLES,
  estimatePostal,
  estimateSend,
  percentile,
  postalSamplesOf,
  sendSamplesOf,
  type CostEstimateRow,
} from './cost-estimate.util.js';

const range = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);
const sorted = (xs: number[]): number[] => [...xs].sort((a, b) => a - b);

describe('percentile', () => {
  it('interpola linearmente tra i due valori vicini', () => {
    expect(percentile([10, 20, 30, 40], 0.5)).toBe(25);
  });

  it('un solo valore → quel valore per qualunque p', () => {
    expect(percentile([7], 0.9)).toBe(7);
    expect(percentile([7], 0)).toBe(7);
  });

  it('estremi: p=0 → minimo, p=1 → massimo', () => {
    expect(percentile([1, 2, 3], 0)).toBe(1);
    expect(percentile([1, 2, 3], 1)).toBe(3);
  });
});

describe('estimatePostal', () => {
  it('soglia minima di 20 campioni', () => {
    expect(COST_ESTIMATE_MIN_SAMPLES).toBe(20);
  });

  it('19 campioni Italia con destinatari Italia → null', () => {
    expect(estimatePostal({ domestic: range(100, 19), foreign: [] }, { domestic: 5, foreign: 0 })).toBeNull();
  });

  it('20 campioni Italia → destinatari × [P10, P90]', () => {
    const domestic = range(100, 20);
    const s = sorted(domestic);
    expect(estimatePostal({ domestic, foreign: [] }, { domestic: 10, foreign: 0 })).toEqual({
      minCents: Math.round(10 * percentile(s, 0.1)),
      maxCents: Math.round(10 * percentile(s, 0.9)),
      samples: 20,
    });
  });

  it('campioni non ordinati: ordina prima di calcolare i percentili', () => {
    const domestic = range(100, 20).reverse();
    const s = sorted(domestic);
    const r = estimatePostal({ domestic, foreign: [] }, { domestic: 1, foreign: 0 });
    expect(r).toEqual({ minCents: Math.round(percentile(s, 0.1)), maxCents: Math.round(percentile(s, 0.9)), samples: 20 });
  });

  it('destinatari esteri con meno di 20 campioni esteri → null (mai stima parziale come totale)', () => {
    expect(estimatePostal({ domestic: range(100, 30), foreign: range(500, 19) }, { domestic: 10, foreign: 1 })).toBeNull();
  });

  it('Italia + estero con campioni sufficienti → somma delle due fasce, campioni sommati', () => {
    const domestic = range(100, 20);
    const foreign = range(500, 25);
    const r = estimatePostal({ domestic, foreign }, { domestic: 10, foreign: 3 });
    expect(r).toEqual({
      minCents: Math.round(10 * percentile(sorted(domestic), 0.1) + 3 * percentile(sorted(foreign), 0.1)),
      maxCents: Math.round(10 * percentile(sorted(domestic), 0.9) + 3 * percentile(sorted(foreign), 0.9)),
      samples: 45,
    });
  });

  it('solo destinatari Italia: i pochi campioni esteri non contano', () => {
    const r = estimatePostal({ domestic: range(100, 20), foreign: range(500, 3) }, { domestic: 2, foreign: 0 });
    expect(r?.samples).toBe(20);
  });

  it('nessun destinatario con campioni sufficienti → fascia a zero', () => {
    expect(estimatePostal({ domestic: range(100, 20), foreign: [] }, { domestic: 0, foreign: 0 })).toEqual({ minCents: 0, maxCents: 0, samples: 20 });
  });

  it('nessun destinatario con campioni insufficienti → null', () => {
    expect(estimatePostal({ domestic: range(100, 5), foreign: [] }, { domestic: 0, foreign: 0 })).toBeNull();
  });
});

describe('estimateSend', () => {
  it('min = destinatari × mediana quote PA, max = destinatari × P90 totali cartacei', () => {
    const paFees = range(50, 20);
    const analogTotals = range(600, 20);
    expect(estimateSend(paFees, analogTotals, 100)).toEqual({
      minCents: Math.round(100 * percentile(sorted(paFees), 0.5)),
      maxCents: Math.round(100 * percentile(sorted(analogTotals), 0.9)),
      samples: 20,
    });
  });

  it('meno di 20 quote PA → null', () => {
    expect(estimateSend(range(50, 19), range(600, 20), 100)).toBeNull();
  });

  it('meno di 20 totali cartacei per il prodotto → null', () => {
    expect(estimateSend(range(50, 40), range(600, 19), 100)).toBeNull();
  });

  it('nessun destinatario: zero solo se i campioni bastano', () => {
    expect(estimateSend(range(50, 20), range(600, 20), 0)).toEqual({ minCents: 0, maxCents: 0, samples: 20 });
    expect(estimateSend(range(50, 20), range(600, 3), 0)).toBeNull();
  });

  it('samples = il gruppo più piccolo (vincolo che limita la stima)', () => {
    expect(estimateSend(range(50, 80), range(600, 25), 1)?.samples).toBe(25);
  });
});

function postalRow(over: Partial<CostEstimateRow> = {}): CostEstimateRow {
  return { costCents: 550, costBreakdown: { nazionale: true, costoNetto: 5.5 }, postalStatus: 'Consegnato', product: 'Raccomandata', ...over };
}

function sendRow(over: Partial<CostEstimateRow> = {}): CostEstimateRow {
  return { costCents: 100, costBreakdown: { baseFeeCents: 100, analogEvents: [] }, postalStatus: null, product: 'AR_REGISTERED_LETTER', ...over };
}

describe('postalSamplesOf', () => {
  it('divide Italia/estero da cost_breakdown.nazionale (null = Italia, come cost-analytics)', () => {
    const r = postalSamplesOf([
      postalRow({ costCents: 500 }),
      postalRow({ costCents: 900, costBreakdown: { nazionale: false } }),
      postalRow({ costCents: 510, costBreakdown: { nazionale: null } }),
      postalRow({ costCents: 520, costBreakdown: null }),
    ]);
    expect(r).toEqual({ domestic: [500, 510, 520], foreign: [900] });
  });

  it('ignora costi null, a zero (placeholder GlobalCom) e i sostituiti da App IO', () => {
    const r = postalSamplesOf([
      postalRow({ costCents: null }),
      postalRow({ costCents: 0 }),
      postalRow({ postalStatus: 'AppIoSostituito' }),
      postalRow({ costCents: 700 }),
    ]);
    expect(r).toEqual({ domestic: [700], foreign: [] });
  });
});

describe('sendSamplesOf', () => {
  it('quota PA da baseFeeCents di ogni attempt costato; totale cartaceo solo con eventi analogici del prodotto', () => {
    const r = sendSamplesOf([
      sendRow(),
      sendRow({ costCents: 740, costBreakdown: { baseFeeCents: 100, analogEvents: [{ productType: 'AR', analogCostCents: 640 }] } }),
      sendRow({
        costCents: 900,
        product: 'REGISTERED_LETTER_890',
        costBreakdown: { baseFeeCents: 120, analogEvents: [{ productType: '890', analogCostCents: 780 }] },
      }),
    ], 'AR_REGISTERED_LETTER');
    expect(r).toEqual({ paFees: [100, 100, 120], analogTotals: [740] });
  });

  it('senza baseFeeCents la quota PA = costo meno la parte cartacea', () => {
    const r = sendSamplesOf([
      sendRow({ costCents: 300, costBreakdown: { analogEvents: [{ analogCostCents: 200 }] } }),
    ], 'AR_REGISTERED_LETTER');
    expect(r).toEqual({ paFees: [100], analogTotals: [300] });
  });

  it('ignora costi null e a zero', () => {
    const r = sendSamplesOf([sendRow({ costCents: null }), sendRow({ costCents: 0 })], 'AR_REGISTERED_LETTER');
    expect(r).toEqual({ paFees: [], analogTotals: [] });
  });
});
