import { describe, expect, it } from 'vitest';
import { buildResendDraftChannelConfig, buildResendDraftCsv, type ResendDraftInputRow } from './resend-draft-csv.util.js';
import { parseEnrichedCsv } from '../enrichment/enriched-csv.util.js';

const NEW = { address: 'VIA FIRENZE 2', zip: '65121', municipality: 'PESCARA', province: 'PE', country: '' };
const cfg = { enabled: true, addressColumn: 'via', zipColumn: 'cap', municipalityColumn: 'comune', provinceColumn: 'prov', countryColumn: 'stato' };

function row(over: Partial<ResendDraftInputRow> = {}): ResendDraftInputRow {
  return {
    sourceRecipientId: 'src-1', codiceFiscale: 'RSSMRA80A01H501U', fullName: 'ROSSI MARIO', email: null, pec: 'old@pec.it', newPec: null,
    extraData: { via: 'VIA ROMA 1', cap: '65015', comune: 'MONTESILVANO', prov: 'PE', numero_avviso: '301000000000000001', external_id: 'OCR123', allegato: 'a.pdf' },
    decision: 'old', newAddress: null,
    ...over,
  };
}

const parse = (csv: string) => parseEnrichedCsv(csv).rows;

describe('buildResendDraftCsv', () => {
  it('colonne standard + unione chiavi extraData in ordine di prima apparizione', () => {
    const { headers } = buildResendDraftCsv([row(), row({ extraData: { via: 'X', extra2: 'y' } })], cfg);
    expect(headers.slice(0, 4)).toEqual(['codice_fiscale', 'full_name', 'email', 'pec']);
    expect(headers.slice(4)).toEqual(['via', 'cap', 'comune', 'prov', 'numero_avviso', 'external_id', 'allegato', 'extra2', 'stato', 'rif_reinvio']);
  });

  it('rif_reinvio = id del destinatario originale, anche se l\'origine era già un reinvio', () => {
    const { csv } = buildResendDraftCsv([
      row({ sourceRecipientId: 'src-1' }),
      row({ sourceRecipientId: 'src-2', extraData: { via: 'X', rif_reinvio: 'nonno' } }),
    ], cfg);
    expect(parse(csv).map((r) => r['rif_reinvio'])).toEqual(['src-1', 'src-2']);
  });

  it('usa nuovo → sovrascrive le colonne mappate; usa vecchio → valori originali; pagamenti e OCR invariati', () => {
    const { csv } = buildResendDraftCsv([row({ decision: 'new', newAddress: NEW }), row({ codiceFiscale: 'BNCLGU80A01H501X' })], cfg);
    const [a, b] = parse(csv);
    expect(a).toMatchObject({ via: 'VIA FIRENZE 2', cap: '65121', comune: 'PESCARA', prov: 'PE', numero_avviso: '301000000000000001', external_id: 'OCR123' });
    expect(b).toMatchObject({ via: 'VIA ROMA 1', cap: '65015', comune: 'MONTESILVANO' });
  });

  it('senza physicalAddressConfig → colonne indirizzo standard', () => {
    const { headers, csv } = buildResendDraftCsv([row({ decision: 'new', newAddress: { ...NEW, presso: 'BIANCHI' } }), row()], undefined);
    expect(headers).toEqual(expect.arrayContaining(['indirizzo', 'cap', 'comune', 'provincia', 'nazione', 'presso']));
    const [a, b] = parse(csv);
    expect(a).toMatchObject({ indirizzo: 'VIA FIRENZE 2', comune: 'PESCARA', presso: 'BIANCHI' });
    expect(b?.['indirizzo']).toBe('');
  });

  it('PEC trovata sostituisce la PEC d\'origine', () => {
    const { csv } = buildResendDraftCsv([row({ newPec: 'new@pec.it' }), row()], cfg);
    const [a, b] = parse(csv);
    expect(a?.['pec']).toBe('new@pec.it');
    expect(b?.['pec']).toBe('old@pec.it');
  });

  it('chiave extraData con nome di colonna standard non duplica la colonna', () => {
    const { headers } = buildResendDraftCsv([row({ extraData: { pec: 'x', via: 'y' } })], cfg);
    expect(headers.filter((h) => h === 'pec')).toHaveLength(1);
  });
});

