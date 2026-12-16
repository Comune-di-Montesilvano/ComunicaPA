import { describe, expect, it } from 'vitest';
import { addressFromAnpr, addressFromRecipient, addressFromRegistro, sameAddress, type ResendAddress } from './resend-address.util.js';

const base: ResendAddress = { address: 'VIA ROMA 10', zip: '65015', municipality: 'MONTESILVANO', province: 'PE', country: '' };

describe('addressFromAnpr', () => {
  it('residenza italiana con toponimo, civico e lettera', () => {
    expect(
      addressFromAnpr([
        {
          indirizzo: {
            cap: '65015',
            comune: { nomeComune: 'MONTESILVANO', siglaProvinciaIstat: 'PE' },
            toponimo: { specie: 'VIA', denominazioneToponimo: 'ROMA' },
            numeroCivico: { numero: '10', lettera: 'B' },
          },
        },
      ]),
    ).toEqual({ address: 'VIA ROMA 10/B', zip: '65015', municipality: 'MONTESILVANO', province: 'PE', country: '' });
  });

  it('residenza estera da localitaEstera', () => {
    expect(
      addressFromAnpr([
        {
          localitaEstera: {
            indirizzoEstero: {
              cap: '1000',
              localita: { descrizioneLocalita: 'BRUXELLES', descrizioneStato: 'BELGIO' },
              toponimo: { denominazione: 'RUE X', numeroCivico: '5' },
            },
          },
        },
      ]),
    ).toEqual({ address: 'RUE X 5', zip: '1000', municipality: 'BRUXELLES', province: '', country: 'BELGIO' });
  });

  it('presso valorizzato', () => {
    const a = addressFromAnpr([{ presso: 'BIANCHI', indirizzo: { comune: { nomeComune: 'PESCARA' }, toponimo: { specie: 'VIA', denominazioneToponimo: 'TOR' } } }]);
    expect(a?.presso).toBe('BIANCHI');
  });

  it('assente o vuota → null', () => {
    expect(addressFromAnpr(undefined)).toBeNull();
    expect(addressFromAnpr([])).toBeNull();
  });

  it('più voci: preferisce tipoIndirizzo 1', () => {
    const a = addressFromAnpr([
      { tipoIndirizzo: '2', indirizzo: { comune: { nomeComune: 'ALTRO' }, toponimo: { specie: 'VIA', denominazioneToponimo: 'X' } } },
      { tipoIndirizzo: '1', indirizzo: { comune: { nomeComune: 'PESCARA' }, toponimo: { specie: 'VIA', denominazioneToponimo: 'Y' } } },
    ]);
    expect(a?.municipality).toBe('PESCARA');
  });
});

describe('addressFromRegistro', () => {
  it('sede impresa', () => {
    expect(addressFromRegistro({ toponimo: 'VIA', via: 'ROMA', nCivico: '10', cap: '65015', comune: 'MONTESILVANO', provincia: 'PE' })).toEqual(base);
  });
  it('assente → null', () => {
    expect(addressFromRegistro(undefined)).toBeNull();
  });
});

describe('addressFromRecipient', () => {
  const cfg = { enabled: true, addressColumn: 'via', zipColumn: 'cap', municipalityColumn: 'comune', provinceColumn: 'prov', countryColumn: 'stato' };
  it('legge le colonne mappate', () => {
    expect(addressFromRecipient({ via: 'VIA ROMA 10', cap: '65015', comune: 'MONTESILVANO', prov: 'PE' }, cfg)).toEqual(base);
  });
  it('config assente o senza colonna indirizzo → null', () => {
    expect(addressFromRecipient({ via: 'X' }, undefined)).toBeNull();
    expect(addressFromRecipient({ via: 'X' }, { enabled: true })).toBeNull();
  });
});

describe('sameAddress', () => {
  const w = (address: string, extra: Partial<ResendAddress> = {}): ResendAddress => ({ ...base, address, ...extra });
  it('equivalenti dopo normalizzazione', () => {
    expect(sameAddress(w('V. ROMA, 10'), w('VIA ROMA 10'))).toBe(true);
    expect(sameAddress(w('P.ZZA GARIBALDI 1'), w('PIAZZA GARIBALDI 1'))).toBe(true);
    expect(sameAddress(w('V.LE EUROPA 3'), w('VIALE EUROPA 3'))).toBe(true);
    expect(sameAddress(w('via  roma 10'), w('VIA ROMA 10', { municipality: 'montesilvano' }))).toBe(true);
  });
  it('diversi se cambia comune, CAP o civico', () => {
    expect(sameAddress(w('VIA ROMA 10'), w('VIA ROMA 10', { municipality: 'PESCARA' }))).toBe(false);
    expect(sameAddress(w('VIA ROMA 10'), w('VIA ROMA 10', { zip: '65121' }))).toBe(false);
    expect(sameAddress(w('VIA ROMA 10'), w('VIA ROMA 12'))).toBe(false);
  });
});
