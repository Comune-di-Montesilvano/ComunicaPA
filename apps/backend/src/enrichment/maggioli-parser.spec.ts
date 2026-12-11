import AdmZip from 'adm-zip';
import {
  parseLocalita,
  parseMaggioliZip,
  parsePagIndice,
  parseRubricaPec,
} from './maggioli-parser.js';

// rubrica.csv: ';', senza header, campi posizionali (vedi CLAUDE.md sendcsv):
// 0=raw_id, 1=PEC, 3=nome, 4=cognome, 5=CF, 7=nome completo, 8=n. provv, 9=data, 10=oggetto, 13=nome PDF
const RUBRICA_ROW_PF =
  '36042|ici|P;mario.rossi@pec.it;;MARIO;ROSSI;RSSMRA80A01H501U;;ROSSI MARIO;19009032;13/03/2026;Provvedimento 2020: n. 19009032 emesso il 13/03/2026;;;PROVV_36042_142072.pdf';
const RUBRICA_ROW_PG =
  '36043|ici|P;acme@pec.it;;;;00123456789;;ACME SRL;19009033;13/03/2026;Oggetto PG;;;PROVV_36043_1.pdf';
// Riga corta (meno di 14 campi): va paddata, non crashare
const RUBRICA_ROW_SHORT = 'id;pec@pec.it;;N;C;RSSMRA80A01H501U;;NOME;1;01/01/2026';
// Variante "TARI saldo" a 18 campi (tributo/flag in testa, data spezzata gg/mm/aaaa):
// 0=id, 1=tributo, 2=flag, 3=pec, 4=flag2, 5=nome, 6=cognome, 7=cf, 8=vuoto, 9=nominativo,
// 10=numProvv, 11=giorno, 12=mese, 13=anno, 14=oggetto, 15-16=vuoti, 17=filename
const RUBRICA_ROW_TARI_SALDO =
  '708806;rsu;D;beta@pec.it;0;;;00000000002;;BETA SRLS;708806;25;8;2026;SALDO TARI 2026;;;DOC_708806_161219.pdf';
// Stessa variante "TARI saldo", ma canale email invece di PEC — 16 campi
// invece di 18: la data è già un unico campo dd/mm/aaaa (non spezzata in
// giorno;mese;anno), quindi oggetto/filename scalano di 2 posizioni.
// 0=id, 1=tributo, 2=flag, 3=email, 4=flag2, 5=nome, 6=cognome, 7=cf, 8=vuoto,
// 9=nominativo, 10=numProvv, 11=dataEmissione, 12=oggetto, 13-14=vuoti, 15=filename
const RUBRICA_ROW_TARI_SALDO_MAIL =
  '733460;rsu;D;gamma@example.com;1;GIULIA;GAMMA;GMMGLI80A01H501U;;GAMMA GIULIA;733460;25/08/2026;SALDO TARI 2026;;;DOC_733460_16514.pdf';

const PAG_INDICE = [
  "'nome file;'destinatario;'cod. fisc. dest;'indirizzo;'indirizzo parte 2;'localita;'comune;'stato estero;'Ocr int;'Ocr rid;'Num. provv;'Data emissione;'ocr notifica",
  "'DOC_1.pdf;'VERDI LUIGI;'VRDLGU70A01H501X;'VIA MILANO 5;';'00067 MORLUPO RM;';';'301000000000000001;'RAV123;'99;'01/02/2026;'5890000000049995",
].join('\n');

const PAG_INDICE_SENZA_OCR = [
  "'nome file;'destinatario;'cod. fisc. dest;'indirizzo;'indirizzo parte 2;'localita;'comune;'stato estero;'Num. provv;'Data emissione",
  "'DOC_2.pdf;'BIANCHI ANNA;'BNCNNA80A01H501Y;'VIA ROMA 1;';'00100 ROMA RM;';';'42;'02/02/2026",
].join('\n');

