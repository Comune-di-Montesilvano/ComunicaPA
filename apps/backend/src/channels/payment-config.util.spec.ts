import { reportPhysicalAddress, resolvePaymentData, resolvePhysicalAddress } from './payment-config.util.js';
import type { Recipient } from '../entities/recipient.entity.js';

function makeRecipient(extraData: Record<string, unknown> = {}): Recipient {
  return {
    codiceFiscale: 'RSSMRA85M01H501Z',
    fullName: 'Mario Rossi',
    email: null,
    pec: null,
    extraData,
  } as unknown as Recipient;
}

describe('resolvePaymentData', () => {
  it('ritorna null se paymentConfig è undefined', () => {
    expect(resolvePaymentData(makeRecipient(), undefined)).toBeNull();
  });

  it('ritorna null se paymentConfig.enabled è false', () => {
    expect(resolvePaymentData(makeRecipient(), { enabled: false })).toBeNull();
  });

  it('risolve importo in euro, notice code, CF ente statico', () => {
    const recipient = makeRecipient({ importo: '120,50', avviso: '302000100000019421' });
    const result = resolvePaymentData(recipient, {
      enabled: true,
      amountColumn: 'importo',
      amountType: 'euro',
      noticeNumberColumn: 'avviso',
      payeeFiscalCodeType: 'static',
      payeeFiscalCodeStatic: '00223344556',
    });
    expect(result).toEqual({
      noticeCode: '302000100000019421',
      amountCents: 12050,
      creditorTaxId: '00223344556',
      dueDateIso: null,
    });
  });

  it('risolve importo in centesimi e CF ente da colonna', () => {
    const recipient = makeRecipient({ importo_cents: '5000', avviso: '111', cf_ente: '99988877766' });
    const result = resolvePaymentData(recipient, {
      enabled: true,
      amountColumn: 'importo_cents',
      amountType: 'cents',
      noticeNumberColumn: 'avviso',
      payeeFiscalCodeType: 'column',
      payeeFiscalCodeColumn: 'cf_ente',
    });
    expect(result).toEqual({
      noticeCode: '111',
      amountCents: 5000,
      creditorTaxId: '99988877766',
      dueDateIso: null,
    });
  });

  it('ritorna null se manca notice code o importo <= 0', () => {
    const recipient = makeRecipient({ importo: '0', avviso: '111' });
    const result = resolvePaymentData(recipient, {
      enabled: true,
      amountColumn: 'importo',
      amountType: 'euro',
      noticeNumberColumn: 'avviso',
      payeeFiscalCodeType: 'static',
      payeeFiscalCodeStatic: 'X',
    });
    expect(result).toBeNull();
  });

  it('risolve la data di scadenza se presente', () => {
    const recipient = makeRecipient({ importo: '10', avviso: '111', scadenza: '2026-12-31' });
    const result = resolvePaymentData(recipient, {
      enabled: true,
      amountColumn: 'importo',
      amountType: 'euro',
      noticeNumberColumn: 'avviso',
      payeeFiscalCodeType: 'static',
      payeeFiscalCodeStatic: 'X',
      dueDateColumn: 'scadenza',
    });
    expect(result?.dueDateIso).toBe('2026-12-31T23:59:59.000Z');
  });

  it('risolve la data di scadenza anche se notice code/importo non sono validi', () => {
    const recipient = makeRecipient({ importo: '0', scadenza: '2026-12-31' });
    const result = resolvePaymentData(recipient, {
      enabled: true,
      amountColumn: 'importo',
      amountType: 'euro',
      noticeNumberColumn: 'avviso', // colonna assente -> notice code vuoto
      payeeFiscalCodeType: 'static',
      payeeFiscalCodeStatic: 'X',
      dueDateColumn: 'scadenza',
    });
    expect(result).toEqual({
      noticeCode: null,
      amountCents: null,
      creditorTaxId: null,
      dueDateIso: '2026-12-31T23:59:59.000Z',
    });
  });
});