describe('buildResendDraftChannelConfig', () => {
  it('copia solo mappature, riscrive csvMapping, imposta il wizard', () => {
    const out = buildResendDraftChannelConfig({
      attachments: [{ key: 'allegato', label: 'Avviso' }], physicalAddressConfig: cfg, paymentConfig: { enabled: true, amountColumn: 'importo' },
      csvMapping: { codice_fiscale: 'CF ORIGINALE' }, subject: 'S', body: 'B', postalServiceType: 'AR', postalReturnReceipt: true,
    }, 'src-id');
    expect(out).toEqual({
      attachments: [{ key: 'allegato', label: 'Avviso' }],
      physicalAddressConfig: cfg,
      paymentConfig: { enabled: true, amountColumn: 'importo' },
      csvMapping: { codice_fiscale: 'codice_fiscale', full_name: 'full_name', email: 'email', pec: 'pec' },
      wizStep: 1,
      wizCsvFilename: 'reinvio.csv',
      wizCsvHasHeaders: true,
      resendOfCampaignId: 'src-id',
    });
  });

  it('senza physicalAddressConfig d\'origine → mappa le colonne standard', () => {
    const out = buildResendDraftChannelConfig({}, 'src-id');
    expect(out['physicalAddressConfig']).toEqual({
      enabled: true, addressColumn: 'indirizzo', zipColumn: 'cap', municipalityColumn: 'comune', provinceColumn: 'provincia', countryColumn: 'nazione',
    });
  });
});

describe('reinvio verso indirizzo estero', () => {
  const domestic = { enabled: true, addressColumn: 'via', zipColumn: 'cap', municipalityColumn: 'comune', provinceColumn: 'prov' };
  const ESTERO = { address: 'RUE DE LA LOI 1', zip: '1000', municipality: 'BRUXELLES', province: '', country: 'BELGIO' };

  it('origine senza colonna nazione + nuovo indirizzo estero → colonna nazione aggiunta e mappata', () => {
    const rows = [row({ decision: 'new', newAddress: ESTERO }), row({ codiceFiscale: 'BNCLGU80A01H501X' })];
    const { headers, csv } = buildResendDraftCsv(rows, domestic);
    expect(headers).toContain('nazione');
    const parsed = parse(csv);
    expect(parsed[0]).toMatchObject({ via: 'RUE DE LA LOI 1', comune: 'BRUXELLES', nazione: 'BELGIO' });
    expect(parsed[1]!['nazione']).toBe('');
    const out = buildResendDraftChannelConfig({ physicalAddressConfig: domestic }, 'src-id', rows);
    expect(out['physicalAddressConfig']).toEqual({ ...domestic, countryColumn: 'nazione' });
  });

  it('nessun nuovo indirizzo estero → configurazione d\'origine invariata', () => {
    const rows = [row({ decision: 'new', newAddress: NEW })];
    expect(buildResendDraftCsv(rows, domestic).headers).not.toContain('nazione');
    expect(buildResendDraftChannelConfig({ physicalAddressConfig: domestic }, 'src-id', rows)['physicalAddressConfig']).toEqual(domestic);
  });
});

describe('PEC e allegati legacy', () => {
  it('impresa verificata sul Registro senza PEC utilizzabile → PEC d\'origine non riusata', () => {
    const { csv } = buildResendDraftCsv([
      row({ codiceFiscale: '01234567890', pecFromCheck: true, newPec: null }),
      row({ codiceFiscale: '01234567891', pecFromCheck: true, newPec: 'acme@pec.it' }),
      row({ newPec: null }),
    ], cfg);
    const [pg, pgNew, pf] = parse(csv);
    expect(pg!['pec']).toBe('');
    expect(pgNew!['pec']).toBe('acme@pec.it');
    expect(pf!['pec']).toBe('old@pec.it');
  });

  it('origine con mappatura allegato legacy (allegatoKey) → copiata nella bozza', () => {
    const out = buildResendDraftChannelConfig({ allegatoKey: 'allegato' }, 'src-id');
    expect(out['allegatoKey']).toBe('allegato');
  });
});