describe('parseLocalita', () => {
  it('località domestica: cap comune provincia', () => {
    expect(parseLocalita('00067 MORLUPO RM')).toEqual({ cap: '00067', comune: 'MORLUPO', provincia: 'RM' });
  });

  it('località senza provincia (estero/malformata)', () => {
    expect(parseLocalita('00000 BERLIN')).toEqual({ cap: '00000', comune: 'BERLIN', provincia: '' });
  });
});

describe('parseRubricaPec', () => {
  it('parsa PF e PG distinguendo dalla lunghezza del CF', () => {
    const records = parseRubricaPec(`${RUBRICA_ROW_PF}\n${RUBRICA_ROW_PG}\n`);
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({
      codiceFiscale: 'RSSMRA80A01H501U',
      tipo: 'PF',
      pec: 'mario.rossi@pec.it',
      nominativo: 'ROSSI MARIO',
      numeroProvvedimento: '19009032',
      dataEmissione: '13/03/2026',
      pdfFilename: 'PROVV_36042_142072.pdf',
      csvAddress: null,
    });
    expect(records[1].tipo).toBe('PG');
  });

  it('righe corte vengono paddate senza errore', () => {
    const records = parseRubricaPec(RUBRICA_ROW_SHORT);
    expect(records).toHaveLength(1);
    expect(records[0].pdfFilename).toBe('');
  });

  it('righe vuote ignorate', () => {
    expect(parseRubricaPec('\n\n')).toHaveLength(0);
  });

  it('ocrNotifica sempre vuota (il formato rubrica PEC non la contiene mai)', () => {
    const records = parseRubricaPec(RUBRICA_ROW_PF);
    expect(records[0].ocrNotifica).toBe('');
  });

  it('variante TARI saldo a 18 campi: filename/pec/cf letti dalla posizione corretta', () => {
    const records = parseRubricaPec(RUBRICA_ROW_TARI_SALDO);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      pec: 'beta@pec.it',
      codiceFiscale: '00000000002',
      tipo: 'PG',
      nominativo: 'BETA SRLS',
      numeroProvvedimento: '708806',
      dataEmissione: '25/8/2026',
      oggetto: 'SALDO TARI 2026',
      pdfFilename: 'DOC_708806_161219.pdf',
    });
  });

  it('variante TARI saldo MAIL a 16 campi (data non spezzata): filename/oggetto letti dalla posizione corretta', () => {
    const records = parseRubricaPec(RUBRICA_ROW_TARI_SALDO_MAIL);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      pec: 'gamma@example.com',
      codiceFiscale: 'GMMGLI80A01H501U',
      tipo: 'PF',
      nominativo: 'GAMMA GIULIA',
      numeroProvvedimento: '733460',
      dataEmissione: '25/08/2026',
      oggetto: 'SALDO TARI 2026',
      pdfFilename: 'DOC_733460_16514.pdf',
    });
  });

  it('formato standard con ";" vuoti in coda (23 campi): letto come 14 campi, non come TARI saldo', () => {
    const records = parseRubricaPec(`${RUBRICA_ROW_PF};;;;;;;;;\n${RUBRICA_ROW_PG};;;;;;;;;`);
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({
      pec: 'mario.rossi@pec.it',
      codiceFiscale: 'RSSMRA80A01H501U',
      tipo: 'PF',
      nominativo: 'ROSSI MARIO',
      pdfFilename: 'PROVV_36042_142072.pdf',
    });
    expect(records[1]).toMatchObject({
      pec: 'acme@pec.it',
      codiceFiscale: '00123456789',
      tipo: 'PG',
      pdfFilename: 'PROVV_36043_1.pdf',
    });
  });

  it('PIVA a 10 cifre nel formato PG (14 campi) viene zero-paddata a 11', () => {
    const row = '36044;beta@pec.it;;;;2333900682;;BETA SRL;19009034;13/03/2026;Oggetto PG;;;PROVV_36044_1.pdf';
    const records = parseRubricaPec(row);
    expect(records[0].codiceFiscale).toBe('02333900682');
    expect(records[0].tipo).toBe('PG');
  });

  it('PIVA già a 11 cifre resta invariata', () => {
    const records = parseRubricaPec(RUBRICA_ROW_PG);
    expect(records[0].codiceFiscale).toBe('00123456789');
  });

  it('CF persona fisica (16 alfanumerici) non viene toccato dallo zero-pad', () => {
    const records = parseRubricaPec(RUBRICA_ROW_PF);
    expect(records[0].codiceFiscale).toBe('RSSMRA80A01H501U');
  });

  it('variante TARI saldo 18 campi: PIVA a 10 cifre zero-paddata', () => {
    const row = '708806;rsu;D;pizzanuova@pec.it;0;;;2333900682;;PIZZANUOVA SRLS;708806;25;8;2026;SALDO TARI 2026;;;DOC_708806_161219.pdf';
    const records = parseRubricaPec(row);
    expect(records[0].codiceFiscale).toBe('02333900682');
  });

  it('variante TARI saldo 16 campi (email): PIVA a 10 cifre zero-paddata', () => {
    const row = '733460;rsu;D;gamma@example.com;1;;;2333900682;;GAMMA SRL;733460;25/08/2026;SALDO TARI 2026;;;DOC_733460_16514.pdf';
    const records = parseRubricaPec(row);
    expect(records[0].codiceFiscale).toBe('02333900682');
  });
});