describe('resolvePhysicalAddress', () => {
  it('ritorna null se physicalAddressConfig è undefined', () => {
    expect(resolvePhysicalAddress(makeRecipient(), undefined)).toBeNull();
  });

  it('ritorna null se physicalAddressConfig.enabled è false', () => {
    expect(resolvePhysicalAddress(makeRecipient(), { enabled: false })).toBeNull();
  });

  it('risolve address/municipality/zip/province dalle colonne configurate', () => {
    const recipient = makeRecipient({
      indirizzo: 'Via Roma 1',
      comune: 'Comuneesempio',
      cap: '00000',
      prov: 'XX',
    });
    const result = resolvePhysicalAddress(recipient, {
      enabled: true,
      addressColumn: 'indirizzo',
      municipalityColumn: 'comune',
      zipColumn: 'cap',
      provinceColumn: 'prov',
    });
    expect(result).toEqual({
      address: 'Via Roma 1',
      municipality: 'Comuneesempio',
      zip: '00000',
      province: 'XX',
    });
  });

  it('ritorna null se manca address o municipality (entrambi obbligatori per PN)', () => {
    const recipient = makeRecipient({ indirizzo: 'Via Roma 1' });
    const result = resolvePhysicalAddress(recipient, {
      enabled: true,
      addressColumn: 'indirizzo',
      municipalityColumn: 'comune', // colonna assente
    });
    expect(result).toBeNull();
  });

  it('ritorna null se manca la provincia per un indirizzo italiano', () => {
    const recipient = makeRecipient({ indirizzo: 'Via Roma 1', comune: 'Roma' });
    const result = resolvePhysicalAddress(recipient, {
      enabled: true,
      addressColumn: 'indirizzo',
      municipalityColumn: 'comune',
    });
    expect(result).toBeNull();
  });

  it('valorizza foreignState se countryColumn risolve a un paese noto diverso da Italia, ma omette zip (CAP estero non a 5 cifre italiane)', () => {
    const recipient = makeRecipient({
      indirizzo: 'Rue Dodonee 132',
      comune: 'Uccle',
      cap: '1180',
      paese: 'belgio',
    });
    const result = resolvePhysicalAddress(recipient, {
      enabled: true,
      addressColumn: 'indirizzo',
      municipalityColumn: 'comune',
      zipColumn: 'cap',
      countryColumn: 'paese',
    });
    expect(result).toEqual({
      address: 'Rue Dodonee 132',
      municipality: 'Uccle',
      foreignState: 'Belgio',
    });
    expect(result?.zip).toBeUndefined();
  });

  it('omette province e zip per una riga estera anche se entrambe le colonne sono valorizzate (dato residuo/template)', () => {
    const recipient = makeRecipient({
      indirizzo: 'Rue Dodonee 132',
      comune: 'Uccle',
      cap: '1180',
      prov: 'XX',
      paese: 'belgio',
    });
    const result = resolvePhysicalAddress(recipient, {
      enabled: true,
      addressColumn: 'indirizzo',
      municipalityColumn: 'comune',
      zipColumn: 'cap',
      provinceColumn: 'prov',
      countryColumn: 'paese',
    });
    expect(result).toEqual({
      address: 'Rue Dodonee 132',
      municipality: 'Uccle',
      foreignState: 'Belgio',
    });
    expect(result?.province).toBeUndefined();
    expect(result?.zip).toBeUndefined();
  });

  it('per SEND (forSend) inoltra zip e province anche per una riga estera (spec PN NotificationPhysicalAddress)', () => {
    const recipient = makeRecipient({
      indirizzo: 'Av. 108 Urb. Ejemplo',
      comune: 'Valencia',
      cap: '2001',
      prov: 'Carabobo',
      paese: 'venezuela',
    });
    const result = resolvePhysicalAddress(recipient, {
      enabled: true,
      addressColumn: 'indirizzo',
      municipalityColumn: 'comune',
      zipColumn: 'cap',
      provinceColumn: 'prov',
      countryColumn: 'paese',
    }, { forSend: true });
    expect(result).toEqual({
      address: 'Av. 108 Urb. Ejemplo',
      municipality: 'Valencia',
      zip: '2001',
      province: 'Carabobo',
      foreignState: 'Venezuela',
    });
  });

  it('per SEND (forSend) una riga estera senza zip/province resta valida (facoltativi per l\'estero)', () => {
    const recipient = makeRecipient({ indirizzo: 'Rue Dodonee 132', comune: 'Uccle', paese: 'belgio' });
    const result = resolvePhysicalAddress(recipient, {
      enabled: true,
      addressColumn: 'indirizzo',
      municipalityColumn: 'comune',
      zipColumn: 'cap',
      provinceColumn: 'prov',
      countryColumn: 'paese',
    }, { forSend: true });
    expect(result).toEqual({ address: 'Rue Dodonee 132', municipality: 'Uccle', foreignState: 'Belgio' });
  });

  it('non valorizza foreignState se countryColumn risolve a Italia', () => {
    const recipient = makeRecipient({
      indirizzo: 'Via Roma 1', comune: 'Roma', prov: 'RM', paese: 'Italia',
    });
    const result = resolvePhysicalAddress(recipient, {
      enabled: true,
      addressColumn: 'indirizzo',
      municipalityColumn: 'comune',
      provinceColumn: 'prov',
      countryColumn: 'paese',
    });
    expect(result).toEqual({ address: 'Via Roma 1', municipality: 'Roma', province: 'RM' });
  });

  it('non valorizza foreignState se countryColumn non è mappata (comportamento invariato)', () => {
    const recipient = makeRecipient({ indirizzo: 'Via Roma 1', comune: 'Roma', prov: 'RM' });
    const result = resolvePhysicalAddress(recipient, {
      enabled: true,
      addressColumn: 'indirizzo',
      municipalityColumn: 'comune',
      provinceColumn: 'prov',
    });
    expect(result).toEqual({ address: 'Via Roma 1', municipality: 'Roma', province: 'RM' });
  });

  it('non valorizza foreignState se il valore non matcha nessun paese noto', () => {
    const recipient = makeRecipient({
      indirizzo: 'Via Roma 1', comune: 'Roma', prov: 'RM', paese: 'Paese Inesistente XYZ',
    });
    const result = resolvePhysicalAddress(recipient, {
      enabled: true,
      addressColumn: 'indirizzo',
      municipalityColumn: 'comune',
      provinceColumn: 'prov',
      countryColumn: 'paese',
    });
    expect(result).toEqual({ address: 'Via Roma 1', municipality: 'Roma', province: 'RM' });
  });
});

