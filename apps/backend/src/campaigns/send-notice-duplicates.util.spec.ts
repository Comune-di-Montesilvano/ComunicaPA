import { findNoticeDuplicates, noticeDuplicatesMessage, noticeKey } from './send-notice-duplicates.util.js';

const row = (id: string, noticeCode: string, creditorTaxId = '00000000001') => ({ id, codiceFiscale: `CF${id}`, creditorTaxId, noticeCode });

describe('findNoticeDuplicates', () => {
  it('avviso già usato da una notifica di un\'altra campagna → bloccato con il nome della campagna', () => {
    const dups = findNoticeDuplicates([row('1', '301000000000000001'), row('2', '301000000000000002')], [
      { creditorTaxId: '00000000001', noticeCode: '301000000000000002', campaignName: 'TARI 2025' },
    ]);
    expect(dups).toEqual([{ codiceFiscale: 'CF2', noticeCode: '301000000000000002', campaignName: 'TARI 2025' }]);
  });

  it('stesso codice avviso ma ente creditore diverso → non è un doppione', () => {
    expect(findNoticeDuplicates([row('1', '301000000000000001', '00000000002')], [
      { creditorTaxId: '00000000001', noticeCode: '301000000000000001', campaignName: 'X' },
    ])).toEqual([]);
  });

  it('avviso ripetuto su più righe della stessa campagna → segnalate dalla seconda', () => {
    expect(findNoticeDuplicates([row('1', '301000000000000001'), row('2', '301 000 000 000 000 001'), row('3', '301000000000000009')], []))
      .toEqual([{ codiceFiscale: 'CF2', noticeCode: '301 000 000 000 000 001', campaignName: null }]);
  });

  it('chiave: spazi del codice e maiuscole/spazi del CF ente ignorati', () => {
    expect(noticeKey(' 00000000001 ', '30 10')).toBe(noticeKey('00000000001', '3010'));
  });
});

describe('noticeDuplicatesMessage', () => {
  it('elenca al massimo 5 righe e conta le altre', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ codiceFiscale: `CF${i}`, noticeCode: `30${i}`, campaignName: i % 2 ? 'TARI' : null }));
    const msg = noticeDuplicatesMessage(many);
    expect(msg).toContain('7 destinatari hanno');
    expect(msg).toContain('CF1: codice avviso 301 già usato in «TARI»');
    expect(msg).toContain('CF0: codice avviso 300 ripetuto su più righe di questa campagna');
    expect(msg).toContain('… e altri 2');
  });
});