describe('parsePagIndice', () => {
  it('parsa header con apostrofi e valorizza indirizzo/pagamento da CSV', () => {
    const records = parsePagIndice(PAG_INDICE);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      codiceFiscale: 'VRDLGU70A01H501X',
      nominativo: 'VERDI LUIGI',
      pdfFilename: 'DOC_1.pdf',
      csvNumeroAvviso: '301000000000000001',
      csvNumeroAvvisoAlt: 'RAV123',
    });
    expect(records[0].csvAddress).toEqual({
      indirizzo: 'VIA MILANO 5',
      cap: '00067',
      comune: 'MORLUPO',
      provincia: 'RM',
      statoEstero: '',
    });
  });

  it('legge la colonna "ocr notifica" quando presente', () => {
    const records = parsePagIndice(PAG_INDICE);
    expect(records[0].ocrNotifica).toBe('5890000000049995');
  });

  it('ocrNotifica vuota se la colonna non è presente nel tracciato', () => {
    const records = parsePagIndice(PAG_INDICE_SENZA_OCR);
    expect(records[0].ocrNotifica).toBe('');
    expect(records[0].numeroProvvedimento).toBe('42');
  });

  it('PIVA a 10 cifre in "cod. fisc. dest" viene zero-paddata a 11', () => {
    const csv = [
      "'nome file;'destinatario;'cod. fisc. dest;'indirizzo;'indirizzo parte 2;'localita;'comune;'stato estero;'Ocr int;'Ocr rid;'Num. provv;'Data emissione;'ocr notifica",
      "'DOC_3.pdf;'GAMMA SRL;'2333900682;'VIA MILANO 5;';'00067 MORLUPO RM;';';'301000000000000002;'RAV124;'98;'01/02/2026;'5890000000049996",
    ].join('\n');
    const records = parsePagIndice(csv);
    expect(records[0].codiceFiscale).toBe('02333900682');
  });

  it('"destinatario" con a capo escapato (\n letterale): nominativo su una riga', () => {
    const csv = [
      "'nome file;'destinatario;'cod. fisc. dest;'indirizzo;'indirizzo parte 2;'localita;'comune;'stato estero;'Ocr int;'Ocr rid;'Num. provv;'Data emissione;'ocr notifica",
      "'DOC_5.pdf;'IMPERSONALMENTE E COLLETTIVAMENTE\\nAGLI EREDI DI ROSSI MARIO;'RSSMRA80A01H501U;'VIA MILANO 5;';'00067 MORLUPO RM;';';'301000000000000002;'RAV124;'98;'01/02/2026;'5890000000049996",
    ].join('\n');
    expect(parsePagIndice(csv)[0].nominativo).toBe('IMPERSONALMENTE E COLLETTIVAMENTE AGLI EREDI DI ROSSI MARIO');
  });

  // Export Maggioli più recenti: stesse colonne, celle quotate come formula
  // Excel ="valore" o tra semplici virgolette "valore", con ';' finale.
  const HEADER_QUOTED = ['nome file', 'destinatario', 'cod. fisc. dest', 'indirizzo', 'indirizzo parte 2', 'localita', 'comune', 'stato estero', 'Ocr int', 'Ocr rid', 'Num. provv', 'Data emissione', 'ocr notifica'];
  const ROW_QUOTED = ['DOC_4.pdf', 'VERDI LUIGI', 'VRDLGU70A01H501X', 'VIA MILANO 5', 'SCALA B', '00067 MORLUPO RM', 'MORLUPO', '', '301000000000000003', '', '97', '01/02/2026', '5890000000049997'];

  it.each([
    ['formula Excel ="…"', (v: string) => `="${v}"`],
    ['virgolette "…"', (v: string) => `"${v}"`],
  ])('celle quotate come %s con ";" finale: colonne riconosciute', (_label, quote) => {
    const csv = [HEADER_QUOTED, ROW_QUOTED].map((r) => `${r.map(quote).join(';')};`).join('\n');
    const records = parsePagIndice(csv);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      codiceFiscale: 'VRDLGU70A01H501X',
      tipo: 'PF',
      nominativo: 'VERDI LUIGI',
      pdfFilename: 'DOC_4.pdf',
      numeroProvvedimento: '97',
      csvNumeroAvviso: '301000000000000003',
      csvNumeroAvvisoAlt: '',
      ocrNotifica: '5890000000049997',
    });
    expect(records[0].csvAddress).toEqual({
      indirizzo: 'VIA MILANO 5 SCALA B',
      cap: '00067',
      comune: 'MORLUPO',
      provincia: 'RM',
      statoEstero: '',
    });
  });

  // Solleciti 2026 (verificato dal vivo, dati fittizi): colonne
  // "Num. sollecito"/"Data sollecito"/"Ocr", export con ',' o ';'.
  const HEADER_SOLLECITI = ['nome file', 'contribuente', 'cod. fisc. contrib', 'destinatario', 'cod. fisc. dest', 'carica', 'indirizzo', 'indirizzo parte 2', 'localita', 'stato estero', 'cod. cat. comune', 'comune', 'Num. sollecito', 'Data sollecito', 'Ocr', 'ocr notifica'];
  const rowSollecito = (over: Partial<Record<string, string>> = {}) => {
    const v: Record<string, string> = {
      'nome file': 'SOL_NOT_1_2.pdf', contribuente: 'ROSSI MARIO', 'cod. fisc. contrib': 'RSSMRA80A01H501U', destinatario: 'ROSSI MARIO',
      'cod. fisc. dest': 'RSSMRA80A01H501U', carica: '', indirizzo: 'VIA ROMA, 5', 'indirizzo parte 2': '', localita: '65015 MONTESILVANO PE',
      'stato estero': '', 'cod. cat. comune': 'F646', comune: 'MONTESILVANO', 'Num. sollecito': '1234', 'Data sollecito': '09/12/2026',
      Ocr: '111111111111111111', 'ocr notifica': '2222222222222222', ...over,
    };
    return HEADER_SOLLECITI.map((h) => v[h]);
  };
  const csvOf = (sep: string, rows: string[][]) => [HEADER_SOLLECITI, ...rows].map((r) => `${r.map((x) => `="${x}"`).join(sep)}${sep}`).join('\r\n');

  it.each([',', ';'])('solleciti con separatore "%s": colonne riconosciute, virgola dentro un valore quotato', (sep) => {
    const [rec] = parsePagIndice(csvOf(sep, [rowSollecito()]));
    expect(rec).toMatchObject({
      codiceFiscale: 'RSSMRA80A01H501U',
      nominativo: 'ROSSI MARIO',
      pdfFilename: 'SOL_NOT_1_2.pdf',
      numeroProvvedimento: '1234',
      dataEmissione: '09/12/2026',
      csvNumeroAvviso: '',
      ocrNotifica: '2222222222222222',
    });
    expect(rec.csvAddress).toEqual({ indirizzo: 'VIA ROMA, 5', cap: '65015', comune: 'MONTESILVANO', provincia: 'PE', statoEstero: '' });
  });

  it('virgolette raddoppiate dentro un valore con separatore ",": split corretto e "" → "', () => {
    const [rec] = parsePagIndice(csvOf(',', [rowSollecito({ destinatario: 'CONDOMINIO ""IL SOLE"", SCALA A' })]));
    expect(rec.nominativo).toBe('CONDOMINIO "IL SOLE", SCALA A');
    expect(rec.pdfFilename).toBe('SOL_NOT_1_2.pdf');
    expect(rec.csvAddress?.provincia).toBe('PE');
  });

  it('localita troncata (comune lungo): comune dalla colonna "comune", provincia dal codice catastale', () => {
    const [rec] = parsePagIndice(csvOf(',', [rowSollecito({ localita: '64034 CASTIGLIONE MESSER RAIM', comune: 'CASTIGLIONE MESSER RAIMONDO', 'cod. cat. comune': 'C316' })]));
    expect(rec.csvAddress).toMatchObject({ cap: '64034', comune: 'CASTIGLIONE MESSER RAIMONDO', provincia: 'TE' });
  });

  it('localita troncata e codice catastale sconosciuto: provincia vuota da correggere a mano', () => {
    const [rec] = parsePagIndice(csvOf(',', [rowSollecito({ localita: '66050 CASTIGLIONE MESSER MARINO C', comune: 'CASTIGLIONE MESSER MARINO', 'cod. cat. comune': 'Z999' })]));
    expect(rec.csvAddress).toMatchObject({ cap: '66050', comune: 'CASTIGLIONE MESSER MARINO', provincia: '' });
  });

  it('la provincia della localita completa prevale sul codice catastale', () => {
    const [rec] = parsePagIndice(csvOf(';', [rowSollecito({ 'cod. cat. comune': 'C316' })]));
    expect(rec.csvAddress?.provincia).toBe('PE');
  });

  it('cella quotata con apostrofo nel valore resta intatta', () => {
    const csv = ['="nome file";="localita";', `="DOC_5.pdf";="64045 ISOLA DEL GRAN SASSO D'ITALIA";`].join('\n');
    expect(parsePagIndice(csv)[0].csvAddress?.comune).toBe("ISOLA DEL GRAN SASSO D'ITALIA");
  });
});

