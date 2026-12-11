import { describe, it, expect } from 'vitest';
import { channelAllowsPoste, channelAllowsSend, facetLabel, facetOptions, scopedFiltersForChannel } from '../src/notification-search-filters';

describe('scopedFiltersForChannel', () => {
  const current = { taxonomyCode: '010201P', sendStatus: 'DELIVERING', posteVerification: 'returned' };

  it('canale diverso da SEND: tassonomia e Stato SEND azzerati', () => {
    expect(scopedFiltersForChannel('PEC', current)).toEqual({ taxonomyCode: '', sendStatus: '', posteVerification: '' });
    expect(scopedFiltersForChannel('POSTAL', current)).toEqual({ taxonomyCode: '', sendStatus: '', posteVerification: 'returned' });
  });

  it('SEND o Tutti: filtri SEND conservati', () => {
    expect(scopedFiltersForChannel('SEND', current)).toEqual({ taxonomyCode: '010201P', sendStatus: 'DELIVERING', posteVerification: '' });
    expect(scopedFiltersForChannel('', current)).toEqual(current);
  });

  it('canali ammessi', () => {
    expect([channelAllowsSend(''), channelAllowsSend('SEND'), channelAllowsSend('EMAIL')]).toEqual([true, true, false]);
    expect([channelAllowsPoste(''), channelAllowsPoste('POSTAL'), channelAllowsPoste('SEND')]).toEqual([true, true, false]);
  });
});

describe('facetOptions', () => {
  it('valori presenti; il valore scelto resta anche con 0 risultati', () => {
    const opts = [{ value: 'SEND', count: 12 }];
    expect(facetOptions(opts, '')).toEqual(opts);
    expect(facetOptions(opts, 'SEND')).toEqual(opts);
    expect(facetOptions(opts, 'PEC')).toEqual([...opts, { value: 'PEC', count: 0 }]);
    expect(facetOptions(undefined, '')).toEqual([]);
  });

  it('etichetta con conteggio', () => {
    expect(facetLabel('SEND', 12345)).toBe('SEND (12.345)');
  });
});
