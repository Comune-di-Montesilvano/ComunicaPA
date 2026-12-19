import {
  COST_ESTIMATE_MIN_SAMPLES,
  estimatePostal,
  estimateSend,
  groupStatsOf,
  percentile,
  postalArOf,
  type GroupStats,
} from './cost-estimate.util.js';

const range = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);
/** Statistiche di gruppo come le calcola il DB (percentile_cont), qui dal riferimento JS. */
const stats = (xs: number[]): GroupStats => {
  const s = [...xs].sort((a, b) => a - b);
  return { count: s.length, p10: percentile(s, 0.1), p50: percentile(s, 0.5), p90: percentile(s, 0.9) };
};
const none = { domestic: null, foreign: null };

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

describe('groupStatsOf (righe del DB)', () => {
  it('converte numeri e stringhe (numeric/float8 di pg), count 0 o assente → null', () => {
    expect(groupStatsOf({ count: '25', p10: '101.5', p50: 110, p90: '120.25' })).toEqual({ count: 25, p10: 101.5, p50: 110, p90: 120.25 });
    expect(groupStatsOf({ count: '0', p10: null, p50: null, p90: null })).toBeNull();
    expect(groupStatsOf(undefined)).toBeNull();
  });
});

describe('postalArOf (stessa regola di postal.strategy)', () => {
  it('Agol sempre AR; Raccomandata solo con la ricevuta; altri prodotti mai', () => {
    expect(postalArOf('AgolAG', false)).toBe(true);
    expect(postalArOf('Raccomandata', true)).toBe(true);
    expect(postalArOf('Raccomandata', false)).toBe(false);
    expect(postalArOf('Posta1', true)).toBe(false);
  });
});

describe('estimatePostal', () => {
  it('soglia minima di 20 campioni', () => {
    expect(COST_ESTIMATE_MIN_SAMPLES).toBe(20);
  });

  it('gruppo esatto (prodotto + opzioni) con 20 campioni → destinatari × [P10, P90], senza basis', () => {
    const d = stats(range(100, 20));
    expect(estimatePostal({ exact: { domestic: d, foreign: null }, product: none }, { domestic: 10, foreign: 0 })).toEqual({
      minCents: Math.round(10 * d.p10),
      maxCents: Math.round(10 * d.p90),
      samples: 20,
    });
  });

  it('gruppo esatto con meno di 20 campioni → ripiega sul solo prodotto e lo dice (basis product)', () => {
    const p = stats(range(200, 30));
    expect(estimatePostal(
      { exact: { domestic: stats(range(100, 19)), foreign: null }, product: { domestic: p, foreign: null } },
      { domestic: 2, foreign: 0 },
    )).toEqual({ minCents: Math.round(2 * p.p10), maxCents: Math.round(2 * p.p90), samples: 30, basis: 'product' });
  });

  it('pochi campioni anche sul solo prodotto → null', () => {
    expect(estimatePostal(
      { exact: { domestic: stats(range(100, 5)), foreign: null }, product: { domestic: stats(range(100, 19)), foreign: null } },
      { domestic: 5, foreign: 0 },
    )).toBeNull();
  });

  it('destinatari esteri senza 20 campioni esteri (né esatti né di prodotto) → null, mai stima parziale', () => {
    const d = stats(range(100, 30));
    expect(estimatePostal(
      { exact: { domestic: d, foreign: stats(range(500, 19)) }, product: { domestic: d, foreign: stats(range(500, 19)) } },
      { domestic: 10, foreign: 1 },
    )).toBeNull();
  });

  it('Italia esatta + estero ripiegato sul prodotto → somma delle fasce, basis product', () => {
    const d = stats(range(100, 20));
    const f = stats(range(500, 25));
    expect(estimatePostal(
      { exact: { domestic: d, foreign: stats(range(500, 3)) }, product: { domestic: d, foreign: f } },
      { domestic: 10, foreign: 3 },
    )).toEqual({
      minCents: Math.round(10 * d.p10 + 3 * f.p10),
      maxCents: Math.round(10 * d.p90 + 3 * f.p90),
      samples: 45,
      basis: 'product',
    });
  });

  it('solo destinatari Italia: i pochi campioni esteri non contano', () => {
    const r = estimatePostal({ exact: { domestic: stats(range(100, 20)), foreign: stats(range(1, 2)) }, product: none }, { domestic: 2, foreign: 0 });
    expect(r?.samples).toBe(20);
    expect(r?.basis).toBeUndefined();
  });

  it('nessun destinatario: fascia a zero solo se lo storico Italia basta', () => {
    expect(estimatePostal({ exact: { domestic: stats(range(100, 20)), foreign: null }, product: none }, { domestic: 0, foreign: 0 }))
      .toEqual({ minCents: 0, maxCents: 0, samples: 20 });
    expect(estimatePostal({ exact: { domestic: stats(range(100, 5)), foreign: null }, product: none }, { domestic: 0, foreign: 0 })).toBeNull();
  });
});

describe('estimateSend', () => {
  it('min = destinatari × mediana quote PA, max = destinatari × P90 totali cartacei', () => {
    const fee = stats(range(50, 20));
    const analog = stats(range(600, 20));
    expect(estimateSend(fee, analog, 100)).toEqual({
      minCents: Math.round(100 * fee.p50),
      maxCents: Math.round(100 * analog.p90),
      samples: 20,
    });
  });

  it('meno di 20 quote PA → null', () => {
    expect(estimateSend(stats(range(50, 19)), stats(range(600, 20)), 100)).toBeNull();
    expect(estimateSend(null, stats(range(600, 20)), 100)).toBeNull();
  });

  it('storico solo digitale (≥20 quote PA, <20 cartacei del prodotto) → solo il minimo (maxCents null)', () => {
    const fee = stats(range(50, 40));
    expect(estimateSend(fee, stats(range(600, 19)), 100)).toEqual({ minCents: Math.round(100 * fee.p50), maxCents: null, samples: 40 });
    expect(estimateSend(fee, null, 3)).toEqual({ minCents: Math.round(3 * fee.p50), maxCents: null, samples: 40 });
  });

  it('nessun destinatario: zero solo se i campioni bastano', () => {
    expect(estimateSend(stats(range(50, 20)), stats(range(600, 20)), 0)).toEqual({ minCents: 0, maxCents: 0, samples: 20 });
    expect(estimateSend(stats(range(50, 3)), stats(range(600, 20)), 0)).toBeNull();
  });

  it('samples = il gruppo più piccolo (vincolo che limita la stima)', () => {
    expect(estimateSend(stats(range(50, 80)), stats(range(600, 25)), 1)?.samples).toBe(25);
  });
});