describe('parseMaggioliZip', () => {
  it('preferisce pag_indice.csv se presente', () => {
    const zip = new AdmZip();
    zip.addFile('pag_indice.csv', Buffer.from(PAG_INDICE, 'utf-8'));
    zip.addFile('rubrica.csv', Buffer.from(RUBRICA_ROW_PF, 'utf-8'));
    const { records } = parseMaggioliZip(zip);
    expect(records[0].codiceFiscale).toBe('VRDLGU70A01H501X');
  });

  it('usa rubrica.csv altrimenti (anche latin-1)', () => {
    const zip = new AdmZip();
    // 'PERÙ' in latin-1 per verificare il fallback encoding
    const latin1 = Buffer.from(RUBRICA_ROW_PF.replace('ROSSI MARIO', 'ROSSI MARI\xd9'), 'latin1');
    zip.addFile('rubrica.csv', latin1);
    const { records } = parseMaggioliZip(zip);
    expect(records[0].nominativo).toBe('ROSSI MARIÙ');
  });

  it('errore esplicito se nessun indice presente', () => {
    const zip = new AdmZip();
    zip.addFile('allegati/x.pdf', Buffer.from('x'));
    expect(() => parseMaggioliZip(zip)).toThrow(/rubrica\.csv|pag_indice\.csv/);
  });
});
