import { describe, it, expect } from 'vitest';
import {
  estimateBasisNote, estimateFailureOutcome, estimateQuery, formatEuroRange, isForeignCountry, resolveEstimateProduct, splitRecipients,
} from '../src/views/wizard/launch-summary';

describe('splitRecipients', () => {
  const rows = [
    { nome: 'ROSSI MARIO', paese: '' },
    { nome: 'ACME SRL', paese: 'ITALIA' },
    { nome: 'BIANCHI ANNA', paese: 'FRANCIA' },
  ];
  const isForeign = (raw: string) => raw === 'FRANCIA';

  it('paese vuoto e Italia → Italia, estero contato a parte', () => {
    expect(splitRecipients(rows, 'paese', isForeign)).toEqual({ total: 3, domestic: 2, foreign: 1 });
  });

  it('senza colonna paese → tutti Italia', () => {
    expect(splitRecipients(rows, null, isForeign)).toEqual({ total: 3, domestic: 3, foreign: 0 });
  });

  it('colonna paese stringa vuota → tutti Italia', () => {
    expect(splitRecipients(rows, '', isForeign)).toEqual({ total: 3, domestic: 3, foreign: 0 });
  });

  it('spazi intorno al paese ignorati, colonna mancante nella riga = Italia', () => {
    const r: Record<string, string>[] = [{ paese: '  FRANCIA ' }, { altro: 'x' }];
    expect(splitRecipients(r, 'paese', isForeign)).toEqual({ total: 2, domestic: 1, foreign: 1 });
  });
});

describe('formatEuroRange', () => {
  it('sopra 100 € senza decimali, separatore migliaia', () => {
    expect(formatEuroRange({ minCents: 491000, maxCents: 558000 })).toBe('4.910 € – 5.580 €');
  });

  it('sotto 100 € con 2 decimali', () => {
    expect(formatEuroRange({ minCents: 1250, maxCents: 1980 })).toBe('12,50 € – 19,80 €');
  });
});

describe('formatEuroRange: solo minimo (SEND con storico solo digitale)', () => {
  it('maxCents null → "da X €", decimali sotto i 100 €', () => {
    expect(formatEuroRange({ minCents: 491000, maxCents: null })).toBe('da 4.910 €');
    expect(formatEuroRange({ minCents: 1250, maxCents: null })).toBe('da 12,50 €');
  });
});

describe('estimateBasisNote', () => {
  it('nota solo quando la stima ripiega su tutto il prodotto', () => {
    expect(estimateBasisNote({ basis: 'product' }, 'Raccomandata')).toBe('stima su tutte le spedizioni Raccomandata, con qualunque opzione di stampa');
    expect(estimateBasisNote({}, 'Raccomandata')).toBeNull();
  });
});

describe('estimateQuery', () => {
  const split = { total: 12, domestic: 10, foreign: 2 };
  const postal = { returnReceipt: true, color: false, duplex: true };

  it('POSTAL: Italia/estero e opzioni di stampa (1/0)', () => {
    expect(estimateQuery('POSTAL', 'Raccomandata', split, postal)).toBe('channel=POSTAL&product=Raccomandata&domestic=10&foreign=2&ar=1&color=0&duplex=1');
  });

  it('SEND: tutti i destinatari insieme, nessuna opzione di stampa', () => {
    expect(estimateQuery('SEND', 'AR_REGISTERED_LETTER', split, postal)).toBe('channel=SEND&product=AR_REGISTERED_LETTER&domestic=12&foreign=0');
  });

  it('senza prodotto o senza destinatari: nessuna richiesta', () => {
    expect(estimateQuery('EMAIL', null, split, postal)).toBeNull();
    expect(estimateQuery('POSTAL', 'Raccomandata', { total: 0, domestic: 0, foreign: 0 }, postal)).toBeNull();
  });
});

describe('resolveEstimateProduct', () => {
  const provider = { active: true, enabledServiceTypes: ['RaccomandataMarket4', 'Lettera'] };

  it('POSTAL: tipo scelto nel wizard', () => {
    expect(resolveEstimateProduct('POSTAL', { postalServiceType: 'Lettera', physicalCommunicationType: 'AR_REGISTERED_LETTER', postalProviders: [provider] })).toBe('Lettera');
  });

  it('POSTAL vuoto: primo tipo abilitato del fornitore attivo, poi Raccomandata', () => {
    expect(resolveEstimateProduct('POSTAL', { postalServiceType: '', physicalCommunicationType: 'AR_REGISTERED_LETTER', postalProviders: [provider] })).toBe('RaccomandataMarket4');
    expect(resolveEstimateProduct('POSTAL', { postalServiceType: '', physicalCommunicationType: 'AR_REGISTERED_LETTER', postalProviders: [] })).toBe('Raccomandata');
  });

  it('SEND: tipo di invio fisico', () => {
    expect(resolveEstimateProduct('SEND', { postalServiceType: '', physicalCommunicationType: 'REGISTERED_LETTER_890', postalProviders: [] })).toBe('REGISTERED_LETTER_890');
  });

  it('altri canali: nessun prodotto', () => {
    expect(resolveEstimateProduct('EMAIL', { postalServiceType: '', physicalCommunicationType: 'AR_REGISTERED_LETTER', postalProviders: [] })).toBeNull();
  });
});

describe('isForeignCountry (matchCountry reale)', () => {
  it('Italia in qualunque forma riconosciuta → non estero', () => {
    expect(isForeignCountry('ITALIA')).toBe(false);
    expect(isForeignCountry('Italy')).toBe(false);
  });

  it('paese estero riconosciuto → estero', () => {
    expect(isForeignCountry('FRANCIA')).toBe(true);
  });

  it('paese non riconosciuto o vuoto → non estero', () => {
    expect(isForeignCountry('ATLANTIDE')).toBe(false);
    expect(isForeignCountry('')).toBe(false);
    expect(isForeignCountry('   ')).toBe(false);
  });

  it('con splitRecipients: vuoto e ITALIA in Italia, FRANCIA estero', () => {
    const rows = [{ paese: '' }, { paese: 'ITALIA' }, { paese: 'FRANCIA' }];
    expect(splitRecipients(rows, 'paese', isForeignCountry)).toEqual({ total: 3, domestic: 2, foreign: 1 });
  });
});

describe('estimateFailureOutcome', () => {
  it('scadenza o errore senza annullamento → "Stima non disponibile"', () => {
    expect(estimateFailureOutcome({ cancelled: false })).toBe('error');
  });

  it('annullata da smontaggio o cambio parametri → nessun esito', () => {
    expect(estimateFailureOutcome({ cancelled: true })).toBe('silent');
  });
});