describe('reportPhysicalAddress', () => {
  const rec = (extraData: Record<string, unknown>) => ({ codiceFiscale: 'RSSMRA80A01H501U', fullName: 'Mario Rossi', extraData }) as any;
  const cfg = { enabled: true, addressColumn: 'indirizzo', municipalityColumn: 'comune', countryColumn: 'stato' };

  it('valori grezzi anche se incompleti (niente provincia), stato estero normalizzato', () => {
    expect(reportPhysicalAddress(rec({ indirizzo: ' Rue X 2 ', comune: 'Parigi', stato: 'francia' }), cfg))
      .toEqual({ address: 'Rue X 2', municipality: 'Parigi', foreignState: 'Francia' });
  });

  it('Italia e stato assente → stato estero vuoto; valore non riconosciuto resta com\'è', () => {
    expect(reportPhysicalAddress(rec({ indirizzo: 'Via Roma 1', comune: 'Pescara', stato: 'Italia' }), cfg).foreignState).toBe('');
    expect(reportPhysicalAddress(rec({ indirizzo: 'Via Roma 1', comune: 'Pescara' }), cfg).foreignState).toBe('');
    expect(reportPhysicalAddress(rec({ stato: 'Atlantide' }), cfg).foreignState).toBe('Atlantide');
  });

  it('nessuna mappatura → tutto vuoto', () => {
    expect(reportPhysicalAddress(rec({ indirizzo: 'Via Roma 1' }), undefined)).toEqual({ address: '', municipality: '', foreignState: '' });
  });
});
