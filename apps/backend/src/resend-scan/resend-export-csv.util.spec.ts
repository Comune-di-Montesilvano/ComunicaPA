import { describe, expect, it } from 'vitest';
import { buildResendExportCsv } from './resend-export-csv.util.js';
import type { ResendScanItemView } from './resend-scan.service.js';

function item(over: Partial<ResendScanItemView> = {}): ResendScanItemView {
  return {
    id: 'i1', recipientId: 'r1', fullName: 'ROSSI MARIO', codiceFiscale: 'RSSMRA80A01H501U', subjectKind: 'PF',
    oldAddress: { address: 'VIA ROMA 1', zip: '65015', municipality: 'MONTESILVANO', province: 'PE', country: '' },
    newAddress: { address: 'VIA FIRENZE 2', zip: '65121', municipality: 'PESCARA', province: 'PE', country: '' },
    newPec: null, outcome: 'changed', outcomeDetail: null, decision: 'new', resendCampaign: null,
    ...over,
  };
}

const lines = (csv: string) => csv.split('\n');

describe('buildResendExportCsv', () => {
  it('intestazione e riga con etichette italiane e indirizzi su una riga', () => {
    const csv = buildResendExportCsv([item()]);
    expect(lines(csv)[0]).toBe('"Codice fiscale / P.IVA";"Nominativo";"Tipo";"Indirizzo usato";"Indirizzo verificato";"PEC trovata";"Esito";"Dettaglio";"Nella nuova campagna"');
    expect(lines(csv)[1]).toBe('"RSSMRA80A01H501U";"ROSSI MARIO";"Persona";"VIA ROMA 1, 65015 MONTESILVANO (PE)";"VIA FIRENZE 2, 65121 PESCARA (PE)";"";"Indirizzo cambiato";"";"Nuovo indirizzo"');
  });

  it('riga già in un altro reinvio → nome della campagna al posto della scelta', () => {
    const draft = buildResendExportCsv([item({ resendCampaign: { id: 'c1', name: 'TARI (Reinvio)', status: 'draft', sent: false, failed: false } })]);
    expect(lines(draft)[1]!.endsWith('"Già in reinvio: TARI (Reinvio)"')).toBe(true);
    const sent = buildResendExportCsv([item({ resendCampaign: { id: 'c1', name: 'TARI (Reinvio)', status: 'running', sent: true, failed: false } })]);
    expect(lines(sent)[1]!.endsWith('"Già rimandato: TARI (Reinvio)"')).toBe(true);
    const failed = buildResendExportCsv([item({ resendCampaign: { id: 'c1', name: 'TARI (Reinvio)', status: 'completed', sent: false, failed: true } })]);
    expect(lines(failed)[1]!.endsWith('"Reinvio fallito: TARI (Reinvio)"')).toBe(true);
  });

  it('impresa cessata esclusa, indirizzo estero, presso e valori mancanti', () => {
    const csv = buildResendExportCsv([item({
      fullName: null, codiceFiscale: '01234567890', subjectKind: 'PG', outcome: 'ceased', outcomeDetail: 'CESSATA 2025-01-31', decision: 'exclude',
      newAddress: { address: 'RUE X 5', zip: '1000', municipality: 'BRUXELLES', province: '', country: 'BELGIO', presso: 'BIANCHI' },
      newPec: 'acme@pec.it',
    })]);
    expect(lines(csv)[1]).toBe('"01234567890";"";"Impresa";"VIA ROMA 1, 65015 MONTESILVANO (PE)";"c/o BIANCHI, RUE X 5, 1000 BRUXELLES, BELGIO";"acme@pec.it";"Impresa cessata";"CESSATA 2025-01-31";"Escludi"');
  });

  it('riga non ancora verificata → esito e scelta vuoti', () => {
    const csv = buildResendExportCsv([item({ outcome: null, decision: null, newAddress: null })]);
    expect(lines(csv)[1]).toMatch(/;"Da verificare";"";""$/);
  });

  it('celle che Excel leggerebbe come formula → neutralizzate', () => {
    const csv = buildResendExportCsv([item({ fullName: '=HYPERLINK("x")' })]);
    expect(lines(csv)[1]).toContain('"\'=HYPERLINK(""x"")"');
  });

  it('nessuna riga → solo intestazione', () => {
    expect(lines(buildResendExportCsv([]))).toHaveLength(1);
  });
});
